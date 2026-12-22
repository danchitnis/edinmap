"""Index 1 km Scottish Phase 5 LAZ files, then cache intersecting survey squares."""

import argparse
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import requests
from fetch import cache, lidar
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

root = lidar.split("/lidar/")[0] + "/"
prefix = "lidar/phase-5/laz/27700/gridded/"
catalogue = cache / "survey.json"
pilots = json.loads((Path(__file__).with_name("pilots.json")).read_text())


def client():
    session = requests.Session()
    session.mount(
        "https://",
        HTTPAdapter(
            max_retries=Retry(
                total=4, backoff_factor=1, status_forcelist=(429, 500, 502, 503, 504)
            )
        ),
    )
    return session


def listing():
    query = {
        "list-type": "2",
        "prefix": prefix + "NT",
        "start-after": prefix + "NT1000",
    }
    files = {}
    with client() as s:
        while True:
            response = s.get(root, params=query, timeout=60)
            response.raise_for_status()
            doc = ET.fromstring(response.content)
            for obj in doc.findall("{*}Contents"):
                key = obj.findtext("{*}Key")
                if key >= prefix + "NT35":
                    return files
                m = re.fullmatch(
                    r"NT(\d\d)(\d\d)_4PPM_LAS_PHASE5.laz", key.split("/")[-1]
                )
                if m and 65 <= int(m[2]) < 80:
                    files[key.split("/")[-1]] = int(obj.findtext("{*}Size"))
            if doc.findtext("{*}IsTruncated") != "true":
                return files
            query.pop("start-after", None)
            query["continuation-token"] = doc.findtext("{*}NextContinuationToken")


def download(item, fresh):
    name, size = item
    dest = cache / name
    if fresh or not dest.exists() or dest.stat().st_size != size:
        tmp = dest.with_suffix(".partial")
        with client() as session:
            for attempt in range(3):
                try:
                    with session.get(
                        root + prefix + name, stream=True, timeout=90
                    ) as r:
                        r.raise_for_status()
                        with tmp.open("wb") as f:
                            for part in r.iter_content(1024 * 256):
                                f.write(part)
                    if tmp.stat().st_size != size:
                        raise ValueError(f"Short response for {name}")
                    tmp.replace(dest)
                    break
                except (requests.RequestException, ValueError):
                    if attempt == 2:
                        raise
    with dest.open("rb") as f:
        return name, hashlib.file_digest(f, "sha256").hexdigest()


def fetch(mode, fresh=False):
    cache.mkdir(parents=True, exist_ok=True)
    if not catalogue.exists() or fresh:
        files = listing()
        if not files:
            raise ValueError("Empty Phase 5 index")
        tmp = catalogue.with_suffix(".partial")
        tmp.write_text(json.dumps(files, sort_keys=True))
        tmp.replace(catalogue)
    files = json.loads(catalogue.read_text())

    def distance(name):
        x, y = int(name[2:4]) * 1000 + 300500, int(name[4:6]) * 1000 + 600500
        return min(max(abs(x - p["east"]), abs(y - p["north"])) for p in pilots)

    items = sorted(files.items(), key=lambda it: distance(it[0]))
    if mode == "pilot":
        items = [it for it in items if distance(it[0]) < 1900]
    print(len(items), sum(n for _, n in items), "bytes", flush=True)
    record = cache / f"survey-{mode}.json"
    previous = (
        json.loads(record.read_text())["files"] if record.exists() and not fresh else {}
    )
    with ThreadPoolExecutor(6) as workers:
        results = {}
        for name, sha in workers.map(lambda it: download(it, fresh), items):
            if name in previous and previous[name] != sha:
                raise ValueError(
                    f"Unexpected checksum for {name}. Check the cache or refresh inputs."
                )
            results[name] = sha
            if len(results) % 20 == 0:
                print(len(results), name, flush=True)
    (cache / f"survey-{mode}.json").write_text(
        json.dumps(
            {
                "url": root + prefix,
                "retrieved": datetime.now(timezone.utc).isoformat(),
                "files": results,
            },
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--fresh", action="store_true")
    parser.add_argument("--mode", choices=["pilot", "all"], default="all")
    args = parser.parse_args()
    fetch(args.mode, args.fresh)
