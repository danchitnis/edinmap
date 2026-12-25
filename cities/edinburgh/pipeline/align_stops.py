"""Fit illustrative bus shelters on the pavement and face the boarding kerb."""

import argparse
import gzip
import hashlib
import json
import math
import struct
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

import shapely as sh
from public_fetch import root as inputs
from shapely.ops import nearest_points
from street_city import terrain
from street_detail import geometry
from street_model import cell, corner
from timetable import encode, stops

# Local X points east and Z points south. +U follows the bus. A passenger
# boarding a left-hand traffic lane looks to their right (+V) from the kerb.
COMPASS = {
    name: (i - 2) * math.pi / 4
    for i, name in enumerate(("N", "NE", "E", "SE", "S", "SW", "W", "NW"))
}


def fit(p, bearing, shelter, foot, road, tracks=None):
    # Adopted surface coordinates are decimetres. Combine neighbouring
    # pieces to remove internal seams before seeking a boarding edge.
    window = sh.box(p.x - 140, p.y - 140, p.x + 140, p.y + 140)

    def local(index):
        parts = index.geometries[index.query(window)]
        return sh.union_all(sh.intersection(parts, window))

    asphalt = local(road)
    pavement = local(foot).difference(asphalt)
    cycles = local(tracks) if tracks is not None else sh.Polygon()
    pavement = pavement.difference(cycles)
    # Generous roof, shallow cantilever, then a single post. The margins
    # contain the rendered footprints even after coordinate rounding.
    sizes = [(16, 8, 10), (10, 3.5, 4.4)] if shelter else []
    for width, depth, inset in [*sizes, (0, 0, 3)]:
        interior = pavement.buffer(-inset)
        if interior.is_empty:
            continue
        centre = nearest_points(p, interior)[1]
        if centre.distance(p) > 55:
            continue
        if not asphalt.is_empty:
            edge = nearest_points(centre, asphalt)[1]
            d = centre.distance(edge)
            if 1 < d < 90:
                angle = math.atan2(centre.x - edge.x, edge.y - centre.y)
                agrees = bearing is None or math.cos(angle - bearing) >= 0.55
                if depth and agrees:
                    c, s = math.cos(angle), math.sin(angle)
                    roof = sh.Polygon(
                        [
                            (centre.x + u * c - v * s, centre.y + u * s + v * c)
                            for u, v in [
                                (-width, -depth),
                                (width, -depth),
                                (width, depth),
                                (-width, depth),
                            ]
                        ]
                    )
                    if (
                        pavement.covers(roof)
                        and asphalt.disjoint(roof)
                        and cycles.disjoint(roof)
                    ):
                        return centre, angle, depth
                if not depth:
                    return centre, angle if agrees else bearing, False
        if not depth:
            return centre, bearing, False
    if asphalt.covers(p) or cycles.covers(p):
        return None
    return p, bearing, False


def build(stage):
    root = stage / "public/city/v1"
    report = stage / "stop-report.json"
    if report.exists():
        raise ValueError("Use a fresh stop stage")
    manifest = json.loads((root / "manifest.json").read_text())

    def read(name):
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(data)

    def write(name, data):
        (root / name).write_bytes(data)
        manifest[name] = hashlib.sha256(data).hexdigest()

    layer = next(
        l for l in json.loads(read("layers.dat"))["layers"] if l["name"] == "Bus stops"
    )
    for area in (620, 627, 628, 629, 650):
        name = f"stops-{area}.csv"
        if (
            hashlib.sha256((inputs / name).read_bytes()).hexdigest()
            != layer["input"][name]
        ):
            raise ValueError("Mismatched boarding data")
    official = stops()
    rows = json.loads(read(layer["file"]))
    by_code = {row[5]: row for row in rows}
    obs = json.loads(Path("build/staging/observations.json").read_text())
    codes = {
        q[0]: q[4].get("naptan:AtcoCode") for q in obs["nodes"] if q[3] == "bus_stop"
    }
    for code, row in by_code.items():
        codes[-int.from_bytes(hashlib.sha256(code.encode()).digest()[:6], "big")] = code
        direction = official[code]["Bearing"]
        if direction in COMPASS and direction + "-bound" not in row[3]:
            row[3] += " · Bearing " + direction
    polys = {"pavement": [], "carriageway": []}
    paths = {}
    for n in range(60):
        for records in json.loads(read(f"streets-{n}.dat")).values():
            for kind, items in polys.items():
                items.extend(geometry(records, kind))
            for kind, _, w, _, rings in records:
                if kind not in ("cycle_lane", "cycle_track"):
                    continue
                path = tuple(rings[0])
                if (w, path) not in paths:
                    line = sh.LineString(list(zip(path[::2], path[1::2])))
                    paths[w, path] = line.buffer(w / 2, cap_style="flat")
    tracks = sh.STRtree(list(paths.values()))
    foot, road = (sh.STRtree(polys[k]) for k in ("pavement", "carriageway"))
    stats = Counter()
    moves = []
    affected = defaultdict(set)
    additions = defaultdict(list)
    sample = lru_cache(4)(terrain)

    def section(x, z):
        i = cell(322500 + x, 672500 - z)
        a, b = corner(i)
        return i * 25 + int((322500 + x - a) // 125) + 5 * int((b - 672500 + z) // 125)

    for name in sorted(manifest):
        if not name.startswith("surface-"):
            continue
        raw = read(name)
        if b'"bus_stop"' not in raw:
            continue
        key = int(name[8:-4])
        affected[key // 25].add(key)
        for obj in json.loads(raw)["objects"]:
            ref, kind, x, z, old, _, shelter, base = obj
            if kind != "bus_stop":
                continue
            code = codes.get(ref)
            row = by_code.get(code)
            direction = official[code]["Bearing"] if row else ""
            bearing = COMPASS.get(direction)
            result = fit(sh.Point(x * 10, z * 10), bearing, shelter, foot, road, tracks)
            if not result:
                stats["noPavement"] += 1
                continue
            centre, angle, depth = result
            full = bool(depth)
            slim = depth == 3.5
            if angle is None:
                angle = old
            a, b = round(centre.x / 10, 3), round(centre.y / 10, 3)
            if not (-12500 <= a < 12500 and -7500 <= b < 7500):
                stats["outside"] += 1
                continue
            target = section(a, b)
            if (a, b) != (x, z):
                try:
                    base = round(
                        sample(*corner(target // 25))(a + 322500, 672500 - b), 3
                    )
                except ValueError:
                    stats["noTerrain"] += 1
                    continue
                stats["moved"] += 1
            stats["shelters" if full else "flagsOnly"] += 1
            if full and math.cos(old - angle) < 0:
                stats["reversedShelters"] += 1
            angle = round(angle, 5)
            if slim:
                stats["slimShelters"] += 1
            additions[target].append(
                [ref, kind, a, b, angle, False, full, base] + ([True] if slim else [])
            )
            affected[target // 25].add(target)
            if row and len(row) == 7 and math.hypot(a - row[0], b - row[1]) <= 16:
                # Only overview symbols follow models. The searchable layer
                # always retains the published NaPTAN point and stop ID.
                row.append([a, b, angle if bearing is not None else None])
                stats["anchoredSymbols"] += 1
            moves.append([ref, code, x, z, a, b, direction, angle, full, slim])
    for i, keys in sorted(affected.items()):
        raw = read(f"{i}.bin")
        offset = 4 + int.from_bytes(raw[:4], "little")
        meta = json.loads(raw[4:offset])
        ids = dict(meta.get("sections", []))
        for key in sorted(keys):
            name = f"surface-{key}.dat"
            model = (
                json.loads(read(name))
                if key in ids
                else {"version": 1, "vertices": [], "faces": [], "objects": []}
            )
            model["objects"] = [
                obj for obj in model["objects"] if obj[1] != "bus_stop"
            ] + additions[key]
            write(name, encode(model))
            ids[key] = manifest[name]
        meta["sections"] = sorted(ids.items())
        header = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode()
        write(
            f"{i}.bin",
            gzip.compress(
                struct.pack("<I", len(header)) + header + raw[offset:], mtime=0
            ),
        )
    write(layer["file"], encode(rows))
    report.write_text(json.dumps({"totals": stats, "placements": moves}))
    (root / "manifest.json").write_text(
        json.dumps(dict(sorted(manifest.items())), separators=(",", ":"))
    )
    print(stats, [r for r in moves if r[1] in ("6200206920", "6200242660")], flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
