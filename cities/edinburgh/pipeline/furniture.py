"""Export only public streetscape observations from the pinned map extract."""
import hashlib
import json
import sys
from pathlib import Path

import osmium
from pyproj import Transformer

from fetch import cache

source = cache / "scotland.osm.pbf"
index = json.loads(Path("public/city/v1/sources.json").read_text())
digest = index["files"][source.name]["sha256"]
with source.open("rb") as data:
    if hashlib.file_digest(data, "sha256").hexdigest() != digest:
        raise ValueError("Unexpected OSM revision")
project = Transformer.from_crs(4326, 27700, always_xy=True)
kinds = {
    ("highway", "street_lamp"): "lamp",
    ("amenity", "bench"): "bench",
    ("amenity", "post_box"): "post",
    ("amenity", "waste_basket"): "bin",
    ("barrier", "bollard"): "bollard",
    ("amenity", "bicycle_parking"): "rack",
    ("man_made", "street_cabinet"): "cabinet",
}

points = []
for n in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(
    osmium.filter.KeyFilter("highway", "amenity", "barrier", "man_made")
):
    if not n.location.valid() or not (-3.55 < n.lon < -2.8 and 55.8 < n.lat < 56.1):
        continue
    kind = next((k for (key, tag), k in kinds.items() if n.tags.get(key) == tag), None)
    if not kind or n.tags.get("access") == "private" or n.tags.get("indoor") == "yes":
        continue
    if kind == "post" and n.tags.get("post_box:type") in ("wall", "lamp"):
        continue
    x, y = project.transform(n.lon, n.lat)
    u, v = round((x - 322500) * 10), round((672500 - y) * 10)
    if -125000 <= u < 125000 and -75000 <= v < 75000:
        points.append([u, v, kind, n.id])
json.dump({"osm": digest, "points": sorted(points)}, sys.stdout, separators=(",", ":"))
