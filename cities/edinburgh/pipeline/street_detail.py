"""Add estimated roadside fittings and cycle paint to an unpublished street stage."""

import argparse
import gzip
import hashlib
import json
import math
import struct
from collections import defaultdict
from pathlib import Path

import shapely as sh
from shapely.affinity import affine_transform
from shapely.ops import nearest_points
from street_city import terrain
from street_model import cache, cell, corner, cycle_width, point
from timetable import encode


def geometry(rows, kind):
    for record, _, _, _, rings in rows:
        if record != kind:
            continue
        paths = [list(zip(r[::2], r[1::2])) for r in rings if len(r) >= 6]
        if paths:
            p = sh.Polygon(paths[0], paths[1:])
            if not p.is_empty and p.is_valid:
                yield p


def fitted_paint(path, width, track, road_tree):
    """Clip in plan decimetres. Include the stroke, dash and rounding margin."""
    line = affine_transform(path, [10, 0, 0, -10, -3225000, 6725000])
    margin = width * 5 + (1 if track else 2)
    nearby = road_tree.query(line, predicate="dwithin", distance=margin)
    if nearby.size:
        road = sh.union_all(road_tree.geometries[nearby])
        if track:
            line = line.difference(road.buffer(margin, quad_segs=6))
        else:
            line = line.intersection(road.buffer(-margin, quad_segs=6))
    elif not track:
        return
    for piece in sh.get_parts(line):
        if piece.geom_type == "LineString" and piece.length >= max(40, 20 * width):
            yield affine_transform(piece, [0.1, 0, 0, -0.1, 322500, 672500])


def lanes(ways, road_tree):
    """Work in BNG metres for offsets. OSM left/right follows way direction."""
    with (cache / "street-features.jsonl").open() as source:
        for line in source:
            ref = int(line[1 : line.index(",")])
            if ref not in ways:
                continue
            _, attrs, wkb = json.loads(line)
            kind, tags = ways[ref]
            if (
                attrs.get("bridge")
                or attrs.get("tunnel")
                or attrs.get("layer", "0") != "0"
            ):
                continue
            way = sh.from_wkb(wkb)
            if way.geom_type != "LineString" or way.length < 0.5:
                continue

            def width(key, default, tags=tags, attrs=attrs):
                try:
                    n = float(
                        str(tags.get(key, attrs.get(key))).removesuffix("m").strip()
                    )
                    if 0.6 <= n <= 24:
                        return n
                except ValueError:
                    pass
                return default

            if kind == "cycleway" or (
                kind == "path"
                and tags.get("bicycle") == "designated"
                and tags.get("segregated") == "yes"
            ):
                track_width = cycle_width({**attrs, **tags})
                if track_width is not None:
                    for segment in fitted_paint(way, track_width, True, road_tree):
                        yield ref, "track", segment, track_width
                continue
            if not any(k.startswith("cycleway") for k in tags):
                continue
            oneway = attrs.get("oneway") in ("yes", "1", "-1")
            both = tags.get("cycleway:both")
            for side, sign in [("left", 1), ("right", -1)]:
                key = "cycleway:" + side
                generic = (
                    tags.get("cycleway")
                    if not oneway or (sign == 1) != (attrs.get("oneway") == "-1")
                    else None
                )
                provision = tags.get(key, both or generic)
                if provision not in (
                    "lane",
                    "track",
                    "opposite_lane",
                    "opposite_track",
                ):
                    continue
                if (
                    tags.get(key + ":lane", tags.get("cycleway:both:lane"))
                    == "pictogram"
                ):
                    continue
                track = provision.endswith("track")
                w = min(
                    3,
                    width(key + ":width", width("cycleway:width", 2 if track else 1.5)),
                )
                # Measure the distance to the adopted road edge on this side,
                # away from junctions. Fall back to the tagged or assumed road width.
                offsets = []
                for fraction in (0.25, 0.5, 0.75):
                    d = way.length * fraction
                    a = way.interpolate(max(0, d - 0.4))
                    b = way.interpolate(d + 0.4)
                    m = way.interpolate(d)
                    length = a.distance(b)
                    if length < 0.01:
                        continue
                    vx, vy = sign * (a.y - b.y) / length, sign * (b.x - a.x) / length
                    p = sh.Point((m.x - 322500) * 10, (672500 - m.y) * 10)
                    ray = sh.LineString([p, (p.x + vx * 115, p.y - vy * 115)])
                    for idx in road_tree.query(p, predicate="intersects"):
                        edge = ray.intersection(road_tree.geometries[idx].boundary)
                        if not edge.is_empty and 21 < p.distance(edge) < 100:
                            offsets.append(p.distance(edge) / 10)
                # A short way through a junction can link two road centres
                # without following a kerb. Never offset it into the junction.
                if len(offsets) < 2 and way.length < 18:
                    continue
                half = (
                    sorted(offsets)[len(offsets) // 2]
                    if offsets
                    else width("width", 5.5 if oneway else 7.5) / 2
                )
                offset = (
                    half + (w / 2 + 0.2) if track else max(0.85, half - w / 2 - 0.18)
                )
                path = way.offset_curve(sign * offset, join_style="bevel")
                for segment in fitted_paint(path, w, track, road_tree):
                    yield ref, "track" if track else "lane", segment, w


def build(stage):
    root = stage / "public/city/v1"
    report = stage / "detail-report.json"
    if report.exists():
        raise ValueError("Use a fresh street stage")
    manifest = json.loads((root / "manifest.json").read_text())

    def read(name):
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(data)

    def write(name, data):
        (root / name).write_bytes(data)
        manifest[name] = hashlib.sha256(data).hexdigest()

    obs = json.loads(Path("build/staging/observations.json").read_text())
    library = json.loads(read("layers.dat"))

    def layer(name):
        return json.loads(
            read(next(l["file"] for l in library["layers"] if l["name"] == name))
        )

    streets = {}
    groups = {}
    for n in range(60):
        group = json.loads(read(f"streets-{n}.dat"))
        groups[n] = group
        streets.update(group)
    foot = sh.STRtree(
        [p for rows in streets.values() for p in geometry(rows, "pavement")]
    )
    road = sh.STRtree(
        [p for rows in streets.values() for p in geometry(rows, "carriageway")]
    )
    observations = {q[0]: q for q in obs["nodes"] if q[3] == "bus_stop"}
    stop_codes = {q[4].get("naptan:AtcoCode") for q in observations.values()}
    existing = sh.STRtree([sh.Point(*point(q[1], q[2])) for q in observations.values()])
    objects = defaultdict(list)
    stats = defaultdict(int)
    unresolved = []
    positions = []

    def place(ref, x, z, kind, code):
        p = sh.Point(x * 10, z * 10)
        poly = foot.geometries[foot.nearest(p)]
        q = nearest_points(p, poly)[1]
        if p.distance(q) > (160 if kind != "bus_stop" else 85):
            unresolved.append([kind, code, "no nearby pavement"])
            return
        # Bias the illustrative post 35 cm into the pavement where possible.
        inner = poly.buffer(-3.5)
        if not inner.is_empty:
            r = nearest_points(p, inner)[1]
            if r.distance(q) < 12:
                q = r
        tx, tz = q.x / 10, q.y / 10
        if not (-12500 <= tx < 12500 and -7500 <= tz < 7500):
            return
        i = cell(tx + 322500, 672500 - tz)
        rotation = math.atan2(q.x - p.x, p.y - q.y)
        objects[i].append(
            [
                ref,
                kind,
                round(tx, 3),
                round(tz, 3),
                round(rotation, 4),
                False,
                False,
                code,
            ]
        )

    for x, z, _, info, _, ref, _ in layer("Traffic signals"):
        kind = (
            "pedestrian_signal" if "pedestrian_crossing" in info else "traffic_signal"
        )
        place(int(ref), x, z, kind, ref)
    for x, z, _, _, _, code, _ in layer("Bus stops"):
        if (
            code in stop_codes
            or existing.query(sh.Point(x, z), predicate="dwithin", distance=10).size
        ):
            stats["matchedBusPoints"] += 1
            continue
        ref = -int.from_bytes(hashlib.sha256(code.encode()).digest()[:6], "big")
        place(ref, x, z, "bus_stop", code)
    # Tall survey returns at lattice towers can be mistaken for trees. Keep
    # the source record, hiding only unreferenced canopy duplicates. Include
    # neighbouring cells in case a tower sits just across the boundary.
    towers = sh.STRtree([sh.Point(x, z) for x, z, *_ in layer("Electricity pylons")])
    for i in range(960):
        fixtures = objects[i]
        tx, ty = corner(i)
        ox, oz = point(tx, ty)
        base = terrain(tx, ty) if fixtures else None
        raw = read(f"{i}.bin")
        offset = 4 + int.from_bytes(raw[:4], "little")
        meta = json.loads(raw[4:offset])
        changed = False
        for tree in meta["t"]:
            x, z, _, height, _, _, _, _, source, *aspect = tree
            if aspect == [0]:
                continue
            # Use the actual trunk radius plus 10 cm for coordinate rounding.
            # The canopy can overhang the road. Keep survey IDs for review.
            if road.query(
                sh.Point(x, z),
                predicate="dwithin",
                distance=min(5.3, height * 0.021) + 1,
            ).size:
                tree[9:] = [0]
                stats["roadTrunks"] += 1
                changed = True
                continue
            if height < 200 or source:
                continue
            if towers.query(
                sh.Point(x / 10, z / 10), predicate="dwithin", distance=5
            ).size:
                tree[9:] = [0]
                stats["duplicateCanopies"] += 1
                changed = True
        if not fixtures and not changed:
            continue
        ids = dict(meta.get("sections", []))
        parts = {}
        for obj in fixtures:
            assert base is not None
            ref, kind, x, z, _, _, _, code = obj
            try:
                obj[-1] = round(base(322500 + x, 672500 - z), 3)
            except ValueError:
                unresolved.append([kind, code, "no terrain"])
                continue
            key = i * 25 + int((x - ox) // 125) + 5 * int((z - oz) // 125)
            if not i * 25 <= key < i * 25 + 25:
                raise ValueError(key)
            if key not in parts:
                parts[key] = (
                    json.loads(read(f"surface-{key}.dat"))
                    if key in ids
                    else {"version": 1, "vertices": [], "faces": [], "objects": []}
                )
            parts[key]["objects"].append(obj)
            positions.append([code, kind, x, z])
            stats[kind] += 1
        for key, model in parts.items():
            filename = f"surface-{key}.dat"
            write(filename, encode(model))
            ids[key] = manifest[filename]
        if ids:
            meta["sections"] = sorted(ids.items())
        header = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode()
        write(
            f"{i}.bin",
            gzip.compress(
                struct.pack("<I", len(header)) + header + raw[offset:], mtime=0
            ),
        )
    print(dict(stats), len(unresolved), "unresolved", flush=True)
    ways = {ref: (k, t) for ref, k, _, t in obs["ways"] if k != "line"}
    sources = set()
    for ref, kind, way, w in lanes(ways, road):
        a, b, c, d = way.bounds
        coords = [
            v
            for x, y in way.coords
            for v in (round((x - 322500) * 10), round((672500 - y) * 10))
        ]
        for row in range(
            max(0, math.floor((680000 - d - 5) / 625)),
            min(24, 1 + math.floor((680000 - b + 5) / 625)),
        ):
            for col in range(
                max(0, math.floor((a - 310000 - 5) / 625)),
                min(40, 1 + math.floor((c - 310000 + 5) / 625)),
            ):
                group = groups[row // 4 * 10 + col // 4]
                group.setdefault(str(row * 40 + col), []).append(
                    ["cycle_" + kind, "tar", round(10 * w), 0, [coords]]
                )
        stats[kind] += 1
        sources.add(ref)
    for n, group in groups.items():
        write(f"streets-{n}.dat", encode(group))
    stats["cycleWays"] = len(sources)
    report.write_text(
        json.dumps(
            {
                "totals": stats,
                "estimated": positions,
                "unresolved": unresolved,
                "cycleWays": sorted(sources),
            }
        )
    )
    (root / "manifest.json").write_text(
        json.dumps(dict(sorted(manifest.items())), separators=(",", ":"))
    )
    print(dict(stats), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
