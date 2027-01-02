"""Reconcile ordinary bridge widths and short deck profiles with the street survey."""

import gzip
import json
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from adopted import features, source
from estates import heights
from fetch import cache
from streets import features as streets
from streets import metres, roads

# Separately modelled crossings and structures whose approaches are not roads.
special = {
    4018969,
    1378953198,
    1378953189,
    23102573,
    1368215031,
    555982684,
    231447152,
    1258152657,
    1258152658,
    1258152659,
    27130189,
    360389677,
    360389678,
    393297058,
    487350935,
    783303694,
    783303695,
    4684275,
    4887695,
    217308015,
    4301293,
}


def sections():
    shapes = []
    kinds = []
    for a, rings in features(source):
        if a["type"] == "Verge":
            continue
        for r in rings:
            if len(r) < 4 or len(rings) > 1:
                continue
            poly = sh.Polygon(r)
            if not poly.is_valid:
                continue
            shapes.append(poly)
            kinds.append(a["type"] == "Carriageway")
    return sh.STRtree(shapes), kinds


def council_width(index, line, motor):
    # Intersect three normals with the adopted outlines. A wide junction
    # or another road crossing below must not set the width of a footbridge.
    tree, kinds = index
    widths = []
    for frac in (0.25, 0.5, 0.75):
        s = line.length * frac
        mid = line.interpolate(s)
        diff = (
            np.array(line.interpolate(s + 0.2).coords[0])
            - line.interpolate(s - 0.2).coords[0]
        )
        normal = diff[::-1] * [-1, 1] / max(0.01, np.linalg.norm(diff))
        p = np.array(mid.coords[0])
        cut = sh.LineString([p - normal * 15, p + normal * 15])
        for k in tree.query(mid, predicate="within"):
            if kinds[k] != motor:
                continue
            for g in sh.get_parts(tree.geometries[k].intersection(cut)):
                if g.distance(mid) < 0.01 and 1 <= g.length <= (20 if motor else 5):
                    widths.append(g.length)
    if len(widths) >= 2 and np.ptp(widths) < max(1, np.median(widths) * 0.35):
        return float(np.median(widths))
    return 0


def bridges():
    lines = {}
    with (cache / "outline.jsonl").open() as f:
        for row in f:
            kind, i, _, w = json.loads(row)
            if kind == "bridge" and i not in special:
                lines[i] = sh.from_wkb(w)
    with (cache / "street-features.jsonl").open() as f:
        for row in f:
            i, t, _ = json.loads(row)
            if i not in lines or not isinstance(t, dict) or not t.get("bridge"):
                continue
            g = lines.pop(i)
            if g.geom_type != "LineString" or not 1 < g.length < 300:
                continue
            if t.get("highway") in ("steps", "proposed", "corridor"):
                continue
            if g.intersects(sh.box(325200, 673125, 326250, 673625)):
                continue  # Old Town overrides
            plan = next(streets(t, g), None)
            if plan and plan[0] in ("road", "walk"):
                yield i, t, g, plan[2]


def fit(s, surface, ground):
    # Robust straight grade only on short spans with enough clear returns.
    # Outside abutment samples constrain both ends when they agree with DSM.
    if s[-1] > 75 or not np.isfinite(surface).all():
        return
    a, b = ground
    if np.isfinite(ground).all() and abs(a - b) < 0.15 * s[-1] + 0.2:
        expected = np.interp(s, [0, s[-1]], [a, b])
        if np.median(abs(surface - expected)) < 0.65:
            return expected
    if len(s) < 4:
        return
    slope = np.median(np.diff(surface) / np.maximum(np.diff(s), 0.1))
    offset = np.median(surface - slope * s)
    ok = abs(surface - slope * s - offset) < 0.5
    if np.count_nonzero(ok) < max(3, 0.65 * len(s)):
        return
    slope, offset = np.polyfit(s[ok], surface[ok], 1)
    if abs(slope) > 0.14:
        return
    return s * slope + offset


def proposed_spans():
    """Exclude planned ways already present in older outline tiles."""
    proposed = set()
    for line in (cache / "street-features.jsonl").open():
        if '"proposed"' in line:
            oid, tags, _ = json.loads(line)
            if isinstance(tags, dict) and tags.get("highway") == "proposed":
                proposed.add(oid)
    edges = []
    for line in (cache / "outline.jsonl").open():
        if '"bridge"' not in line:
            continue
        kind, oid, _, wkb = json.loads(line)
        if kind == "bridge" and oid in proposed:
            xy = sh.get_coordinates(sh.from_wkb(wkb).segmentize(5))
            points = np.rint((xy - [322500, 672500]) * [10, -10]).astype(int).tolist()
            edges.extend([*a, *b] for a, b in zip(points, points[1:]))
    path = Path(__file__).resolve().parents[1] / "survey" / "proposedSpans.json"
    path.write_text(json.dumps(sorted(edges), separators=(",", ":")) + "\n")


def generate():
    proposed_spans()
    index = sections()
    work = []
    stats = Counter()
    for i, t, line, width in bridges():
        xy = sh.get_coordinates(line.segmentize(5))
        # Survey the centre strip only, excluding walls and parapets.
        d = np.gradient(xy, axis=0)
        d /= np.maximum(0.001, np.linalg.norm(d, axis=1)[:, None])
        samples = (
            xy[:, None, :]
            + d[:, None, ::-1] * [-1, 1] * np.array([-0.4, 0, 0.4])[None, :, None]
        )
        ends = xy[[0, -1]] + d[[0, -1]] * [[-0.8], [0.8]]
        measured = council_width(index, line, t["highway"] in roads)
        if measured and 0.55 * width <= measured <= 2 * width:
            width = measured
            stats["council"] += 1
        elif metres(t.get("width")):
            stats["tagged"] += 1
        else:
            stats["inferred"] += 1
        work.append((i, xy, samples, ends, width))
    sample = np.concatenate([w[2] for w in work])
    surface = np.median(heights(sample[:, :, 0], sample[:, :, 1], "DSM"), axis=1)
    ground = heights(*np.concatenate([w[3] for w in work]).T)
    start = 0
    edges = []
    joins = defaultdict(list)
    for k, (i, xy, _, _, width) in enumerate(work):
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(xy, axis=0), axis=1))]
        profile = fit(s, surface[start : start + len(s)], ground[2 * k : 2 * k + 2])
        start += len(s)
        points = np.rint((xy - [322500, 672500]) * [10, -10]).astype(int).tolist()
        levels = [None] * len(points)
        if profile is not None:
            stats["fitted"] += 1
            levels = np.rint(profile * 10).astype(int).tolist()
            for j in [0, -1]:
                joins[tuple(points[j])].append((levels, j))
        edges.append((points, levels, round(width * 5)))
    for group in joins.values():
        h = [levels[j] for levels, j in group]
        if len(h) > 1 and max(h) - min(h) <= 8:
            for levels, j in group:
                levels[j] = round(sum(h) / len(h))
            stats["joined"] += 1
    data = [
        [*p, *pts[j + 1], ys[j], ys[j + 1], w]
        for pts, ys, w in edges
        for j, p in enumerate(pts[:-1])
    ]
    Path("public/city/v1/spans.dat").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )
    print(len(edges), "bridge ways", stats)


if __name__ == "__main__":
    generate()
