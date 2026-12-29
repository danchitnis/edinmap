"""Extract named travel centrelines from Edinburgh's verified OSM input.

Run from the repository root with the same Python environment as navigation.py.
The output is a machine-readable ODbL derivative, like search.json. A cell holds
runs of [class, name index, local x, local z, ...] in decimetres. A segment
belongs only to its midpoint cell, so seams never draw a road twice.
"""

import hashlib
import json
import math
from collections import defaultdict
from itertools import pairwise
from pathlib import Path

import osmium
from fetch import cache
from pyproj import Transformer

source = cache / "scotland.osm.pbf"
manifest = json.loads(Path("public/city/v1/sources.json").read_text())
with source.open("rb") as f:
    if (
        hashlib.file_digest(f, "sha256").hexdigest()
        != manifest["files"][source.name]["sha256"]
    ):
        raise ValueError("Wrong OSM revision for travel map")

project = Transformer.from_crs(4326, 27700, always_xy=True)
classes = {
    "motorway": 4,
    "trunk": 4,
    "primary": 3,
    "secondary": 3,
    "tertiary": 3,
    "residential": 2,
    "unclassified": 2,
    "living_street": 2,
    "service": 1,
    "pedestrian": 1,
    "track": 1,
    "path": 0,
    "cycleway": 0,
    "footway": 0,
    "steps": 0,
    "bridleway": 0,
}
names = {"": 0}
cells = defaultdict(list)
span = 2560


def point(node):
    if not node.location.valid() or not (
        -3.55 < node.lon < -2.8 and 55.8 < node.lat < 56.1
    ):
        return None
    x, y = project.transform(node.lon, node.lat)
    return round((x - 322500) * 10), round((672500 - y) * 10)


def inside(p):
    return p and -125000 <= p[0] < 125000 and -89000 <= p[1] < 75000


for way in (
    osmium.FileProcessor(source)
    .with_locations("flex_mem")
    .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
    .with_filter(osmium.filter.KeyFilter("highway"))
):
    tags = way.tags
    rank = classes.get(tags["highway"].removesuffix("_link"))
    if rank is None or len(way.nodes) < 2 or tags.get("area") == "yes":
        continue
    if tags.get("service") in {"driveway", "parking_aisle"} and not tags.get("name"):
        continue
    if not any(inside(point(n)) for n in (way.nodes[0], way.nodes[-1])):
        continue
    name = tags.get("name") or tags.get("ref") or ""
    if len(name) > 96:
        name = ""
    index = names.setdefault(name, len(names))
    previous = None
    points = [point(n) for n in way.nodes]
    for a, b in pairwise(points):
        if not a or not b or a == b or not (inside(a) or inside(b)):
            previous = None
            continue
        # Bound the midpoint search margin to 50 metres.
        n = math.ceil(math.dist(a, b) / 1000)
        start = a
        for step in range(1, n + 1):
            end = tuple(round(p + (q - p) * step / n) for p, q in zip(a, b))
            cell = x, z = tuple((p + q) // (2 * span) for p, q in zip(start, end))
            if cell != previous:
                run = [rank, index, start[0] - x * span, start[1] - z * span]
                cells[cell].append(run)
            run.extend((end[0] - x * span, end[1] - z * span))
            previous = cell
            start = end


def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False)


output = Path(__file__).parent.parent / "minimap.json"
with output.open("w", encoding="utf8") as f:
    f.write(
        '{"credit":"© OpenStreetMap contributors · ODbL 1.0","names":'
        + encode(list(names))
    )
    f.write(',\n"cells":{\n')
    f.write(
        ",\n".join(
            f'"{x},{z}":' + encode(runs) for (x, z), runs in sorted(cells.items())
        )
    )
    f.write("\n}}\n")
print(f"{len(names) - 1} street names in {len(cells)} cells")
