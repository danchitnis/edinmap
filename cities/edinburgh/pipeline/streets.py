"""Retain tagged OSM pavement, carriageway, park and roof details in city cells."""

import collections
import gzip
import json
import re
from pathlib import Path

import osmium
import shapely as sh
from fetch import cache
from pyproj import Transformer

# Full carriageway widths in metres when neither width nor lane count is known.
roads = {
    "motorway": 10,
    "trunk": 8,
    "primary": 7.4,
    "secondary": 7,
    "tertiary": 6.6,
    "unclassified": 5.8,
    "residential": 5.8,
    "living_street": 4.5,
    "service": 3.5,
    "busway": 6,
    "bus_guideway": 6,
    "road": 5.5,
}
paths = {
    "footway": 1.8,
    "path": 1.5,
    "cycleway": 2.6,
    "pedestrian": 4.5,
    "steps": 1.8,
    "track": 3,
    "bridleway": 2.3,
}
keys = [
    "name",
    "highway",
    "area:highway",
    "area",
    "surface",
    "lanes",
    "oneway",
    "junction",
    "width",
    "est_width",
    "sidewalk",
    "sidewalk:both",
    "sidewalk:left",
    "sidewalk:right",
    "sidewalk:width",
    "sidewalk:both:width",
    "sidewalk:left:width",
    "sidewalk:right:width",
    "sidewalk:left:surface",
    "sidewalk:right:surface",
    "sidewalk:surface",
    "bridge",
    "tunnel",
    "footway",
    "crossing",
    "crossing:markings",
    "natural",
    "landuse",
    "leisure",
    "amenity",
    "roof:shape",
    "roof:material",
    "roof:colour",
]
source = cache / "street-features.jsonl"


def extract():
    factory = osmium.geom.WKBFactory()
    project = Transformer.from_crs(4326, 27700, always_xy=True)
    region = sh.box(309975, 664975, 335025, 680025)

    def nearby(node):
        return (
            node.location.valid()
            and -3.46 < node.lon < -2.86
            and 55.82 < node.lat < 56.07
        )

    with source.with_suffix(".partial").open("w") as file:
        for o in (
            osmium.FileProcessor(cache / "scotland.osm.pbf")
            .with_locations("flex_mem")
            .with_areas()
            .with_filter(
                osmium.filter.KeyFilter(
                    "highway",
                    "area:highway",
                    "natural",
                    "landuse",
                    "leisure",
                    "amenity",
                    "roof:material",
                    "roof:shape",
                    "roof:colour",
                )
            )
        ):
            if o.is_area():
                ring = next(iter(o.outer_rings()), None)
                if ring is None or not nearby(ring[0]):
                    continue
                if "building" in o.tags:
                    roof = [
                        o.tags.get(k, "")
                        for k in ("roof:shape", "roof:material", "roof:colour")
                    ]
                    if any(roof):
                        print(json.dumps([o.id, roof, None]), file=file)
                    continue
                if (
                    "highway" in o.tags
                    and o.tags.get("area") != "yes"
                    and "area:highway" not in o.tags
                ):
                    continue
                geom = sh.from_wkb(factory.create_multipolygon(o))
            elif (
                o.is_way()
                and "highway" in o.tags
                and len(o.nodes) > 1
                and nearby(o.nodes[0])
            ):
                if o.tags.get("area") == "yes":
                    continue
                geom = sh.from_wkb(factory.create_linestring(o))
            else:
                continue
            geom = sh.transform(geom, project.transform, interleaved=False)
            if not region.intersects(geom):
                continue
            if not geom.is_valid:
                geom = sh.make_valid(geom)
            tags = {k: o.tags[k] for k in keys if k in o.tags}
            print(json.dumps([o.id, tags, geom.simplify(0.055).wkb_hex]), file=file)
    source.with_suffix(".partial").rename(source)


def metres(value):
    m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", (value or "").strip())
    return float(m[1]) if m and 0.4 <= float(m[1]) <= 30 else 0


def surface(name, default):
    if name in ("asphalt", "paved", "concrete", "concrete:lanes"):
        return "tar"
    if name in ("sett", "cobblestone", "unhewn_cobblestone", "cobblestone:flattened"):
        return "sett"
    if name in ("paving_stones", "concrete:plates", "stone", "bricks"):
        return "slab"
    if name in (
        "unpaved",
        "fine_gravel",
        "gravel",
        "compacted",
        "ground",
        "dirt",
        "sand",
        "earth",
        "woodchips",
    ):
        return "earth"
    if name == "grass":
        return "grass"
    return default


def features(p, g):
    """Emit polygons or full-width lines, with left/right relative to way direction."""
    key = p.get("area:highway", p.get("highway", "")).removesuffix("_link")
    finish = p.get("surface")
    if p.get("tunnel") not in (None, "no", "building_passage"):
        return
    if g.geom_type == "Polygon":
        if p.get("natural") == "water":
            yield ("area", "water", 0, 0, g)
        elif (
            p.get("landuse")
            in ("grass", "forest", "meadow", "recreation_ground", "village_green")
            or p.get("natural") in ("wood", "grassland", "scrub", "heath")
            or p.get("leisure") in ("park", "garden", "pitch", "golf_course")
        ):
            yield ("area", surface(finish, "grass"), 0, 0, g)
        elif key in paths or key in ("sidewalk", "crossing"):
            yield ("plaza", surface(finish, "slab"), 0, 0, g)
        elif key in roads or p.get("amenity") == "parking":
            yield ("plaza", surface(finish, "tar"), 0, 0, g)
        return
    if g.geom_type != "LineString":
        return
    width = metres(p.get("width")) or metres(p.get("est_width"))
    if key in roads:
        lanes = (
            int(p["lanes"])
            if p.get("lanes", "") in ("1", "2", "3", "4", "5", "6")
            else 0
        )
        one = p.get("oneway") in ("yes", "1", "-1") or p.get("junction") == "roundabout"
        width = width or (
            max(3.5, lanes * 3.2)
            if lanes
            else min(4.1, roads[key])
            if one
            else roads[key]
        )
        yield ("road", surface(finish, "tar"), width, lanes, g)
        both = p.get("sidewalk:both", p.get("sidewalk"))
        for side, direction in [("left", 1), ("right", -1)]:
            prefix = "sidewalk:" + side
            if p.get(prefix, both) not in ("both", "yes", side):
                continue
            w = (
                metres(p.get(prefix + ":width"))
                or metres(p.get("sidewalk:both:width"))
                or metres(p.get("sidewalk:width"))
                or 1.8
            )
            material = surface(
                p.get(prefix + ":surface", p.get("sidewalk:surface")), "slab"
            )
            for line in sh.get_parts(
                sh.offset_curve(g, direction * (width + w) / 2, quad_segs=3)
            ):
                if not line.is_empty:
                    yield ("walk", material, w, 0, line)
    elif key in paths:
        kind = "steps" if key == "steps" else "walk"
        if p.get("footway") == "crossing" and (
            p.get("crossing") == "zebra" or p.get("crossing:markings") == "zebra"
        ):
            kind = "zebra"
        default = (
            "earth"
            if key in ("track", "bridleway", "path")
            else "tar"
            if key == "cycleway"
            else "slab"
        )
        yield (kind, surface(finish, default), width or paths[key], 0, g)


def coords(line):
    return [round(v * 10) for x, y in line.coords for v in (x - 322500, 672500 - y)]


def pack():
    # Keep a margin for wide streets centred across a cell boundary.
    cells = [[] for _ in range(960)]
    bounds = [
        sh.box(
            310000 + i % 40 * 625 - 20,
            680000 - (i // 40 + 1) * 625 - 20,
            310000 + (i % 40 + 1) * 625 + 20,
            680000 - i // 40 * 625 + 20,
        )
        for i in range(960)
    ]
    tree = sh.STRtree(bounds)
    roofs = {}
    stats = collections.Counter()
    with source.open() as file:
        for line in file:
            oid, p, wkb = json.loads(line)
            if wkb is None:
                roofs[oid] = p
                continue
            for part in sh.get_parts(sh.from_wkb(wkb)):
                for kind, material, width, lanes, geom in features(p, part):
                    stats[kind] += 1
                    for i in tree.query(geom, predicate="intersects"):
                        clipped = (
                            geom
                            if bounds[i].covers(geom)
                            else geom.intersection(bounds[i])
                        )
                        for piece in sh.get_parts(clipped):
                            if piece.is_empty:
                                continue
                            if piece.geom_type == "Polygon":
                                lines = [
                                    coords(r)
                                    for r in [piece.exterior, *piece.interiors]
                                ]
                            elif piece.geom_type == "LineString" and width:
                                lines = [coords(piece)]
                            else:
                                continue
                            cells[i].append(
                                [kind, material, round(width * 10), lanes, lines]
                            )
    if not stats["road"] or not stats["walk"]:
        raise ValueError("No street data")
    for i, streets in enumerate(cells):
        path = Path(f"public/city/v1/{i}.bin")
        raw = gzip.decompress(path.read_bytes())
        end = 4 + int.from_bytes(raw[:4], "little")
        obj = json.loads(raw[4:end])
        obj["s"] = streets
        for b in obj["b"]:
            del b[7:]
            if b[0] in roofs:
                b.append(roofs[b[0]])
                stats["roofs"] += 1
        header = json.dumps(obj, separators=(",", ":"), allow_nan=False).encode()
        payload = len(header).to_bytes(4, "little") + header + raw[end:]
        path.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
    print(stats)


if __name__ == "__main__":
    extract()
    pack()
