"""City of Edinburgh Council adopted roads, OGL v3.0. BNG metres throughout."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import shapely as sh
from fetch import cache
from survey import client

service = "https://edinburghcouncilmaps.info/arcgis/rest/services/Transport/Transport/MapServer/23/query"
source = cache / "adopted-v1.jsonl"

bays = cache / "bays-v1.jsonl"
parking = "https://edinburghcouncilmaps.info/arcgis/rest/services/Misc/INSPIRE/MapServer/11/query"


def download(source, service, fields, minimum, fresh=False):
    if source.exists() and not fresh:
        return
    last = 0
    count = 0
    tmp = source.with_suffix(".partial")
    with client() as session, tmp.open("w") as out:
        while True:
            r = session.get(
                service,
                params={
                    "f": "json",
                    "inSR": 27700,
                    "outSR": 27700,
                    "geometry": "310000,665000,335000,680000",
                    "geometryType": "esriGeometryEnvelope",
                    "spatialRel": "esriSpatialRelIntersects",
                    "where": f"OBJECTID>{last}",
                    "orderByFields": "OBJECTID",
                    "outFields": fields,
                    "geometryPrecision": 2,
                    "returnGeometry": "true",
                    "resultRecordCount": 2500,
                },
                timeout=120,
            )
            r.raise_for_status()
            data = r.json()
            if (
                data.get("geometryType") != "esriGeometryPolygon"
                or data["spatialReference"]["wkid"] != 27700
            ):
                raise ValueError(
                    str(data.get("error", "Unexpected adopted roads projection"))
                )
            features = data["features"]
            for item in features:
                a = item["attributes"]
                if a["OBJECTID"] <= last:
                    raise ValueError("Unordered adopted roads response")
                last = a["OBJECTID"]
                count += 1
                print(json.dumps(item, separators=(",", ":")), file=out)
            print(source.name, count, last, flush=True)
            if not data.get("exceededTransferLimit") and len(features) < 2500:
                break
            if not features:
                raise ValueError("Incomplete adopted roads response")
    if count < minimum:
        raise ValueError("Unexpectedly few adopted surfaces")
    tmp.replace(source)


def features(path):
    with path.open() as f:
        for row in f:
            item = json.loads(row)
            if item.get("geometry"):
                yield item["attributes"], item["geometry"]["rings"]


def material(kind, surface):
    if surface == "Grass":
        return "grass"
    if surface in ("Block Paving", "Porous Block Paving", "Setts"):
        return "sett"
    if surface in (
        "Concrete Flags",
        "Stone Flags or Imitation",
        "Concrete",
        "Hard Landscaping",
    ):
        return "slab"
    if surface == "Gravel":
        return "earth"
    if surface in ("Unknown", "Other", "Service Strip", None):
        return {"pavement": "slab", "verge": "grass"}.get(kind, "tar")
    return "tar"


def generate():
    groups = [{} for _ in range(60)]
    # The ground plan must not project the elevated road onto the river or station.
    decks = {
        name: sh.LineString(points).buffer(width, cap_style="flat")
        for name, points, width in [
            ("Dean Bridge", [(324304.8, 673924.2), (324242.8, 674070.2)], 9),
            ("Dean Path", [(324113.33, 673929.37), (324131.7, 673920.72)], 4),
            ("Belford Road", [(323822.62, 673780.19), (323772.32, 673767.92)], 7),
            ("India Place", [(324540.18, 674341.13), (324501.96, 674379.07)], 7),
            ("Waverley Bridge", [(325698, 673763), (325670, 673875)], 12),
            ("North Bridge", [(325867, 673933), (325909, 673769)], 13),
        ]
    }
    count = 0
    for path in (source, bays):
        for a, rings in features(path):
            kind = (
                "bay"
                if path == bays
                else {"Carriageway": "carriageway", "Verge": "verge"}.get(
                    a["type"], "pavement"
                )
            )
            surface = material(kind, a.get("surface"))
            mask = decks.get(a.get("primary_ns"))
            paths = []
            for ring in rings:
                if len(ring) < 4:
                    continue
                g = sh.Polygon(ring)
                if mask is not None and g.intersects(mask):
                    g = sh.make_valid(g).difference(mask)
                for part in sh.get_parts(g):
                    if part.geom_type != "Polygon" or part.area < 0.1:
                        continue
                    for line in sh.get_rings(part.simplify(0.12)):
                        coords = sh.get_coordinates(line)[:-1]
                        if len(coords) >= 3:
                            paths.append(
                                np.rint((coords - [322500, 672500]) * [10, -10])
                                .astype(int)
                                .ravel()
                                .tolist()
                            )
            if not paths:
                continue
            xs = [x for ring in paths for x in ring[::2]]
            zs = [z for ring in paths for z in ring[1::2]]
            for row in range(
                max(0, (min(zs) + 74990) // 6250),
                min(24, (max(zs) + 75010) // 6250 + 1),
            ):
                for col in range(
                    max(0, (min(xs) + 124990) // 6250),
                    min(40, (max(xs) + 125010) // 6250 + 1),
                ):
                    groups[row // 4 * 10 + col // 4].setdefault(
                        row * 40 + col, []
                    ).append([kind, surface, 0, 0, paths])
            count += 1
    for i, group in enumerate(groups):
        target = Path(f"public/city/v1/streets-{i}.dat")
        target.write_bytes(
            gzip.compress(
                json.dumps(group, separators=(",", ":")).encode(),
                compresslevel=6,
                mtime=0,
            )
        )
    print(count, "council surfaces")


if __name__ == "__main__":
    fresh = "--fresh" in sys.argv
    download(source, service, "OBJECTID,primary_ns,type,surface,width", 50000, fresh)
    download(bays, parking, "OBJECTID,Bay_Type", 100, fresh)
    generate()
