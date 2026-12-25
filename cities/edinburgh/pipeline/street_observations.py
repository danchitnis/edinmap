"""Extract the street evidence from the pinned local OSM release (ODbL)."""

import hashlib
import json
import os
from pathlib import Path

import osmium
from pyproj import Transformer

cache = Path(os.getenv("CITY_CACHE", "data/edinburgh/inputs"))
source = cache / "scotland.osm.pbf"
index = json.loads(Path("public/city/v1/sources.json").read_text())
digest = index["files"][source.name]["sha256"]
with source.open("rb") as f:
    if hashlib.file_digest(f, "sha256").hexdigest() != digest:
        raise ValueError("Map extract differs from release")
project = Transformer.from_crs(4326, 27700, always_xy=True)
keys = {
    "highway": {
        "traffic_signals",
        "bus_stop",
        "crossing",
        "give_way",
        "stop",
        "street_lamp",
        "speed_camera",
    },
    "traffic_calming": {"hump", "bump", "table", "cushion", "island"},
    "barrier": {"kerb", "bollard", "cycle_barrier"},
    "amenity": {
        "bench",
        "waste_basket",
        "bicycle_parking",
        "shelter",
        "post_box",
        "charging_station",
        "school",
        "library",
        "hospital",
        "clinic",
        "pharmacy",
        "doctors",
        "dentist",
        "community_centre",
        "recycling",
        "toilets",
        "drinking_water",
        "police",
        "fire_station",
    },
    "power": {"tower", "pole", "substation", "generator"},
    "railway": {"tram_stop", "station"},
    "man_made": {"street_cabinet", "manhole"},
    "manhole": {"drain", "sewer"},
    "waterway": {"drain"},
}
fields = {
    "name",
    "ref",
    "traffic_signals",
    "traffic_signals:direction",
    "direction",
    "crossing",
    "crossing:signals",
    "tactile_paving",
    "kerb",
    "height",
    "width",
    "shelter",
    "bench",
    "naptan:AtcoCode",
    "naptan:Indicator",
    "traffic_sign",
    "maxspeed",
    "material",
    "operator",
    "shelter_type",
}
records = []
for n in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(
    osmium.filter.KeyFilter(*keys, "kerb", "traffic_sign")
):
    if not n.location.valid() or not (-3.55 < n.lon < -2.8 and 55.8 < n.lat < 56.1):
        continue
    tags = dict(n.tags)
    kind = next((tags[k] for k, values in keys.items() if tags.get(k) in values), None)
    if not kind:
        kind = "kerb" if "kerb" in tags else "sign" if "traffic_sign" in tags else None
    if not kind or tags.get("access") == "private" or tags.get("indoor") == "yes":
        continue
    x, y = project.transform(n.lon, n.lat)
    if 310000 <= x < 335000 and 665000 < y <= 680000:
        records.append(
            [
                n.id,
                round(x, 2),
                round(y, 2),
                kind,
                {k: v for k, v in tags.items() if k in fields},
            ]
        )

ways = []
for w in osmium.FileProcessor(source, osmium.osm.WAY).with_filter(
    osmium.filter.KeyFilter("highway", "power", "railway", "traffic_calming")
):
    if w.tags.get("power") in ("line", "minor_line"):
        ways.append([w.id, "line", [n.ref for n in w.nodes], {}])
    elif w.tags.get("highway") in ("steps", "cycleway", "path") or any(
        t.k.startswith("cycleway") for t in w.tags
    ):
        ways.append(
            [
                w.id,
                w.tags.get("highway"),
                [],
                {
                    t.k: t.v
                    for t in w.tags
                    if t.k.startswith("cycleway")
                    or t.k
                    in (
                        "step_count",
                        "incline",
                        "width",
                        "bicycle",
                        "segregated",
                        "foot",
                        "surface",
                    )
                },
            ]
        )
refs = {r[0] for r in records if r[3] in ("tower", "pole")}
local = set()
with (cache / "street-features.jsonl").open() as f:
    for line in f:
        local.add(int(line.split(",", 1)[0][1:]))
ways = [
    w
    for w in ways
    if (any(n in refs for n in w[2]) if w[1] == "line" else w[0] in local)
]
dest = Path("build/staging/observations.json")
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(
    json.dumps({"osm": digest, "nodes": records, "ways": ways}, separators=(",", ":"))
)
print(len(records), len(ways), dest)
