"""Fit the frozen council lighting inventory and mapped litter bins to the street edges."""

import argparse
import gzip
import hashlib
import json
import math
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely as sh
from shapely.ops import nearest_points
from street_city import terrain
from street_model import cell, corner, point
from timetable import encode


def union(parts):
    return sh.union_all(parts, grid_size=0.001) if parts else sh.Polygon()


def fit(p, kind, foot, traffic, walls):
    """Map metres. Inset the whole base, including the desktop iron collar."""
    lamp = kind == "street_lamp"
    inset = 0.21 if lamp else 0.36
    limit = 2.5 if lamp else 4
    # Clip locally before buffering. Shared triangle, block and tile seams
    # have already been dissolved, so none can act as a false kerb.
    window = sh.box(p.x - 6, p.y - 6, p.x + 6, p.y + 6)

    def clip(area):
        return sh.clip_by_rect(area, *window.bounds).buffer(0)

    path = clip(foot)
    asphalt = clip(traffic)
    buildings = clip(walls)
    safe = path.difference(asphalt).difference(buildings)
    inner = safe.buffer(-inset, quad_segs=4)
    q = p
    if not inner.is_empty:
        # A pavement bordering a carriageway gets its furniture at the kerb.
        # Standalone paths use whichever outer edge is nearer the observation.
        edge = inner.boundary
        if not asphalt.is_empty:
            kerb = edge.intersection(asphalt.buffer(inset + 0.12, quad_segs=4))
            if not kerb.is_empty and p.distance(kerb) <= limit:
                edge = kerb
        candidate = nearest_points(p, edge)[1]
        if p.distance(candidate) <= limit and (
            path.covers(p)
            or asphalt.distance(p) < inset
            or buildings.distance(p) < inset
        ):
            q = candidate
    # A narrow path may have no space for furniture. Try the adjacent
    # verge, never the carriageway. Keep existing clear off-path locations.
    if (
        asphalt.distance(q) < inset - 0.02
        or buildings.distance(q) < inset - 0.02
        or (path.covers(q) and path.boundary.distance(q) > inset + 0.1)
    ):
        free = window.difference(union([asphalt, buildings, path]).buffer(inset))
        if free.is_empty or p.distance(free) > limit:
            return None
        q = nearest_points(p, free)[1]
    # Orient road lights over traffic, path lights over the walking strip.
    if not asphalt.is_empty and q.distance(asphalt) <= 3:
        target = nearest_points(q, asphalt)[1]
        dx, dz = target.x - q.x, target.y - q.y
        arm = 1.05
    elif not path.is_empty and q.distance(path) <= 2:
        target = nearest_points(q, path.boundary)[1]
        sign = -1 if path.covers(q) else 1
        dx, dz = sign * (target.x - q.x), sign * (target.y - q.y)
        arm = 0.52
    else:
        dx = dz = arm = 0
    return q, round(math.atan2(-dx, dz), 5), arm


def build(stage):
    root = stage / "public/city/v1"
    manifest = json.loads((root / "manifest.json").read_text())
    if (stage / "fixture-report.json").exists():
        raise ValueError("Use an unfitted street stage")

    def read(name):
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(data)

    layer = next(
        l
        for l in json.loads(read("layers.dat"))["layers"]
        if l["name"] == "Lighting columns"
        and l["source"] == "City of Edinburgh Council"
    )
    rows = json.loads(read(layer["file"]))
    if not rows or len(rows) != layer["count"]:
        raise ValueError("Missing lighting column records")
    source = defaultdict(list)
    stats = Counter()
    seen = set()
    for x, z, name, _, _, key, *_ in rows:
        if (x, z) in seen:
            stats["coincident columns"] += 1
            continue
        seen.add((x, z))
        source[cell(322500 + x, 672500 - z)].append(
            (int(key), "street_lamp", x, z, name)
        )

    @lru_cache(12)
    def group(n):
        return json.loads(read(f"streets-{n}.dat"))

    def number(i):
        return i // 160 * 10 + i % 40 // 4

    @lru_cache(90)
    def surfaces(i):
        raw = read(f"{i}.bin")
        meta = json.loads(raw[4 : 4 + int.from_bytes(raw[:4], "little")])
        parts = defaultdict(list)
        bins = []
        for num, _ in meta.get("sections", []):
            block = json.loads(read(f"surface-{num}.dat"))
            bins.extend(
                (k, kind, x, z, "")
                for k, kind, x, z, *_ in block["objects"]
                if kind == "waste_basket"
            )
            if not block["faces"]:
                continue
            vertices = np.asarray(block["vertices"])[:, [0, 2]]
            faces = np.asarray(block["faces"])
            for k in (1, 2, 3, 5):
                triangles = faces[faces[:, 0] == k, 1:]
                if len(triangles):
                    parts[k].extend(sh.polygons(vertices[triangles]))
        # Include the road and footpath paint underneath gaps in the survey.
        for kind, _, width, _, rings in meta.get("s", []) + group(number(i)).get(
            str(i), []
        ):
            if kind in ("pavement", "carriageway", "verge"):
                paths = [
                    np.asarray(r).reshape(-1, 2) / 10 for r in rings if len(r) >= 6
                ]
                if paths:
                    poly = sh.Polygon(paths[0], paths[1:])
                    parts[kind].append(poly if poly.is_valid else poly.buffer(0))
            elif kind in (
                "road",
                "walk",
                "cycle_lane",
                "cycle_track",
                "steps",
                "zebra",
            ):
                for r in rings:
                    if len(r) >= 4 and width:
                        line = sh.LineString(np.asarray(r).reshape(-1, 2) / 10)
                        parts[kind].append(line.buffer(width / 20, quad_segs=4))
        for b in meta["b"]:
            paths = [np.asarray(r).reshape(-1, 2) / 10 for r in b[6] if len(r) >= 6]
            if paths:
                poly = sh.Polygon(paths[0], paths[1:])
                parts["walls"].append(poly if poly.is_valid else poly.buffer(0))
        return bins, {k: sh.STRtree(v) for k, v in parts.items()}

    sample = lru_cache(6)(terrain)
    result = defaultdict(list)
    report = []
    for i in range(960):
        bins, _ = surfaces(i)
        if not bins and not source[i]:
            continue
        x0, z0 = point(*corner(i))
        bounds = sh.box(x0 - 7, z0 - 7, x0 + 632, z0 + 632)
        nearby = defaultdict(list)
        for j in range(max(0, i // 40 - 1), min(24, i // 40 + 2)):
            for col in range(max(0, i % 40 - 1), min(40, i % 40 + 2)):
                _, data = surfaces(j * 40 + col)
                for k, index in data.items():
                    nearby[k].extend(index.geometries[index.query(bounds)])

        # Use the actual upper faces first. Fill unmodelled areas in the
        # same order as paintStreets. Nominal road widths cannot erase a kerb.
        def merge(*kinds, nearby=nearby):
            return union([p for k in kinds for p in nearby[k]])

        raised = merge(2)
        pavement = union([raised, merge("pavement")])
        roads = union(
            [
                merge(1, 3, 5, "cycle_lane", "cycle_track", "steps", "zebra"),
                merge("carriageway").difference(raised),
                merge("road").difference(union([pavement, merge("verge")])),
            ]
        )
        foot = union(
            [pavement, merge("walk").difference(union([raised, roads, merge("verge")]))]
        )
        walls = merge("walls")
        for key, kind, x, z, name in source[i] + bins:
            p = sh.Point(x, z)
            placement = fit(p, kind, foot, roads, walls)
            if not placement:
                stats["unresolved " + kind] += 1
                report.append([key, kind, name, x, z, None])
                continue
            q, rotation, arm = placement
            u, v = round(q.x, 3), round(q.y, 3)
            owner = cell(322500 + u, 672500 - v)
            try:
                h = round(sample(*corner(owner))(322500 + u, 672500 - v), 3)
            except ValueError:
                stats["no terrain"] += 1
                continue
            solid = raised.covers(q)
            result[owner].append([key, kind, u, v, rotation, solid, False, h, arm])
            stats[kind] += 1
            if p.distance(q) > 0.01:
                stats["adjusted " + kind] += 1
            report.append([key, kind, name, x, z, u, v])
        if i % 40 == 0:
            print(i, dict(stats), flush=True)
    for n in range(60):
        data = group(n)
        data["fixtures"] = {i: rows for i, rows in result.items() if number(i) == n}
        name = f"streets-{n}.dat"
        buf = encode(data)
        (root / name).write_bytes(buf)
        manifest[name] = hashlib.sha256(buf).hexdigest()
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    (stage / "fixture-report.json").write_text(
        json.dumps({"source": layer, "totals": stats, "placements": report})
    )
    print(stats, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
