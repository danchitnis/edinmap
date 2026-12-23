"""Derive the Edinburgh survey boundary from the pinned OSM snapshot."""
import hashlib
import json
from pathlib import Path

import osmium
from pyproj import Transformer
from shapely.ops import linemerge

from fetch import cache

source = cache / "scotland.osm.pbf"
index = json.loads(Path("public/city/v1/sources.json").read_text())
digest = index["files"][source.name]["sha256"]
with source.open("rb") as data:
    if hashlib.file_digest(data, "sha256").hexdigest() != digest:
        raise ValueError("Wrong map snapshot")

# Keep the city-facing carriageway of the A720. The road is divided
# at Sheriffhall, so join the inner arms across the roundabout.
ways = []
for way in osmium.FileProcessor(source, osmium.osm.WAY).with_filter(
    osmium.filter.TagFilter(("ref", "A720"))
):
    if way.tags.get("highway") in ("trunk", "primary", "motorway"):
        ways.append([n.ref for n in way.nodes])
project = Transformer.from_crs(4326, 27700, always_xy=True)
nodes = {}
refs = {ref for line in ways for ref in line}
for n in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(refs))):
    x, y = project.transform(n.lon, n.lat)
    nodes[n.id] = (round(x - 322500, 1), round(672500 - y, 1))
arms = linemerge([[nodes[i] for i in line] for line in ways]).geoms


def arm(start, end):
    for line in arms:
        if line.coords[0] == start and line.coords[-1] == end:
            return list(line.coords)
    raise ValueError("A720 changed. Review the carriageways and junctions.")


points = arm((-4981.5, -36.2), (9261, 4506.9)) + arm((9327.2, 4477), (11319.2, 1862.9))
# Gogar and Old Craighall extend north into the Forth for this audit.
points.extend([(11319, -6550), (-4981, -6550)])
out = Path(__file__).resolve().parents[1] / "survey" / "bypass.json"
out.write_text(json.dumps(points, separators=(",", ":")) + "\n")
