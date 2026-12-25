"""Prepare public release inputs, never called by the viewers or offline build."""

import argparse
import csv
import datetime
import hashlib
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import urlsplit

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

providers = {"services-eu1.arcgis.com", "edinburghcouncilmaps.info"}
catalogue = json.loads(Path(__file__).with_name("public_layers.json").read_text())
root = Path(os.getenv("CITY_PUBLIC_INPUTS", "build/staging/public-inputs"))


def save(file, data):
    temp = file.with_suffix(".tmp")
    temp.write_bytes(data)
    temp.replace(file)


def get_layer(item):
    name = item["item"]
    url = item["url"]
    if (
        not name.isalnum()
        or urlsplit(url).hostname not in providers
        or not url.startswith("https://")
    ):
        raise ValueError("Unexpected data source")
    path = root / (name + ".json")
    if path.exists():
        return
    session = requests.Session()
    session.mount(
        "https://",
        HTTPAdapter(
            max_retries=Retry(
                total=2, backoff_factor=2, status_forcelist=[429, 502, 503, 504]
            )
        ),
    )

    def get(**params):
        response = session.get(
            url + "/query", params={"f": "json", **params}, timeout=45
        )
        response.raise_for_status()
        result = response.json()
        if "error" in result:
            raise ValueError(result["error"].get("message"))
        return result

    ids = get(
        where="1=1",
        inSR=27700,
        geometry="310000,665000,335000,680000",
        geometryType="esriGeometryEnvelope",
        spatialRel="esriSpatialRelIntersects",
        returnIdsOnly="true",
    )
    field = ids["objectIdFieldName"]
    ordered = sorted(ids.get("objectIds") or [])
    records = []
    # Keep all attributes in the local input cache. Only selected public
    # fields are exported, never an unrestricted copy of the service.
    for i in range(0, len(ordered), 180):
        part = ordered[i : i + 180]
        batch = get(
            objectIds=",".join(map(str, part)),
            outFields="*",
            returnGeometry="true",
            outSR=27700,
            geometryPrecision=2,
        )
        if (
            batch["spatialReference"]["wkid"] != 27700
            or sorted(r["attributes"][field] for r in batch["features"]) != part
        ):
            raise ValueError("Partial or mismatched response")
        records.extend(batch["features"])
    payload = {
        "features": records,
        "field": field,
        "retrieved": datetime.datetime.now(tz=datetime.UTC).date().isoformat(),
        "url": url,
    }
    save(path, json.dumps(payload, separators=(",", ":")).encode())
    print(item["name"], len(records), flush=True)


def stop_data():
    for area in (620, 627, 628, 629, 650):
        path = root / f"stops-{area}.csv"
        if not path.exists():
            r = requests.get(
                "https://naptan.api.dft.gov.uk/v1/access-nodes",
                params={"atcoAreaCodes": area, "dataFormat": "csv"},
                timeout=50,
            )
            r.raise_for_status()
            if "ATCOCode" not in next(csv.reader(r.text.splitlines())):
                raise ValueError("Invalid stop list")
            save(path, r.content)


def fetch(item):
    try:
        get_layer(item)
    except (ValueError, requests.RequestException, KeyError) as e:
        print("Unavailable", item["name"], str(e)[:160], flush=True)
        return item["item"]
    return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--phase", type=int, nargs="+", choices=range(3, 9), default=list(range(3, 9))
    )
    args = parser.parse_args()
    root.mkdir(exist_ok=True, parents=True)
    if 3 in args.phase:
        stop_data()
    selected = [
        item
        for item in catalogue
        if item["phase"] in args.phase
        and not item["description"].startswith("Already used")
    ]
    with ThreadPoolExecutor(max_workers=3) as pool:
        missing = list(filter(None, pool.map(fetch, selected)))
    inventory = {
        p.name: hashlib.sha256(p.read_bytes()).hexdigest()
        for p in sorted(root.glob("*"))
        if p.name != "inventory.json"
    }
    save(
        root / "inventory.json",
        json.dumps({"inputs": inventory, "unavailable": missing}, indent=2).encode(),
    )
    if missing:
        raise SystemExit(f"{len(missing)} layers unavailable. See inventory.")
