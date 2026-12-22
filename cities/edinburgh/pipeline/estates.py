"""Find residential developments missing from the ground survey and fit finished grades."""

import gzip
import json
from collections import defaultdict
from pathlib import Path

import numpy as np
import shapely as sh
from fetch import cache
from points import square
from scipy import ndimage
from scipy.spatial import cKDTree

RESIDENTIAL = {
    "house",
    "detached",
    "semidetached_house",
    "terrace",
    "bungalow",
    "residential",
    "apartments",
    "yes",
}
STREETS = {"residential", "living_street"}


# British National Grid metres throughout. Raster rows run south.
def heights(x, y, layer="DTM"):
    col = np.floor((x - 310000) * 2).astype(int)
    row = np.floor((680000 - y) * 2).astype(int)
    key = (row // 2000) * 25 + col // 2000
    out = np.full(x.shape, np.nan)
    for k in np.unique(key):
        mask = (key == k) & (col >= 0) & (row >= 0) & (col < 50000) & (row < 30000)
        if mask.any():
            out[mask] = square(int(k % 25), int(k // 25), layer)[
                row[mask] % 2000, col[mask] % 2000
            ]
    out[out < -100] = np.nan
    return out


def inputs():
    roads, names, protected = [], [], []
    with (cache / "street-features.jsonl").open() as f:
        for line in f:
            _, tags, geom = json.loads(line)
            if not geom or not isinstance(tags, dict):
                continue
            kind = tags.get("highway")
            if (
                kind in {"steps", "primary", "trunk", "motorway", "secondary"}
                or tags.get("bridge", "no") != "no"
                or tags.get("tunnel", "no") != "no"
                or tags.get("natural") == "water"
            ):
                protected.append(sh.from_wkb(geom))
            elif kind in STREETS:
                roads.append(sh.from_wkb(geom))
                names.append(tags.get("name", ""))
    buildings = {}
    with (cache / "outline.jsonl").open() as f:
        for line in f:
            if not line.startswith('["building"'):
                continue
            _, _, tags, geom = json.loads(line)
            kind = tags.get("building")
            if kind not in RESIDENTIAL or tags.get("amenity") or tags.get("shop"):
                continue
            for poly in sh.get_parts(sh.from_wkb(geom)):
                if poly.geom_type == "Polygon" and 38 <= poly.area <= (
                    1500 if kind == "apartments" else 360
                ):
                    buildings[poly.normalize().wkb] = poly
    return (
        np.array(list(buildings.values())),
        sh.STRtree(roads),
        np.array(names),
        sh.STRtree(protected),
    )


def detect(shapes, roads):
    centres = sh.get_coordinates(sh.point_on_surface(shapes))
    # Sample inside each footprint, ignoring building edges, trees and invalid returns.
    u, v = np.meshgrid(np.arange(-2, 3), np.arange(-2, 3))
    x, y = (centres[:, :, None] + np.array([u.ravel(), v.ravel()])).transpose(1, 0, 2)
    inside = sh.contains_xy(shapes[:, None], x, y)
    relief = np.full(x.shape, np.nan)
    # Group the probes by kilometre square to avoid loading the survey into RAM.
    keys = ((680000 - centres[:, 1]) // 1000) * 25 + (centres[:, 0] - 310000) // 1000
    for k in np.unique(keys):
        idx = np.flatnonzero(keys == k)
        relief[idx] = heights(x[idx], y[idx], "DSM") - heights(x[idx], y[idx])
    valid = inside & np.isfinite(relief)
    absent = (valid.sum(1) >= 12) & (
        (valid & (relief < 1.25)).sum(1) >= valid.sum(1) * 0.85
    )
    near = np.zeros(len(centres), bool)
    near[roads.query(shapes, predicate="dwithin", distance=32)[0]] = True
    absent &= near
    # Some survey patches contain a copy of the bare ground in BOTH
    # rasters. They cannot establish that any roofs were absent.
    candidates = np.flatnonzero(absent)
    u, v = np.meshgrid(np.arange(-30, 31, 5), np.arange(-30, 31, 5))
    for k in np.unique(keys[candidates]):
        idx = candidates[keys[candidates] == k]
        a, b = (centres[idx, :, None] + np.array([u.ravel(), v.ravel()])).transpose(
            1, 0, 2
        )
        diff = heights(a, b, "DSM") - heights(a, b)
        absent[idx] &= (diff > 0.01).sum(1) >= 5
    tree = cKDTree(centres)
    matched = np.flatnonzero(absent)
    local = tree.query_ball_point(centres[matched], 45)
    count = np.array([absent[i].sum() for i in local])
    strong = matched[(count >= 6) & (count >= 0.6 * np.array(list(map(len, local))))]
    # Include the outer row of homes, even where it borders an older street.
    hits = matched[cKDTree(centres[strong]).query(centres[matched])[0] <= 36]
    sites = cKDTree(centres[hits])
    neighbours = sites.query_ball_tree(sites, 55)
    seen = set()
    groups = []
    for i in range(len(hits)):
        if i in seen:
            continue
        group = set()
        todo = [i]
        while todo:
            j = todo.pop()
            if j in group:
                continue
            group.add(j)
            todo.extend(neighbours[j])
        seen.update(group)
        if len(group) >= 8:
            groups.append(hits[sorted(group)])
    return centres, groups


def fit_grade(raw, sigma=9):
    """Robust 22.5 m Gaussian trend on a 2.5 m lattice, in metres."""
    valid = np.isfinite(raw)
    clean = np.where(valid, raw, 0.0)
    support = np.maximum(ndimage.gaussian_filter(valid.astype(float), sigma), 1e-10)
    grade = ndimage.gaussian_filter(clean, sigma) / support
    # Replace outliers by the local trend before refitting. Keeping the
    # weights symmetric avoids moving the slope uphill beside a large pit.
    for _ in range(4):
        delta = clean - grade
        adjusted = grade + delta / (1 + (delta / 0.65) ** 2)
        grade = ndimage.gaussian_filter(adjusted * valid, sigma) / support
    return grade


def fade(distance, inner, outer):
    t = np.clip((outer - distance) / (outer - inner), 0, 1)
    return t * t * (3 - 2 * t)


def distances(tree, points, limit):
    if not len(tree.geometries) or not len(points):
        return np.full(len(points), np.inf)
    pairs, d = tree.query_nearest(
        points, max_distance=limit, return_distance=True, all_matches=False
    )
    result = np.full(len(points), np.inf)
    result[pairs[0]] = d
    return result


def surface(shapes, indices, roads, names, protected, existing):
    a, b, c, d = sh.total_bounds(shapes[indices])
    # Shared grid nodes even across 625 m cell and source TIFF boundaries.
    left, top = np.floor([(a - 310000) / 2.5, (680000 - d) / 2.5]).astype(int) - 52
    right, bottom = np.ceil([(c - 310000) / 2.5, (680000 - b) / 2.5]).astype(int) + 52
    ix, iz = np.meshgrid(np.arange(left, right + 1), np.arange(top, bottom + 1))
    x = 310000 + ix * 2.5
    y = 680000 - iz * 2.5
    raw = heights(x, y)
    mask = (
        (x >= a - 40) & (x <= c + 40) & (y >= b - 40) & (y <= d + 40) & np.isfinite(raw)
    )
    points = sh.points(x[mask], y[mask])
    home = distances(sh.STRtree(shapes[indices]), points, 36)
    road = distances(roads, points, 24)
    extent = np.maximum(fade(home, 6, 19), fade(road, 9, 22) * fade(home, 21, 35))
    extent *= 1 - fade(distances(protected, points, 17), 6, 16)
    extent *= 1 - fade(distances(existing, points, 10), 1.5, 9)
    # Reduce the smoothing radius as we approach unchanged roads or houses.
    # Fading a broad trend straight into the survey can produce a new ridge
    # when a construction mound or real hillside straddles that boundary.
    inside = np.zeros_like(raw, dtype=bool)
    inside[mask] = extent > 0
    distance = ndimage.distance_transform_edt(inside)
    smooth = np.nan_to_num(raw)
    for sigma in (1, 2, 4, 9):
        trend = fit_grade(raw, sigma)
        blend = 1 - fade(distance, 0.65 * sigma, 2.2 * sigma)
        smooth += blend * (trend - smooth)
    # Smooth joins on narrow sites without pulling the centre of a road
    # towards levels outside the site. Neighbours with no data are excluded.
    confidence = np.zeros_like(raw)
    confidence[mask] = extent
    valid = np.isfinite(raw)
    support = np.maximum(ndimage.uniform_filter(valid.astype(float), 3), 1e-6)
    ground = np.nan_to_num(raw)
    for _ in range(16):
        joined = ground + confidence * (smooth - ground)
        smooth = ndimage.uniform_filter(joined * valid, 3) / support
    # Discourage a new steep ramp on a formerly level join. A real steep
    # slope can stay steep. Fixed nodes never move during relaxation.
    limits = []
    for axis in (0, 1):
        valid_pair = valid & np.roll(valid, 1, axis)
        step = np.abs(ground - np.roll(ground, 1, axis))
        limits.append(np.where(valid_pair, np.maximum(0.16, step), np.inf))
    for _ in range(24):
        joined = ground + confidence * (smooth - ground)
        for axis, limit in enumerate(limits):
            diff = np.roll(joined, 1, axis) - joined
            excess = diff - np.clip(diff, -limit, limit)
            smooth += 0.24 * (excess - np.roll(excess, -1, axis))
    weight = np.rint(extent * 100).astype(int)
    keep = weight > 0
    active = roads.query(points[weight >= 90], predicate="dwithin", distance=2.5)
    streets = sorted(set(names[active[1]]) - {""})
    codes = np.rint(smooth[mask][keep] * 100).astype(int) * 128 + weight[keep]
    return ix[mask][keep], iz[mask][keep], codes, streets


def runs(nodes):
    out = []
    prev = -2
    for index in sorted(nodes):
        if index != prev + 1:
            out.append([index])
        out[-1].append(int(nodes[index]))
        prev = index
    return out


def generate(folder):
    shapes, roads, names, protected = inputs()
    _, groups = detect(shapes, roads)
    cells = defaultdict(dict)
    summaries = []
    known = np.ones(len(shapes), bool)
    for group in groups:
        known[group] = False
    existing = sh.STRtree(shapes[known])
    for group in sorted(groups, key=lambda g: -len(g)):
        ix, iz, values, streets = surface(
            shapes, group, roads, names, protected, existing
        )
        if not len(values):
            continue
        # Nodes on a tile boundary belong to both interpolation grids.
        for x, z, v in zip(ix, iz, values):
            for col in {x // 250, (x - 1) // 250}:
                for row in {z // 250, (z - 1) // 250}:
                    if not (0 <= col < 40 and 0 <= row < 24):
                        continue
                    grid = cells[int(col + 40 * row)]
                    i = int((z - 250 * row) * 251 + x - 250 * col)
                    if grid.get(i, 0) % 128 < v % 128:
                        grid[i] = v
        summaries.append(
            {
                "footprints": len(group),
                "bounds": sh.total_bounds(shapes[group]).round().astype(int).tolist(),
                "streets": streets,
            }
        )
    for i in range(960):
        path = folder / f"{i}.bin"
        raw = gzip.decompress(path.read_bytes())
        end = 4 + int.from_bytes(raw[:4], "little")
        obj = json.loads(raw[4:end])
        if not cells.get(i) and "g" not in obj:
            continue
        if i in cells:
            obj["g"] = runs(cells[i])
        else:
            del obj["g"]
        header = json.dumps(obj, separators=(",", ":"), allow_nan=False).encode()
        payload = len(header).to_bytes(4, "little") + header + raw[end:]
        path.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
    report = {"crs": "EPSG:27700", "cells": sorted(cells), "areas": summaries}
    (folder / "estates.json").write_text(
        json.dumps(report, indent=2, ensure_ascii=False) + "\n"
    )
    print(
        len(summaries),
        "candidate areas,",
        sum(r["footprints"] for r in summaries),
        "footprints,",
        len(cells),
        "cells",
    )


if __name__ == "__main__":
    generate(Path("public/city/v1"))
