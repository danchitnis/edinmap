"""Rebuild survey/access.json for the current Edinburgh base tiles.

Read whole OSM ways before tile splitting. Clip their corridors to the exact
quantised footprint used by both renderers. All outputs are in decimetres.
"""

import argparse
import csv
import gzip
import json
from collections import Counter
from itertools import groupby, pairwise
from pathlib import Path

import numpy as np
import osmium
import shapely as sh

ROOT = Path("data/edinburgh/inputs")
OUT = Path(__file__).resolve().parents[1] / "survey/access.json"
# Already fitted to the individual stone arches by render/closes.rs.
CLOSES = {
    (33544, -11428),
    (33631, -11446),
    (33358, -11132),
    (33434, -11150),
    (33506, -11167),
    (33608, -11191),
}


def tiles():
    for path in sorted(Path("public/city/v1").glob("*.bin")):
        if path.stem.isdigit():
            with gzip.open(path) as f:
                yield (
                    int(path.stem),
                    json.loads(f.read(int.from_bytes(f.read(4), "little"))),
                )


def sources():
    ways = {}
    for kind, oid, _, wkb in map(json.loads, (ROOT / "outline.jsonl").open()):
        if kind not in ("wall", "passage", "path", "road"):
            continue
        g = sh.from_wkb(wkb)
        if g.geom_type == "LineString":
            ways[oid] = (kind, g)
    features = osmium.FileProcessor(ROOT / "scotland.osm.pbf", osmium.osm.WAY)
    for o in features.with_filter(osmium.filter.IdFilter(list(ways))):
        kind, g = ways[o.id]
        yield kind, o.id, dict(o.tags), g


def metres(value, fallback):
    try:
        result = float(value.lower().strip().removesuffix("m"))
        if 0.4 <= result <= 12:
            return result
    except (ValueError, AttributeError):
        pass
    return fallback


def through(line, polygon):
    # Require open ground on both ends, a real interior crossing (not
    # coincident pavement edges), and a short, direct run under the building.
    inside = line.intersection(polygon)
    if inside.geom_type != "LineString" or not 25 < inside.length < 280:
        return False
    a, b = sh.Point(inside.coords[0]), sh.Point(inside.coords[-1])
    if (
        a.distance(b) < inside.length * 0.94
        or polygon.boundary.distance(inside.centroid) < 10
    ):
        return False
    start, end = sorted([line.project(a), line.project(b)])
    if start < 15 or end > line.length - 15:
        return False
    return all(
        polygon.distance(line.interpolate(k)) > 9 for k in (start - 14, end + 14)
    )


def housing():
    # Do the spatial join before tiling. Garden divisions frequently cross a
    # cell border or belong to one long way enclosing several rear gardens.
    homes = []
    for kind, _, props, wkb in map(json.loads, (ROOT / "outline.jsonl").open()):
        if kind != "building":
            continue
        style = props.get("building")
        if style in (
            "house",
            "apartments",
            "residential",
            "semidetached_house",
            "bungalow",
            "terrace",
            "detached",
            "flats",
        ):
            homes.append(sh.from_wkb(wkb))
        elif style == "yes" and not (props.get("amenity") or props.get("shop")):
            polygon = sh.from_wkb(wkb)
            if 38 <= polygon.area <= 240:
                homes.append(polygon)
    return sh.STRtree(homes)


def boundary(tags):
    """Material before construction type, then protected wall classes."""
    tag = tags.get("barrier")
    if tag == "hedge":
        return -1
    for key in (
        "material",
        "wall:material",
        "fence:material",
        "wall",
        "fence_type",
        "fence:type",
    ):
        value = tags.get(key, "").lower()
        if not value:
            continue
        if value in {"wood", "wooden", "timber", "wood_panel", "slatted"}:
            return 400
        if value == "brick":
            return 800
        if value == "concrete":
            return 1000
        if value in {
            "stone",
            "stone_wall",
            "sandstone",
            "dry_stone",
            "masonry",
            "blockwork",
            "marble",
        }:
            return 1200
        if value in {
            "metal",
            "steel",
            "iron",
            "bars",
            "metal_bars",
            "wire",
            "railing",
            "chain_link",
            "corrugated_metal",
            "wire_mesh",
            "mesh",
        }:
            return 0
    if tag == "fence":
        return (
            0
            if any(tags.get(k) for k in ("material", "fence_type", "fence:type"))
            else 1600
        )
    if tag == "wall" and not any(
        tags.get(k)
        for k in (
            "material",
            "wall",
            "historic",
            "heritage",
            "retaining_wall",
            "wall:material",
            "name",
        )
    ):
        return None
    return 600


def vegetation(edges):
    """Check canopy width, persistence and ground drop at each boundary.

    Sample five cross sections across the centre and both shoulders. A narrow
    return can be a wall. A high return can be a tree crown or nearby roof.
    Require a broad, uneven low strip and reject isolated vegetation.
    """
    from estates import heights

    if not edges:
        return {}
    p = np.array(edges, dtype=float).reshape((-1, 2, 2)) * 0.1
    d = p[:, 1] - p[:, 0]
    normal = d[:, ::-1] * [-1, 1] / np.maximum(0.01, np.linalg.norm(d, axis=1)[:, None])
    centre = (
        p[:, 0, None, :] + d[:, None, :] * np.linspace(0.12, 0.88, 5)[None, :, None]
    )
    cross = (
        centre[:, :, None, :]
        + normal[:, None, None, :]
        * np.array([-1.4, -0.5, 0, 0.5, 1.4])[None, None, :, None]
    )
    x, z = cross.reshape((-1, 2)).T

    def sample(layer):
        return heights(x + 322500, 672500 - z, layer).reshape((-1, 5, 5))

    ground = sample("DTM")
    canopy = sample("DSM") - ground
    height = canopy[:, :, 1:4]
    low = (height > 0.58) & (height < 2.65)
    dense = np.sum(low.sum(axis=2) >= 2, axis=1) >= 4
    clear = (canopy[:, :, 0] < 0.48) | (canopy[:, :, 4] < 0.48)
    rough = np.std(np.clip(np.nan_to_num(height), 0, 3), axis=(1, 2))
    drop = np.median(np.abs(ground[:, :, 0] - ground[:, :, 4]), axis=1)
    likely = (
        dense
        & (clear.sum(axis=1) >= 3)
        & (rough > 0.13)
        & (height.max(axis=(1, 2)) < 3.1)
    )
    # Preserve load-bearing stone if a hedge sits above a change of level.
    result = {}
    for j in np.flatnonzero(likely):
        h = int(np.clip(np.round(10 * np.median(height[j][low[j]])), 8, 23))
        result[edges[j]] = (h, drop[j] > 0.56)
    return result


def build(output, report):
    audit = [("cell", "building", "way", "status", "east_m", "north_m")]
    homes = housing()
    barriers = {}
    routes = []
    stats = Counter()
    for kind, oid, tags, g in sources():
        if kind == "wall":
            tag = tags.get("barrier")
            # Each 200 dm band selects a construction. Preserve the original
            # signs for hedges and ordinary railings in published base tiles.
            kind = boundary(tags)
            height = round(
                10
                * metres(
                    tags.get("height"),
                    1.3 if tag == "hedge" else 1.05 if kind in (0, 400) else 1.2,
                )
            )
            stats["ways " + str(tag)] += 1
            line = g.segmentize(5)
            points = np.rint(
                (sh.get_coordinates(line) - [322500, 672500]) * [10, -10]
            ).astype(int)
            for a, b in pairwise(points):
                code = kind
                if code in (None, 1600):
                    centre = (a + b) * [0.05, -0.05] + [322500, 672500]
                    code = (
                        200
                        if height <= 16
                        and len(homes.query(sh.Point(centre), "dwithin", distance=23))
                        else (0 if kind == 1600 else 600)
                    )
                value = (
                    -height
                    if code == -1
                    else code + (10 if code == 200 and "height" not in tags else height)
                )
                key = (*a, *b)
                # Prefer attributed material to an overlapping assumed boundary.
                if key not in barriers or code not in (200, 600):
                    barriers[key] = value
            continue
        if (
            tags.get("area") == "yes"
            or tags.get("indoor") == "yes"
            or tags.get("bridge")
        ):
            continue
        if kind != "passage" and (
            tags.get("tunnel")
            or tags.get("layer", "0") != "0"
            or tags.get("level", "0") != "0"
            or g.is_ring
            or tags.get("highway")
            not in (
                "service",
                "residential",
                "living_street",
                "footway",
                "path",
                "cycleway",
                "pedestrian",
            )
        ):
            continue
        line = sh.LineString((sh.get_coordinates(g) - [322500, 672500]) * [10, -10])
        road = tags.get("highway") in (
            "service",
            "residential",
            "living_street",
            "unclassified",
            "tertiary",
        )
        radius = max(4, min(45, metres(tags.get("width"), 3.8 if road else 2.4) * 5))
        clear = metres(
            tags.get("maxheight:physical", tags.get("maxheight")), 3.6 if road else 3.05
        )
        routes.append((line, kind, oid, radius, round(clear * 10), road))
    candidates = [key for key, value in barriers.items() if value // 200 in (1, 3)]

    def square(edge):
        return (edge[0] // 10000, edge[1] // 10000)

    for _, group in groupby(sorted(candidates, key=square), key=square):
        for key, (h, drop) in vegetation(list(group)).items():
            if barriers[key] // 200 == 3 or drop:
                barriers[key] = 1400 + h
            else:
                barriers[key] = -200 - h
    tree = sh.STRtree([r[0] for r in routes])
    # A lower way may be split at the entrance of a building on the
    # approach. Verify the complete crossing before accepting a portal.
    lower = {r[11] for r in json.loads(OUT.with_name("underpasses.json").read_text())}
    # Endpoints carry the terrain elevations from the base survey, including
    # paths whose owning cell differs from the building's.
    samples = [e for _, t in tiles() for e in t["p"]]
    axes = sh.STRtree([sh.LineString([e[:2], e[2:4]]) for e in samples])
    out = {}
    for cell, tile in tiles():
        runs = []
        for index, edge in enumerate(tile["w"]):
            stats["all segments"] += 1
            h = barriers.get(tuple(edge[:4])) or barriers.get(
                tuple(edge[2:4] + edge[:2])
            )
            stats["band " + str(h // 200 if h else "missing")] += 1
            if h:
                stats["classified segments"] += 1
                if runs and runs[-1][1] == index and runs[-1][2] == h:
                    runs[-1][1] += 1
                else:
                    runs.append([index, index + 1, h])
        plans = []
        for index, b in enumerate(tile["b"]):
            if b[5] or len(b[6][0]) < 6:
                continue
            rings = [np.array(r).reshape((-1, 2)) for r in b[6]]
            poly = sh.Polygon(rings[0], rings[1:])
            if not poly.is_valid:
                continue
            if cell in (384, 385, 424, 425) and any(
                tuple(p) in CLOSES for p in rings[0]
            ):
                stats["custom Royal Mile shells"] += 1
                continue

            def record(status, way="", poly=poly, cell=cell, b=b):
                if report:
                    x, z = poly.centroid.coords[0]
                    audit.append(
                        (
                            cell,
                            b[0],
                            way,
                            status,
                            round(322500 + x / 10, 1),
                            round(672500 - z / 10, 1),
                        )
                    )

            paths = []
            for n in sorted(tree.query(poly, "intersects")):
                line, kind, oid, radius, clear, road = routes[n]
                if kind != "passage":
                    if oid in lower and not through(line, poly):
                        for other in sorted(tree.query(line, "touches")):
                            neighbour, _, _, _, _, vehicle = routes[other]
                            if vehicle != road:
                                continue
                            joined = sh.line_merge(
                                sh.MultiLineString([line, neighbour])
                            )
                            if joined.geom_type == "LineString" and through(
                                joined, poly
                            ):
                                line = joined
                                break
                    if not through(line, poly):
                        record("unconfirmed", oid)
                        stats["unconfirmed intersections"] += 1
                        continue
                    record("inferred", oid)
                elif line.intersection(poly).length < 2:
                    record("boundary contact", oid)
                    continue
                else:
                    record("tagged", oid)
                # OSM nodes often terminate on the wall. Square caps carry
                # the path through the last few centimetres of rounding.
                paths.append(
                    (
                        line.buffer(radius, cap_style="square", join_style="mitre"),
                        clear,
                        road,
                    )
                )
                stats[kind] += 1
            if not paths:
                continue
            parts = []
            for piece in sh.get_parts(
                poly.intersection(sh.union_all([p[0] for p in paths]))
            ):
                if piece.geom_type != "Polygon" or piece.area < 12:
                    continue
                touching = [p for p in paths if p[0].intersects(piece)]
                portals = []
                coords = list(
                    sh.remove_repeated_points(piece.exterior, tolerance=0.001).coords
                )
                for i, (a, bp) in enumerate(pairwise(coords)):
                    if (
                        poly.boundary.distance(sh.Point(np.mean([a, bp], axis=0)))
                        < 0.001
                    ):
                        portals.append(i)
                if not portals:
                    record("enclosed")
                    stats["enclosed"] += 1
                    continue
                # Pair each exposed segment with its original facade edge.
                # A shared ring also supplies the cutout for ground collision.
                ring = [round(x, 3) for pt in coords[:-1] for x in pt]
                heights = [
                    y for n in axes.query(piece, "intersects") for y in samples[n][4:6]
                ]
                clear = min(p[1] for p in touching)
                top = min(b[1] + b[2] - 2, max(heights, default=b[1]) + clear)
                if top < b[1] + 14 and b[2] < 16:
                    record("low shell")
                    continue
                parts.append(
                    [
                        ring,
                        portals,
                        top,
                        int(not any(p[2] for p in touching) and clear >= 26),
                    ]
                )
                stats["cutouts"] += 1
            if parts:
                plans.append([index, b[0], parts])
        if plans or runs:
            out[cell] = [len(tile["w"]), runs, plans]
    if report:
        with report.open("w", newline="") as f:
            csv.writer(f).writerows(audit)
    output.write_text(
        "{\n"
        + ",\n".join(
            f'  "{k}": ' + json.dumps(v, separators=(",", ":"))
            for k, v in sorted(out.items())
        )
        + "\n}\n"
    )
    print(stats)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--report", type=Path, help="write a CSV of route intersections"
    )
    parser.add_argument("--output", type=Path, default=OUT)
    args = parser.parse_args()
    build(args.output, args.report)
