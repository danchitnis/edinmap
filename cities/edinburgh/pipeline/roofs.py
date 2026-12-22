"""Fit modest, continuous roofs. A profile is shared by every view of a building."""

import math

import numpy as np
import shapely as sh
from points import samples


# Profiles use decimetres above the building base, a normal in map degrees,
# and the distance a hip extends in from each end, in decimetres.
def axes(outline):
    edges = np.diff(outline, axis=0, append=outline[:1])
    x, z = edges[np.argmax((edges**2).sum(axis=1))]
    return round(math.degrees(math.atan2(z, x)) + 90) % 180


def basis(outline, xy, angle):
    a = math.radians(angle)
    normal = np.array([math.cos(a), math.sin(a)])
    along = np.array([-normal[1], normal[0]])
    bounds = outline @ normal
    width = np.ptp(bounds)
    cross = (xy @ normal - bounds.min()) / max(width, 0.01)
    ends = outline @ along
    pos = xy @ along
    return cross, np.minimum(pos - ends.min(), ends.max() - pos), width, np.ptp(ends)


def factors(cross, end, hip):
    gable = 1 - np.abs(2 * cross - 1)
    return np.clip(np.minimum(gable, end / (hip * 0.1)) if hip else gable, 0, 1)


def values(profile, outline, xy):
    _, top, rise, angle, hip = profile
    cross, end, *_ = basis(outline, xy, angle)
    return (top - rise + rise * factors(cross, end, hip)) * 0.1


def fit(outline, train, angles, source, shape):
    xy, y = train[:, :2], train[:, 2]
    centre = np.median(y)
    # Require a substantial fraction of the observed points on the model.
    keep = np.abs(y - centre) < 9
    if keep.sum() < max(12, len(y) * 0.7):
        return []
    y, xy = y[keep], xy[keep]
    result = []
    if shape not in ("hipped", "gabled") and np.mean(abs(y - centre) < 0.48) > 0.76:
        result.append([source, round(centre * 10), 0, angles[0], 0])
    if shape == "flat" or np.ptp(y) < 0.55:
        return result
    for angle in angles:
        cross, end, width, length = basis(outline, xy, angle)
        if (
            width < 2
            or length < 2
            or min((cross < 0.38).sum(), (cross > 0.62).sum()) < len(y) * 0.13
        ):
            continue
        hips = [0]
        if shape != "gabled" and length >= width * 0.7:
            hips.append(round(min(width * 0.5, length * 0.48) * 10))
        for hip in hips:
            t = factors(cross, end, hip)
            if (t > 0.68).sum() < max(4, 0.08 * len(t)):
                continue
            # Iteratively trimmed regression. One slope shared by opposite faces
            # keeps ridge intersections watertight even on sparse scans.
            valid = np.ones(len(y), dtype=bool)
            for _ in range(3):
                x = t[valid]
                if len(x) < 0.66 * len(y):
                    break
                dx = x - x.mean()
                spread = dx @ dx
                if spread < len(x) * 0.019:
                    break
                obs = y[valid]
                rise = (dx @ obs) / spread
                eave = obs.mean() - rise * x.mean()
                err = abs(y - eave - rise * t)
                valid = err < max(0.35, np.median(err) * 2.5)
            else:
                if (
                    1.8 < eave
                    and 0.55 < rise < min(12, width * 0.85)
                    and (err < 0.65).mean() > 0.73
                    and (abs(y - centre) < 0.20).mean() < 0.68
                ):
                    result.append(
                        [
                            source,
                            round(10 * (eave + rise)),
                            round(rise * 10),
                            angle,
                            hip,
                        ]
                    )
    return result


def inside(poly, base, pts):
    if not len(pts):
        return pts
    x, z, y = pts.T
    mask = (y > base + 1.7) & (y < base + 95) & sh.contains_xy(poly, x, z)
    pts = pts[mask].astype(float)
    pts[:, 2] -= base
    # Bound work on very large industrial roofs.
    return pts[:: max(1, math.ceil(len(pts) / 2000))]


def choose(poly, base, original, kind, shape, tags):
    area = poly.area
    if not 9 <= area <= 15000:
        return None, ["size"]
    outline = np.array(poly.exterior.coords[:-1])
    angle = axes(outline)
    angles = [angle, (angle + 90) % 180]
    direction = tags.get("roof:direction", "").strip("° ")
    if direction.replace(".", "", 1).isdigit():
        other = round(float(direction) - 90) % 180
        if other not in angles:
            angles.append(other)
    if tags.get("roof:orientation") == "across":
        angles[:2] = angles[1::-1]
    # Withhold the footprint rim to reduce leakage from walls, ground and trees.
    inner = poly.buffer(-0.35, join_style="mitre")
    if inner.is_empty or inner.area < 5:
        return None, ["narrow"]
    sh.prepare(inner)
    grid = inside(inner, base, samples(inner.bounds, False))
    raw = inside(inner, base, samples(inner.bounds, True))
    # Reserve a deterministic check set separate from both candidate fits.
    target = raw if len(raw) >= max(24, min(800, inner.area * 0.9)) else grid
    if len(target) < 20:
        return None, ["sparse"]
    # Keep every tenth sample out of both fitting and model selection.
    audit = target[::10]
    check = target[5::10] if len(target) >= 60 else target[::5]
    if len(target) < 60:
        audit = None
    xy = check[:, :2]
    y = check[:, 2]

    def loss(profile):
        return float(np.minimum(abs(values(profile, outline, xy) - y), 3).mean())

    w = basis(outline, xy, angle)[2]
    pitch = shape in ("gabled", "hipped", "half-hipped") or (
        shape != "flat" and kind not in (4, 5, 8)
    )
    old = [
        0,
        original,
        round(min(original * 0.24, 32, w * 2.8)) if pitch else 0,
        angle,
        0,
    ]
    baseline = loss(old)
    best, score = None, baseline
    errors = []
    for source, pts in [(1, grid), (2, raw)]:
        train = pts[np.arange(len(pts)) % 5 != 0]
        if len(train) < max(15, min(500, inner.area * 0.65)):
            errors.append(None)
            continue
        candidates = fit(outline, train, angles, source, shape)
        options = [
            (loss(p), p)
            for p in candidates
            if 23 <= p[1] <= 850 and abs(p[1] - original) < max(45, 0.42 * original)
        ]
        if not options:
            errors.append(None)
            continue
        error, profile = min(options)
        errors.append(round(error, 3))
        # Prefer the simpler grid when improvements are smaller than quantisation.
        if error < 0.7 and error + 0.055 < score:
            best, score = profile, error
    audit_errors = []
    if audit is not None:
        for profile in (old, best or old):
            residual = abs(values(profile, outline, audit[:, :2]) - audit[:, 2])
            audit_errors.append(round(float(np.median(residual)), 3))
    return best, [
        ("grid" if best[0] == 1 else "points") if best else "retain",
        round(baseline, 3),
        *errors,
        round(score, 3),
        len(raw),
        len(grid),
        *audit_errors,
    ]


def raised_section(poly, base, h):
    # A compact, nearly level cluster on a church is stronger evidence than a
    # single high return. Verify the upper footprint against the surface grid.
    if not 100 < poly.area < 5000:
        return
    inner = poly.buffer(-0.18)
    if inner.is_empty:
        return
    raw = inside(inner, base, samples(inner.bounds, True))
    high = raw[raw[:, 2] > h + 5]
    if len(high) < 40:
        return
    top = float(np.median(high[:, 2]))
    level = high[abs(high[:, 2] - top) < 0.6]
    if len(level) < max(32, 0.6 * len(high)) or top > 75:
        return
    box = sh.minimum_rotated_rectangle(sh.MultiPoint(level[:, :2]).convex_hull)
    if (
        not 9 < box.area < 105
        or len(level) < box.area * 1.3
        or box.intersection(poly).area < 0.9 * box.area
    ):
        return
    grid = inside(box, base, samples(box.bounds, False))
    if len(grid) < 20 or np.mean(abs(grid[:, 2] - top) < 1.2) < 0.5:
        return
    corners = np.array(box.exterior.coords[:-1])
    u, v = corners[1] - corners[0], corners[2] - corners[1]
    if min(np.linalg.norm(u), np.linalg.norm(v)) < 2.5:
        return
    return [
        *np.rint(corners.mean(axis=0) * 10).astype(int).tolist(),
        round(np.linalg.norm(u) * 10),
        round(np.linalg.norm(v) * 10),
        round(math.degrees(math.atan2(u[1], u[0]))),
        round(top * 10),
    ]
