"""Collect georeferenced lines under the Edinburgh council OGL. No map tiles."""

import json

from fetch import cache
from survey import client

service = (
    "https://edinburghcouncilmaps.info/arcgis/rest/services/Misc/INSPIRE/MapServer/"
)
layers = {"rails": (8, "OBJECTID_1"), "markings": (10, "OBJECTID")}


def lines(name, fresh=False):
    layer, key = layers[name]
    dest = cache / (name + ".json")
    if dest.exists() and not fresh:
        return
    records = []
    last = -1
    with client() as s:
        while True:
            r = s.get(
                f"{service}{layer}/query",
                params={
                    "f": "json",
                    "outSR": 27700,
                    "where": f"{key}>{last}",
                    "outFields": key + (",Waiting" if layer == 10 else ""),
                    "orderByFields": key,
                    "resultRecordCount": 1000,
                    "returnGeometry": "true",
                },
                timeout=90,
            )
            r.raise_for_status()
            result = r.json()
            if "error" in result:
                raise ValueError(result["error"])
            rows = result["features"]
            if not rows:
                break
            if result["spatialReference"]["wkid"] != 27700:
                raise ValueError("Unexpected council projection")
            for row in rows:
                attrs = row["attributes"]
                if attrs[key] <= last:
                    raise ValueError("Council pagination failed")
                last = attrs[key]
                kind = "rail"
                if layer == 10:
                    value = attrs.get("Waiting") or ""
                    if value.startswith("Double Yellow"):
                        kind = "double"
                    elif value.startswith("Single Yellow"):
                        kind = "single"
                    else:
                        continue
                for path in (row.get("geometry") or {}).get("paths", []):
                    if len(path) > 1:
                        records.append([last, kind, path])
            if not result.get("exceededTransferLimit") and len(rows) < 1000:
                break
    if not records:
        raise ValueError("Empty " + name)
    tmp = dest.with_suffix(".partial")
    tmp.write_text(json.dumps(records))
    tmp.replace(dest)
    print(name, len(records), flush=True)


if __name__ == "__main__":
    import sys

    for name in layers:
        lines(name, "--fresh" in sys.argv)
