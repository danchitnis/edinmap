"""Extract building polygons (including courtyards), barriers and crossings."""

import json

import osmium
import shapely as sh
from fetch import cache
from pyproj import Transformer

project = Transformer.from_crs(4326, 27700, always_xy=True)
factory = osmium.geom.WKBFactory()
region = sh.box(309900, 664900, 335100, 680100)
tags = [
    "name",
    "building",
    "building:levels",
    "height",
    "building:material",
    "roof:shape",
    "roof:colour",
    "building:colour",
    "amenity",
    "shop",
]
out = (cache / "outline.jsonl").open("w")


def save(o, kind, geom):
    if not sh.intersects(geom, region):
        return
    if not geom.is_valid:
        geom = sh.make_valid(geom)
    geom = geom.simplify(0.18)
    props = {k: o.tags[k] for k in tags if k in o.tags}
    print(json.dumps([kind, o.id, props, geom.wkb_hex]), file=out)


def inside(n):
    return -3.46 < n.lon < -2.86 and 55.82 < n.lat < 56.07


for o in (
    osmium.FileProcessor(cache / "scotland.osm.pbf")
    .with_locations("flex_mem")
    .with_areas()
    .with_filter(
        osmium.filter.KeyFilter(
            "building",
            "barrier",
            "bridge",
            "tunnel",
            "natural",
            "leisure",
            "landuse",
            "highway",
        )
    )
):
    if o.is_area():
        if o.tags.get("building") not in [None, "no", "roof"]:
            kind = "building"
        elif o.tags.get("natural") == "water":
            kind = "water"
        elif (
            o.tags.get("landuse") in ("grass", "forest", "meadow", "recreation_ground")
            or o.tags.get("leisure") in ("park", "garden")
            or o.tags.get("natural") in ("wood", "grassland")
        ):
            kind = "green"
        else:
            continue
        outer = next(iter(o.outer_rings()), None)
        if outer is None or not inside(outer[0]):
            continue
        geom = sh.from_wkb(factory.create_multipolygon(o))
    elif (
        o.is_way()
        and len(o.nodes) > 1
        and o.nodes[0].location.valid()
        and inside(o.nodes[0])
    ):
        if o.tags.get("barrier") in (
            "wall",
            "city_wall",
            "retaining_wall",
            "fence",
            "hedge",
        ):
            kind = "wall"
        elif "highway" not in o.tags or o.tags.get("highway") == "proposed":
            continue
        elif o.tags.get("bridge") not in [None, "no"]:
            kind = "bridge"
        elif (
            o.tags.get("tunnel") == "building_passage" or o.tags.get("covered") == "yes"
        ):
            kind = "passage"
        elif o.tags.get("highway") in (
            "footway",
            "path",
            "pedestrian",
            "steps",
            "cycleway",
        ):
            kind = "path"
        elif o.tags.get("highway") in (
            "primary",
            "trunk",
            "secondary",
            "residential",
            "tertiary",
            "living_street",
            "unclassified",
            "service",
            "motorway",
        ):
            kind = "road"
        else:
            continue
        geom = sh.from_wkb(factory.create_linestring(o))
    else:
        continue
    save(o, kind, sh.transform(geom, project.transform, interleaved=False))
