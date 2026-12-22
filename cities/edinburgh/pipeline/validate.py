"""Check elevation against tagged buildings and canopy detection against council points."""

import gzip
import json
import re
from collections import defaultdict

import numpy as np
from build import out
from fetch import cache
from scipy.spatial import cKDTree


def compare():
    measured = {}
    with (cache / "outline.jsonl").open() as features:
        for line in features:
            kind, oid, props, _ = json.loads(line)
            h = props.get("height", "")
            if kind == "building" and re.fullmatch(r"\d+(\.\d+)?", h):
                measured[oid] = float(h)
    errors = defaultdict(list)
    locations = []
    recorded = []
    for i in range(960):
        with gzip.open(out / f"{i}.bin") as fp:
            rows = json.loads(fp.read(int.from_bytes(fp.read(4), "little")))
        for j, (oid, _, h, kind, source, model, *_) in enumerate(rows["b"]):
            detail = rows.get("f", {}).get(str(j), {})
            if "parts" in detail:
                continue
            if "r" in detail:
                h = detail["r"][1]
            if source == 1 and oid in measured and not model:
                errors[kind].append(abs(measured[oid] - h / 10))
        for x, z, _, _, _, dx, dz, _, ref, *_ in rows["t"]:
            if ref:
                recorded.append((x, z))
                if not dx and not dz:
                    continue
            locations.append((x + dx, z + dz))
    for k in sorted(errors):
        print(
            "Building type",
            k,
            len(errors[k]),
            "median absolute difference in metres",
            round(float(np.median(errors[k])), 2),
        )
    # Only an agreement check. Many individual trees have no council entry.
    d, _ = cKDTree(locations).query(recorded)
    print(
        "Council locations near estimated crowns",
        len(d),
        "within 5 m",
        int(sum(d <= 50)),
    )


if __name__ == "__main__":
    import sys

    compare()
    if "--publish" in sys.argv:
        from report import publish

        publish(out, "--pilot" in sys.argv)
