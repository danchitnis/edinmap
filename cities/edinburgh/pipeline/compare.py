"""Check a staged release against the previous map and an optional repeat build."""

import argparse
import gzip
import hashlib
import json
from pathlib import Path


def read(file):
    raw = gzip.decompress(file.read_bytes())
    end = 4 + int.from_bytes(raw[:4], "little")
    rows = json.loads(raw[4:end])
    return [
        raw[end:],
        rows["b"],
        rows["p"],
        rows["w"],
        rows["d"],
        [t[:9] for t in rows["t"]],
    ]


def compare(previous, current, repeat=None):
    manifest = json.loads((current / "manifest.json").read_text())
    expected = {p.name for p in previous.iterdir() if p.suffix in {".dat",".bin",".mesh"}}
    if not expected or set(manifest) != expected:
        raise ValueError("Incomplete release")
    total = 0
    for name, sha in manifest.items():
        file = current / name
        if hashlib.sha256(file.read_bytes()).hexdigest() != sha:
            raise ValueError(f"Unexpected staged asset {name}")
        if repeat and (repeat / name).read_bytes() != file.read_bytes():
            raise ValueError(f"Non-reproducible asset {name}")
        if name.endswith(".bin"):
            if read(previous / name) != read(file):
                raise ValueError(
                    f"Changed walking grid, footprint or obstacle in {name}"
                )
        elif (previous / name).read_bytes() != file.read_bytes():
            raise ValueError(f"Changed custom landmark {name}")
        total += file.stat().st_size
    print(
        len(manifest),
        "verified files,",
        total,
        "bytes. Ground and obstacles unchanged.",
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("previous", type=Path)
    parser.add_argument("current", type=Path)
    parser.add_argument("--repeat", type=Path)
    args = parser.parse_args()
    compare(args.previous, args.current, args.repeat)
