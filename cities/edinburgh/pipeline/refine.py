"""Enrich complete v1 cells in staging. Never modify the raw height or walking grids."""

import argparse
import gzip
import json
import math
import time
from collections import Counter
from pathlib import Path

import numpy as np
import shapely as sh
from details import Inventory, metres
from points import square, windows
from roofs import axes, basis, choose, raised_section
from scipy.spatial import cKDTree
from survey import pilots

folder = Path("public/city/v1")
colours = {
    "brick": 0xA36450,
    "sandstone": 0xB39A7F,
    "stone": 0xA29583,
    "concrete": 0xAFA99E,
    "glass": 0x72888F,
    "wood": 0x9B7859,
    "render": 0xD3CABB,
    "metal": 0x889099,
    "granite": 0x918A87,
    "red": 0x9D5546,
    "white": 0xE3DFD7,
    "brown": 0x865E49,
    "grey": 0x999792,
}


def mapped(poly, height, tags):
    outline = np.asarray(poly.exterior.coords[:-1])
    angle = axes(outline)
    if tags.get("roof:orientation") == "across":
        angle = (angle + 90) % 180
    direction = metres(tags.get("roof:direction"))
    if direction or tags.get("roof:direction") == "0":
        angle = round(direction - 90) % 180
    width = basis(outline, outline, angle)[2]
    rise = metres(tags.get("roof:height"))
    pitch = metres(tags.get("roof:angle"))
    if not rise and 5 <= pitch <= 65:
        rise = width * 0.5 * math.tan(math.radians(pitch))
    if tags.get("roof:shape") == "flat":
        rise = 0
    elif rise <= 0 or rise >= height / 10 - 1.8:
        return None
    return [3, height, round(rise * 10), angle, 0]


def sections(inventory, g, base, h, kind):
    # Keep the parent for collisions. Replace only the visual shell, and only
    # when all ground-level sections meet along valid, quantised boundaries.
    indices = inventory.part_index.query(g, predicate="intersects")
    if not len(indices) or len(indices) > 30:
        return
    remaining = sh.set_precision(g, 0.1)
    result = []
    for i in sorted(indices):
        part, tags = inventory.parts[i]
        if metres(tags.get("min_height")) or part.area > g.area * 0.98:
            continue
        if not g.buffer(0.3).covers(part):
            continue
        piece = sh.intersection(remaining, part, grid_size=0.1)
        if piece.geom_type not in ("Polygon", "MultiPolygon"):
            continue
        if piece.area < 9 or piece.area < part.area * 0.93:
            continue
        result.append((piece, tags))
        remaining = sh.difference(remaining, piece, grid_size=0.1)
        if remaining.geom_type not in ("Polygon", "MultiPolygon"):
            return
    if not result:
        return
    if remaining.area:
        result.append((remaining, {}))
    sections = []
    for geom, tags in result:
        for poly in sh.get_parts(geom):
            if poly.geom_type != "Polygon" or poly.area < 5 or not poly.is_valid:
                return
            height = metres(tags.get("height")) or 3.2 * metres(
                tags.get("building:levels")
            )
            top = round(10 * height) if 2.5 < height < 85 else h
            profile, _ = choose(poly, base, top, kind, tags.get("roof:shape"), tags)
            if not profile:
                profile = mapped(poly, top, tags)
            if not profile:
                if not height:
                    return
                profile = [3, top, 0, 0, 0]
            rings = [
                [round(v * 10) for xy in list(r.coords)[:-1] for v in xy]
                for r in [poly.exterior, *poly.interiors]
            ]
            sections.append([rings, profile])
    if len(sections) > 1 and np.ptp([s[1][1] for s in sections]) >= 8:
        return sections


def building(row, inventory):
    oid, base, h, kind, _, model, rings, *roof = row
    if model:
        return {}, ["landmark"]
    coords = [np.asarray(r).reshape(-1, 2) / 10 for r in rings]
    g = sh.Polygon(coords[0], coords[1:])
    if not g.is_valid or g.is_empty:
        return {}, ["invalid"]
    tags = inventory.tags.get(oid, {})
    extra = {}
    shape = roof[0][0] if roof else ""
    doors = inventory.entrances(g)
    if doors:
        extra["d"] = doors
    levels = metres(tags.get("building:levels"))
    if 1 <= levels <= 25 and 2.3 <= h / 10 / levels <= 5.8:
        extra["l"] = int(levels)
    paint = tags.get("building:colour", tags.get("building:material", "")).lower()
    if not paint and kind in (1, 2, 3, 7) and tags.get("start_date", "").isdigit():
        year = int(tags["start_date"])
        if 1500 <= year < 1919:
            extra["c"] = 0xB19B80 - (oid % 8) * 0x020202
            extra["historic"] = True
    if paint in colours:
        extra["c"] = colours[paint]
    elif (
        len(paint) == 7
        and paint.startswith("#")
        and all(c in "0123456789abcdef" for c in paint[1:])
    ):
        extra["c"] = int(paint[1:], 16)
    if kind == 6 and (tower := raised_section(g, base / 10, h / 10)):
        extra["tower"] = tower
    try:
        parts = sections(inventory, g, base / 10, h, kind)
    except sh.errors.GEOSException:
        # A footprint with unstable topology retains its complete parent shell.
        parts = None
    if parts:
        extra["parts"] = parts
        return extra, ["parts"]
    profile, report = choose(g, base / 10, h, kind, shape, tags)
    if profile:
        extra["r"] = profile
    elif ("roof:angle" in tags or "roof:height" in tags) and (
        profile := mapped(g, h, tags)
    ):
        extra["r"] = profile
        report = ["mapped"]
    return extra, report


def match_trees(src, points):
    # Match once across the city, including trees just beyond the pilot boundary.
    # Multiple council IDs can refer to exactly the same trunk. Keep every ID
    # and obstacle, drawing the best supported crown once.
    coords = []
    owners = []
    winners = {}
    duplicates = set()
    for i in range(960):
        with gzip.open(src / f"{i}.bin") as f:
            rows = json.loads(f.read(int.from_bytes(f.read(4), "little")))["t"]
        for j, r in enumerate(rows):
            key = (r[0], r[1])
            owner = (i, j)
            score = (bool(r[5] or r[6]), r[3], r[4])
            if key in winners:
                prev, other = winners[key]
                if score <= prev:
                    duplicates.add(owner)
                    continue
                duplicates.add(other)
            winners[key] = (score, owner)
    for coord, (_, owner) in winners.items():
        coords.append(coord)
        owners.append(owner)
    matches = set()
    if coords and len(points):
        distances, ids = cKDTree(np.asarray(coords) / 10).query(
            points, distance_upper_bound=2
        )
        # A single OSM tree supports at most one existing trunk.
        matches = {owners[i] for i in ids[np.isfinite(distances)]}
    return matches, duplicates


def vegetation(rows, trees, cell_id):
    # Compare the two axes of the upper crown in a local surface window.
    # Only adjust silhouettes. Retain existing trunk positions and collision radii.
    if not rows:
        return Counter()
    x, z, base, height, spread, dx, dz = np.array([r[:7] for r in rows]).T / 10
    matches, duplicates = trees
    cx, cz = x + dx, z + dz
    offsets = np.arange(-4, 5)
    u, v = np.meshgrid(offsets, offsets)
    xx = cx[:, None] + u.ravel() * 0.25 * spread[:, None]
    zz = cz[:, None] + v.ravel() * 0.25 * spread[:, None]
    yy = np.full(xx.shape, -1000.0)
    for i, j, a, b in windows((xx.min(), zz.min(), xx.max(), zz.max())):
        mask = (xx >= a) & (xx < a + 1000) & (zz >= b) & (zz < b + 1000)
        if mask.any():
            yy[mask] = square(i, j, "DSM")[
                ((zz[mask] - b) * 2).astype(int), ((xx[mask] - a) * 2).astype(int)
            ]
    frac = (yy - base[:, None]) / height[:, None]
    crown = (frac > 0.56) & (frac < 1.16)
    horizontal = crown.sum(axis=1)
    ratio = ((crown @ (u.ravel() ** 2) + 12) / (crown @ (v.ravel() ** 2) + 12)) ** 0.25
    stats = Counter()
    for k, r in enumerate(rows):
        if (cell_id, k) in duplicates:
            r.append(0)
            stats["duplicates"] += 1
            continue
        supported = (cell_id, k) in matches
        if supported:
            stats["osmNearby"] += 1
        if (
            r[7] == 2
            or not (11 if supported else 14) <= horizontal[k] <= 76
            or not crown[k, 40]
        ):
            continue
        aspect = round(float(np.clip(ratio[k], 0.8, 1.25)) * 10)
        if aspect != 10:
            r.append(aspect)
            stats["crowns"] += 1
    return stats


def cell(i, src, dst, inventory, trees, log):
    raw = gzip.decompress((src / f"{i}.bin").read_bytes())
    end = 4 + int.from_bytes(raw[:4], "little")
    tile = json.loads(raw[4:end])
    if "f" in tile:
        raise ValueError("Use an unrefined baseline for comparison")
    features = {}
    stats = Counter()
    for j, row in enumerate(tile["b"]):
        extra, report = building(row, inventory)
        if extra:
            features[j] = extra
        stats[report[0]] += 1
        stats["towers"] += int("tower" in extra)
        stats["entrances"] += len(extra.get("d", []))
        stats["levels"] += int("l" in extra)
        stats["materials"] += int("c" in extra and "historic" not in extra)
        stats["historic"] += int("historic" in extra)
        print(json.dumps([i, j, row[0], *report]), file=log)
    tile["f"] = features
    stats.update(vegetation(tile["t"], trees, i))
    count = len(tile["s"])
    inventory.streets(tile, i % 40 * 625 - 12500, i // 40 * 625 - 7500)
    stats.update(s[0] for s in tile["s"][count:])
    header = json.dumps(tile, separators=(",", ":"), allow_nan=False).encode()
    payload = len(header).to_bytes(4, "little") + header + raw[end:]
    tmp = dst / f"{i}.partial"
    tmp.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
    tmp.replace(dst / f"{i}.bin")
    return stats


def pilot_cells(p):
    return [
        i
        for i in range(960)
        if max(
            abs(310312.5 + i % 40 * 625 - p["east"]),
            abs(679687.5 - i // 40 * 625 - p["north"]),
        )
        < 730
    ]


def run(src, dst, ids, work):
    dst.mkdir(parents=True, exist_ok=True)
    inventory = Inventory()
    trees = match_trees(src, inventory.trees)
    totals = Counter()
    report = {}
    start = time.monotonic()
    with (work / "fits.jsonl").open("w") as log:
        for n, i in enumerate(ids):
            stats = cell(i, src, dst, inventory, trees, log)
            report[i] = stats
            totals.update(stats)
            if n % 10 == 0:
                print(n, i, round(time.monotonic() - start, 1), stats, flush=True)
    print(totals, flush=True)
    (work / "refinement.json").write_text(
        json.dumps({"totals": totals, "cells": report}, indent=2) + "\n"
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--pilot", action="store_true")
    parser.add_argument("--source", type=Path, default=folder)
    parser.add_argument("--stage", type=Path, default=Path("."))
    parser.add_argument("--tile", type=int, choices=range(15))
    args = parser.parse_args()
    ids = range(960)
    if args.pilot:
        ids = list(dict.fromkeys(i for p in pilots for i in pilot_cells(p)))
    elif args.tile is not None:
        ids = [i for i in ids if (i // 320) * 5 + i % 40 // 8 == args.tile]
    run(args.source, args.stage / folder, ids, args.stage)
