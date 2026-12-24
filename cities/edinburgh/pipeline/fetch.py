"""Fetch the public inputs. Keep large originals outside the web build."""

import argparse
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from pyproj import Transformer

cache = Path(os.environ.get("CITY_CACHE") or "data/edinburgh/inputs")
tiles = [
    f"NT{x}{y}{side}"
    for y, half in [(7, "N"), (7, "S"), (6, "N")]
    for x, side in [
        (1, half + "W"),
        (1, half + "E"),
        (2, half + "W"),
        (2, half + "E"),
        (3, half + "W"),
    ]
]
osm = os.environ.get(
    "CITY_OSM_URL",
    "https://download.geofabrik.de/europe/united-kingdom/scotland/scotland-261219.osm.pbf",
)
canopy = "https://dataforgood-fb-data.s3.amazonaws.com/forests/v2/global/dinov3_global_chm_v2_ml3/chm/"
lidar = "https://srsp-open-data.s3.eu-west-2.amazonaws.com/lidar/phase-5/"
inventory = "https://services-eu1.arcgis.com/FgpikkYuSUOuITxp/arcgis/rest/services/Trees/FeatureServer/41/query"


def sources():
    yield "scotland.osm.pbf", osm
    transform = Transformer.from_crs(27700, 3857, always_xy=True)
    size = 20037508.342789244
    xs, ys = zip(
        *(transform.transform(x, y) for x in (310000, 335000) for y in (665000, 680000))
    )
    for x in range(
        int((1 + min(xs) / size) * 512), int((1 + max(xs) / size) * 512) + 1
    ):
        for y in range(
            int((1 - max(ys) / size) * 512), int((1 - min(ys) / size) * 512) + 1
        ):
            key = "".join(
                str(((x >> i) & 1) + 2 * ((y >> i) & 1)) for i in reversed(range(10))
            )
            yield key + ".tif", canopy + key + ".tif"
    for t in sorted(tiles, key=lambda t: t != "NT27NW"):
        for layer in ["dtm", "dsm"]:
            name = f"{t}_50CM_{layer.upper()}_PHASE5.tif"
            yield name, f"{lidar}{layer}/27700/gridded/{name}"


def download(pair, fresh=False):
    name, url = pair
    path = cache / name
    if not fresh and path.is_file() and path.stat().st_size:
        return
    tmp = path.with_suffix(".partial")
    subprocess.run(
        [
            "curl",
            "-fsSL",
            "--retry",
            "3",
            "--connect-timeout",
            "30",
            "--speed-limit",
            "1024",
            "--speed-time",
            "90",
            "-o",
            tmp,
            url,
        ],
        check=True,
    )
    if not tmp.stat().st_size:
        raise ValueError(f"Empty download for {name}")
    tmp.replace(path)
    print(name, path.stat().st_size, flush=True)


def records(fresh=False):
    file = cache / "trees.json"
    if not fresh and file.is_file() and file.stat().st_size:
        return
    trees = []
    while True:
        response = requests.get(
            inventory,
            params={
                "where": "1=1",
                "outFields": "OBJECTID,LatinName,Height,Spread",
                "orderByFields": "OBJECTID",
                "resultOffset": len(trees),
                "resultRecordCount": 2000,
                "f": "json",
            },
            timeout=60,
        )
        response.raise_for_status()
        batch = response.json()
        if not batch.get("features"):
            raise ValueError(f"Missing council records at offset {len(trees)}")
        trees.extend(batch["features"])
        if not batch.get("exceededTransferLimit"):
            break
    tmp = file.with_suffix(".partial")
    tmp.write_text(json.dumps(trees))
    tmp.replace(file)
    print("Council records", len(trees), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--fresh", action="store_true", help="Refetch cached public inputs"
    )
    args = parser.parse_args()
    cache.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(5) as pool:
        council = pool.submit(records, args.fresh)
        downloads = [pool.submit(download, pair, args.fresh) for pair in sources()]
        for job in downloads:
            job.result()
        council.result()
