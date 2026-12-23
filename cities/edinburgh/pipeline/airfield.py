"""Rebuild the airport ground layer from the pinned OSM snapshot."""
import hashlib
import json
from pathlib import Path

import osmium
from pyproj import Transformer

from fetch import cache

source = cache / "scotland.osm.pbf"
index = json.loads(Path("public/city/v1/sources.json").read_text())
digest = index["files"][source.name]["sha256"]
with source.open("rb") as data:
    if hashlib.file_digest(data, "sha256").hexdigest() != digest:
        raise ValueError("Wrong map snapshot")

# Read selected ways first so a nationwide node index isn't needed.
ways = {}
for way in osmium.FileProcessor(source, osmium.osm.WAY).with_filter(
    osmium.filter.TagFilter(*[("aeroway", t) for t in ("apron", "taxiway", "runway")])
):
    ways[way.id] = (way.tags["aeroway"], [n.ref for n in way.nodes])
project = Transformer.from_crs(4326, 27700, always_xy=True)
nodes = {}
refs = {ref for _, line in ways.values() for ref in line}
for n in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(osmium.filter.IdFilter(list(refs))):
    if 55.924 < n.lat < 55.985 and -3.45 < n.lon < -3.32:
        x, y = project.transform(n.lon, n.lat)
        nodes[n.id] = (round((x - 322500) * 10), round((672500 - y) * 10))

airfield = {}
for key, (kind, line) in sorted(ways.items()):
    if all(n in nodes for n in line):
        airfield.setdefault(kind, {})[key] = [u for n in line for u in nodes[n]]
if set(airfield["runway"]) != {4147210, 961392833, 961392834}:
    raise ValueError("Check thresholds and displaced runway ends")
out = Path(__file__).resolve().parents[1] / "survey" / "airfield.json"
out.write_text(json.dumps(airfield, separators=(",", ":")) + "\n")
