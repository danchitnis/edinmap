"""Compile offline street and place search from the same verified OSM extract."""
import hashlib
import json
import sys
from pathlib import Path

import osmium
from pyproj import Transformer

from fetch import cache

source = cache / "scotland.osm.pbf"
manifest = json.loads(Path("public/city/v1/sources.json").read_text())
with source.open("rb") as data:
    if hashlib.file_digest(data, "sha256").hexdigest() != manifest["files"][source.name]["sha256"]:
        raise ValueError("Wrong OSM revision for the navigation index")
project = Transformer.from_crs(4326, 27700, always_xy=True)
places = {"city": 0, "town": 1, "suburb": 2, "village": 2, "quarter": 3, "neighbourhood": 3}
roads = {"motorway": 0, "trunk": 0, "primary": 1, "secondary": 2, "tertiary": 3,
         "residential": 4, "unclassified": 4, "living_street": 4, "pedestrian": 4,
         "service": 5, "footway": 6, "steps": 6, "path": 6, "cycleway": 6}
labels = {}
segments = [[] for _ in range(7)]


def point(node):
    if not node.location.valid() or not (-3.55 < node.lon < -2.8 and 55.8 < node.lat < 56.1):
        return None
    x, y = project.transform(node.lon, node.lat)
    return round((x - 322500) * 10), round((672500 - y) * 10)


def inside(p):
    return p and -125000 <= p[0] < 125000 and -89000 <= p[1] < 75000


def label(name, rank, p, length=0):
    if not name or len(name) > 96 or not inside(p):
        return
    key = (name, rank, p[0] // 9000, p[1] // 9000)
    if key not in labels or labels[key][0] < length:
        labels[key] = (length, [rank, name, p[0] / 10, p[1] / 10])


for item in (
    osmium.FileProcessor(source)
    .with_locations("flex_mem")
    .with_filter(osmium.filter.KeyFilter("highway", "place", "railway", "natural", "tourism"))
):
    tags = item.tags
    name = tags.get("name")
    if item.is_node() and name:
        kind = tags.get("place")
        if kind in places:
            label(name, places[kind], point(item))
        elif tags.get("railway") == "station":
            label(name, 1, point(item))
        elif tags.get("natural") == "peak" or tags.get("tourism") in ("museum", "attraction"):
            label(name, 4, point(item))
    elif item.is_way() and len(item.nodes) >= 2:
        kind = tags.get("highway", "").removesuffix("_link")
        if kind not in roads or tags.get("area") == "yes" or tags.get("tunnel") == "yes":
            continue
        if not any(inside(point(n)) for n in (item.nodes[0], item.nodes[-1])):
            continue
        rank = roads[kind]
        points = [point(n) for n in item.nodes]
        for a, b in zip(points, points[1:]):
            if not a or not b or a == b or not (inside(a) or inside(b)):
                continue
            segments[rank].extend([*a, *b])
            length = (a[0]-b[0])**2 + (a[1]-b[1])**2
            label(name, rank + 5, ((a[0]+b[0])//2, (a[1]+b[1])//2), length)

json.dump({"labels": sorted(row for _, row in labels.values()), "roads": segments},
          sys.stdout, separators=(",", ":"))
