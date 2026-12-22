"""Produce release metadata from the staged generation and its cached inputs."""

import hashlib
import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from council import layers, service
import adopted
from fetch import cache, inventory, sources, tiles
from refine import pilot_cells
from survey import pilots


def inputs(pilot):
    mode = "pilot" if pilot else "all"
    survey = json.loads((cache / f"survey-{mode}.json").read_text())
    catalog = json.loads((Path(__file__).parents[1] / "sources.json").read_text())
    entries = {}
    for name, url in [
        *sources(),
        ("trees.json", inventory),
        (adopted.source.name, adopted.service),
        (adopted.bays.name, adopted.parking),
        *(
            (key + ".json", service + str(layer) + "/query")
            for key, (layer, _) in layers.items()
        ),
        *((name, survey["url"] + name) for name in survey["files"]),
    ]:
        p = cache / name
        records = [r for r in catalog if url.startswith(r["prefix"])]
        if (len(records) != 1
                or records[0].get("processing") != "derived-data"
                or records[0].get("allowSourceInPack") is not False):
            raise ValueError(f"Unreviewed data source for {name}")
        license = records[0]["license"]
        sha = survey["files"].get(name)
        if not sha:
            with p.open("rb") as fp:
                sha = hashlib.file_digest(fp, "sha256").hexdigest()
        info = p.stat()
        entries[name] = {
            "url": url,
            "license": license,
            "bytes": info.st_size,
            "cachedUTC": datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(
                timespec="seconds"
            ),
            "sha256": sha,
        }
    listed = json.loads((cache / "survey.json").read_text())
    gaps = [
        f"NT{x:02}{y:02}"
        for x in range(10, 35)
        for y in range(65, 80)
        if f"NT{x:02}{y:02}_4PPM_LAS_PHASE5.laz" not in listed
    ]
    return {
        "bounds27700": [310000, 665000, 335000, 680000],
        "survey": "Phase 5 (2020–21)",
        "credits": "../credits.txt",
        "inputCRS": {
            "lidar": "EPSG:27700",
            "council": "EPSG:27700",
            "osm": "EPSG:4326",
            "canopy": "EPSG:3857",
        },
        "unlistedKilometreSquares": gaps,
        "mode": mode,
        "files": entries,
    }


def audit():
    groups = {p["name"]: set(pilot_cells(p)) for p in pilots}
    groups["All"] = set(range(960))
    by_cell = [[] for _ in range(960)]
    with Path("fits.jsonl").open() as log:
        for line in log:
            row = json.loads(line)
            by_cell[row[0]].append(row)
    for group, ids in groups.items():
        rows = [r for i in ids for r in by_cell[i]]
        counts = Counter(r[3] for r in rows)
        pairs = np.array([r[-2:] for r in rows if len(r) == 12])
        if len(pairs):
            print(
                group,
                "polygons",
                len(rows),
                "grid",
                counts["grid"],
                "points",
                counts["points"],
                "audited",
                len(pairs),
                "median and p90 (m)",
                np.percentile(pairs, [50, 90], axis=0).round(3).tolist(),
                "worse",
                int((pairs[:, 1] > pairs[:, 0]).sum()),
            )


def publish(out, pilot):
    (out / "sources.json").write_text(
        json.dumps(inputs(pilot), indent=2, sort_keys=True) + "\n"
    )
    path = out / "coverage.json"
    coverage = json.loads(path.read_text())
    results = json.loads(Path("refinement.json").read_text())
    totals = [Counter() for _ in tiles]
    for key, counts in results["cells"].items():
        i = int(key)
        totals[i // 320 * 5 + i % 40 // 8].update(counts)
    for name, stats in zip(tiles, totals):
        coverage[name].update({"detail_" + k: v for k, v in sorted(stats.items()) if v})
    path.write_text(json.dumps(coverage, indent=2) + "\n")
    audit()


if __name__ == "__main__":
    audit()
