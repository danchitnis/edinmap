"""Fit road paint and remove isolated terrain errors from shared street sections."""

import argparse
import gzip
import hashlib
import json
import math
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import shapely as sh
from shapely.affinity import scale
from street_city import terrain_pixels
from street_detail import geometry
from street_model import corner, point
from timetable import encode


def ground_repairs(pixels, ox, oz, surfaces):
    # Inspect every 50 cm sample. Only isolated extrema on a street top
    # qualify. Use a one-pixel apron for shared vertices on tile joins.
    centre = pixels[149:1401, 149:1401]
    lower = centre > -100
    higher = lower.copy()
    for i, j in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        other = pixels[149 + j : 1401 + j, 149 + i : 1401 + i]
        lower &= centre < other - 0.025
        higher &= centre > other + 0.025
    rows, cols = np.nonzero(lower | higher)
    v, u = rows + 149, cols + 149
    delta = residuals(pixels, u, v)
    hits = delta != 0
    if not hits.any():
        return [], None
    v, u, delta = v[hits], u[hits], delta[hits]
    x, z = ox + (u - 149.5) / 2, oz + (v - 149.5) / 2
    tree = sh.STRtree(sh.polygons(np.concatenate(surfaces)))
    # One sample can contribute on either side of a kerb. The same
    # sub-pixel radius covers a street ending at the next tile boundary.
    eligible = np.unique(
        tree.query(sh.points(x, z), predicate="dwithin", distance=0.36)[0]
    )
    if not len(eligible):
        return [], None
    correction = np.zeros_like(pixels)
    fixes = []
    for ix in eligible:
        col, row = int(u[ix]), int(v[ix])
        corrected = round(float(pixels[row, col] + delta[ix]), 3)
        correction[row, col] = corrected - pixels[row, col]
        if 150 <= col < 1400 and 150 <= row < 1400:
            fixes.append([(row - 150) * 1250 + col - 150, corrected])
    return fixes, correction


def interpolate(pixels, u, v):
    i, j = u.astype(int), v.astype(int)
    a, b = u - i, v - j
    return ((1 - a) * pixels[j, i] + a * pixels[j, i + 1]) * (1 - b) + (
        (1 - a) * pixels[j + 1, i] + a * pixels[j + 1, i + 1]
    ) * b


def residuals(pixels, u, v):
    """Reject a local extremum only when opposing neighbours agree on grade."""

    centre = interpolate(pixels, u, v)
    # Pixel spacing is 50 cm. Test both axes and diagonals. An ordinary
    # crossfall, longitudinal slope or grade break has supporting neighbours.
    ring = np.array(
        [
            interpolate(pixels, u + dx, v + dz)
            for dx, dz in (
                (2, 0),
                (0, 2),
                (1.5, 1.5),
                (-1.5, 1.5),
                (-2, 0),
                (0, -2),
                (-1.5, -1.5),
                (1.5, -1.5),
            )
        ]
    )
    pairs = (ring[:4] + ring[4:]) / 2
    estimate = np.median(pairs, axis=0)
    isolated = (centre > ring.max(axis=0) + 0.045) | (centre < ring.min(axis=0) - 0.045)
    valid = (ring.min(axis=0) > -100) & (centre > -100)
    consistent = np.ptp(pairs, axis=0) < 0.075
    delta = estimate - centre
    return np.where(valid & isolated & consistent & (abs(delta) > 0.11), delta, 0)


def centreline(line, width, road):
    """Sample only the connected strip of carriageway containing this way."""
    distances = np.linspace(0, line.length, max(2, math.ceil(line.length / 2) + 1))

    def points(offset):
        d = np.clip(distances + offset, 0, line.length)
        return sh.get_coordinates(sh.line_interpolate_point(line, d))

    xy = points(0)
    tangent = points(2) - points(-2)
    normals = (
        tangent[:, ::-1]
        * [-1, 1]
        / np.maximum(np.linalg.norm(tangent, axis=1, keepdims=True), 1e-6)
    )
    rays = sh.linestrings(np.stack([xy - 10 * normals, xy + 10 * normals], axis=1))
    parts, indices = sh.get_parts(sh.intersection(rays, road), return_index=True)
    offsets = np.full(len(xy), np.nan)
    widths = np.full(len(xy), np.nan)
    for span, i in zip(parts, indices):
        if span.geom_type != "LineString" or not 4.5 <= span.length <= min(
            10, width + 2
        ):
            continue
        a, b = np.array([span.coords[0], span.coords[-1]])
        ends = (np.array([a, b]) - xy[i]) @ normals[i]
        if ends.min() > 0 or ends.max() < 0:
            continue
        shift = ends.mean()
        if abs(shift) <= min(3.5, width * 0.48):
            offsets[i] = shift
            widths[i] = span.length
    valid = np.isfinite(offsets)
    if valid.sum() < 3:
        return line, 0, 0
    # Reject one-sided mouths of side streets. Bridge short gaps using the
    # reliable measurements on either side, fading to the survey elsewhere.
    normal_width = np.nanmedian(widths)
    valid &= widths <= normal_width + 1.3
    if valid.sum() < 3:
        return line, 0, 0
    indices = np.flatnonzero(valid)
    pos = np.arange(len(xy))
    nearest = np.minimum(
        pos - np.maximum.accumulate(np.where(valid, pos, -100)),
        np.minimum.accumulate(np.where(valid, pos, len(xy) + 100)[::-1])[::-1] - pos,
    )
    shifts = np.interp(pos, indices, offsets[valid]) * np.clip((12 - nearest) / 6, 0, 1)
    shifted = np.pad(shifts, 2, mode="edge")
    smooth = np.median(np.lib.stride_tricks.sliding_window_view(shifted, 5), axis=1)
    smooth = np.convolve(
        np.pad(smooth, 1, mode="edge"), [0.25, 0.5, 0.25], mode="valid"
    )
    # Interpolation through a junction must never move the stripe across
    # a splitter island or into a different carriageway.
    moved = xy + normals * smooth[:, None]
    safe = sh.covers(road, sh.linestrings(np.stack([xy, moved], axis=1)))
    moved[~safe] = xy[~safe]
    return (
        sh.LineString(moved).simplify(0.045),
        int(valid.sum()),
        float(np.max(abs(smooth[safe]), initial=0)),
    )


def packed(line):
    return np.rint(sh.get_coordinates(line) * 10).astype(int).ravel().tolist()


def finish(task):
    stage, n = task
    root = stage / "public/city/v1"
    manifest = json.loads((root / "manifest.json").read_text())
    files = {}
    stats = Counter()
    changes, marks = [], []

    def read(name):
        raw = (root / name).read_bytes()
        if hashlib.sha256(raw).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(raw)

    def write(name, buf):
        (root / name).write_bytes(buf)
        files[name] = hashlib.sha256(buf).hexdigest()
        return files[name]

    group_name = f"streets-{n}.dat"
    group = json.loads(read(group_name))
    for row in range(4):
        for col in range(4):
            i = (n // 10 * 4 + row) * 40 + n % 10 * 4 + col
            stats["cells"] += 1
            name = f"{i}.bin"
            raw = read(name)
            offset = 4 + int.from_bytes(raw[:4], "little")
            meta = json.loads(raw[4:offset])
            roads = [
                r
                for r in meta.get("s", [])
                if r[:2] == ["road", "tar"] and r[2] >= 50 and r[3] == 2
            ]
            entries = meta.get("sections", [])
            blocks = {}
            asphalt = []
            surfaces = []
            tx, ty = corner(i)
            ox, oz = point(tx, ty)
            for num, _ in entries:
                block = json.loads(read(f"surface-{num}.dat"))
                if not block["faces"]:
                    continue
                blocks[num] = block
                faces = np.asarray(block["faces"])
                tri = faces[faces[:, 0] == 1, 1:]
                tops = faces[np.isin(faces[:, 0], (1, 2, 5)), 1:]
                if len(tops):
                    surfaces.append(np.asarray(block["vertices"])[:, [0, 2]][tops])
                if len(tri) and roads:
                    asphalt.extend(
                        sh.polygons(np.asarray(block["vertices"])[:, [0, 2]][tri])
                    )
            if surfaces:
                pixels = terrain_pixels(tx, ty)
                fixes, correction = ground_repairs(pixels, ox, oz, surfaces)
                changed = bool(fixes)
                if fixes:
                    meta["streetGround"] = fixes
                    stats["groundSamples"] += len(fixes)
                for entry in entries:
                    num = entry[0]
                    if num not in blocks:
                        continue
                    block = blocks[num]
                    faces = np.asarray(block["faces"])
                    verts = np.asarray(block["vertices"], dtype=float)
                    # A change is a delta to the raw terrain only. Keep the
                    # same kerb rise and dropped crossings.
                    u, v = (
                        (verts[:, 0] - ox) * 2 + 149.5,
                        (verts[:, 2] - oz) * 2 + 149.5,
                    )
                    delta = residuals(pixels, u, v)
                    if correction is not None:
                        raw_delta = interpolate(correction, u, v)
                        delta = np.where(abs(raw_delta) > 0.001, raw_delta, delta)
                    delta[faces[faces[:, 0] == 3, 1:]] = 0
                    hits = np.flatnonzero(delta)
                    if not len(hits):
                        continue
                    for j in hits:
                        x, h, z = block["vertices"][j]
                        fixed = round(h + float(delta[j]), 3)
                        block["vertices"][j][1] = fixed
                        changes.append([i, x, z, h, fixed])
                    entry[1] = write(f"surface-{num}.dat", encode(block))
                    changed = True
                if changed:
                    header = json.dumps(
                        meta, separators=(",", ":"), ensure_ascii=False
                    ).encode()
                    write(
                        name,
                        gzip.compress(
                            len(header).to_bytes(4, "little") + header + raw[offset:],
                            mtime=0,
                        ),
                    )
            if not roads:
                continue
            road = sh.union_all(asphalt, grid_size=0.001) if asphalt else sh.Polygon()
            sh.prepare(road)
            # Close the cross sections with the surveyed geometry halo.
            # Otherwise every 625 m tile edge behaves like a kerb.
            outline = sh.box(ox, oz, ox + 625, oz + 625)
            apron = []
            for poly in geometry(group.get(str(i), []), "carriageway"):
                area = scale(poly, xfact=0.1, yfact=0.1, origin=(0, 0))
                if not outline.covers(area):
                    apron.append(area.difference(outline))
            joined = sh.union_all([road, *apron], grid_size=0.001) if apron else road
            sh.prepare(joined)
            paint = []
            for _, _, dm, _, rings in roads:
                line = sh.LineString(np.asarray(rings[0]).reshape(-1, 2) / 10)
                if line.length <= dm / 10:
                    continue
                stats["ways"] += 1
                fitted, samples, shift = centreline(line, dm / 10, joined)
                stats["sections"] += samples
                if shift >= 0.15:
                    marks.append([i, *rings[0][:2], round(shift, 3)])
                paint.append(["centre", "tar", dm, 2, [packed(fitted)]])
            if paint:
                group.setdefault(str(i), []).extend(paint)
    write(group_name, encode(group))
    return files, stats, changes, marks


def build(stage):
    root = stage / "public/city/v1"
    report = stage / "street-finish.json"
    if report.exists():
        raise ValueError("Already finished street surfaces")
    manifest = json.loads((root / "manifest.json").read_text())
    stats, changes, marks = Counter(), [], []
    with ProcessPoolExecutor(max_workers=5) as pool:
        for files, counts, edits, lines in pool.map(
            finish, ((stage, n) for n in range(60))
        ):
            manifest.update(files)
            stats.update(counts)
            changes.extend(edits)
            marks.extend(lines)
            if stats["cells"] % 160 == 0:
                print(stats, len(changes), len(marks), flush=True)
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    stats.update(
        {
            "adjustedWays": len(marks),
            "heightEdits": len(changes),
        }
    )
    report.write_text(
        json.dumps(
            {
                "totals": stats,
                "heights": changes,
                "centres": marks,
            }
        )
    )
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
