"""Add the remaining adopted surfaces and mapped furniture to a fresh pilot stage."""

import argparse
import gzip
import hashlib
import json
import math
import struct
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
import shapely as sh
from street_model import AREAS, COLOURS, add_area, cache, corner, stage, tiles


def terrain(x, y):
    # A cross-tile apron makes the DTM interpolation identical on a shared edge.
    pixels = np.full((1550, 1550), -9999, dtype=np.float32)
    for i, name in enumerate(tiles):
        dx = 2 * (310000 + 5000 * (i % 5) - x) + 150
        dz = 2 * (y - 680000 + 5000 * (i // 5)) + 150
        u, v = max(0, dx), max(0, dz)
        w, h = min(1550, dx + 10000) - u, min(1550, dz + 10000) - v
        if min(w, h) <= 0:
            continue
        with rasterio.open(cache / f"{name}_50CM_DTM_PHASE5.tif") as src:
            pixels[v : v + h, u : u + w] = src.read(
                1, window=rasterio.windows.Window(u - dx, v - dz, w, h)
            )

    def sample(a, b):
        u, v = (a - x) * 2 + 149.5, (y - b) * 2 + 149.5
        p, q = math.floor(u), math.floor(v)
        if not (0 <= p < 1549 and 0 <= q < 1549):
            raise ValueError("Outside DTM apron")
        g, h, j, k = (
            float(pixels[q, p]),
            float(pixels[q, p + 1]),
            float(pixels[q + 1, p]),
            float(pixels[q + 1, p + 1]),
        )
        if min(g, h, j, k) < -100:
            raise ValueError("No terrain")
        return ((1 - u + p) * g + (u - p) * h) * (1 - v + q) + (
            (1 - u + p) * j + (u - p) * k
        ) * (v - q)

    return sample


def partition():
    jobs = [
        {"rows": [], "features": [], "nodes": [], "ways": [], "matched": set()}
        for _ in range(960)
    ]

    def owners(box, margin=0):
        a, b, c, d = box
        for r in range(
            max(0, int((680000 - d - margin) // 625)),
            min(24, 1 + int((680000 - b + margin) // 625)),
        ):
            for col in range(
                max(0, int((a - 310000 - margin) // 625)),
                min(40, 1 + int((c - 310000 + margin) // 625)),
            ):
                yield jobs[r * 40 + col]

    with (cache / "adopted-v1.jsonl").open() as f:
        for line in f:
            record = json.loads(line)
            attr = record["attributes"]
            if attr["type"] not in COLOURS or not record.get("geometry"):
                continue
            poly = sh.Polygon()
            for ring in record["geometry"]["rings"]:
                if len(ring) >= 4:
                    poly = poly.symmetric_difference(sh.make_valid(sh.Polygon(ring)))
            if poly.is_empty:
                continue
            reduced = poly.simplify(0.08)
            for job in owners(reduced.bounds):
                job["rows"].append((attr, reduced))
    obs = json.loads(Path("build/staging/observations.json").read_text())
    # Only promote a footprint on the wider map if the observed lamp
    # also agrees with the council inventory to within a metre.
    from public_fetch import catalogue, root

    lamp = next(i for i in catalogue if i["name"] == "Lighting columns")
    rows = json.loads((root / (lamp["item"] + ".json")).read_text())["features"]
    lamps = sh.STRtree([sh.Point(r["geometry"]["x"], r["geometry"]["y"]) for r in rows])
    for n in obs["nodes"]:
        x, y = n[1:3]
        for job in owners((x, y, x, y), 8):
            job["nodes"].append(n)
            if (
                n[3] == "street_lamp"
                and lamps.query(sh.Point(x, y), predicate="dwithin", distance=1).size
            ):
                job["matched"].add(n[0])
    ways = {w[0]: w for w in obs["ways"] if w[1] != "line"}
    with (cache / "street-features.jsonl").open() as f:
        for line in f:
            key = int(line[1 : line.index(",")])
            if key not in ways:
                continue
            _, tags, wkb = json.loads(line)
            if (
                tags.get("bridge")
                or tags.get("tunnel")
                or tags.get("layer", "0") != "0"
            ):
                continue
            g = sh.from_wkb(wkb)
            if g.geom_type != "LineString" or g.is_empty:
                continue
            for job in owners(g.bounds, 4):
                job["features"].append(line)
                job["ways"].append(ways[key])
    return jobs


def compile_tile(task):
    i, job, root = task
    path = root / f"{i}.bin"
    raw = gzip.decompress(path.read_bytes())
    offset = 4 + int.from_bytes(raw[:4], "little")
    meta = json.loads(raw[4:offset])
    x, y = corner(i)
    meshes = {}
    report = {}
    if job["nodes"] or job["rows"] or job["features"]:
        ctx = {
            "reserved": sh.union_all(
                [sh.box(u - 75, v - 75, u + 75, v + 75) for u, v in AREAS.values()]
            ),
            "height": terrain(x, y),
            "features": job["features"],
            "matched": job["matched"],
        }
        try:
            add_area(i, (x + 312.5, y - 312.5), job["rows"], job, meshes, report, ctx)
        except (ValueError, sh.errors.GEOSException) as error:
            return i, None, {"fallback": str(error)}
    if meshes:
        m = meshes[i]
        if not m["faces"] and not m["objects"]:
            return i, None, {"empty": True}
        old = meta.get("streetModel")
        if old:
            n = len(old["vertices"])
            old["faces"].extend([k, a + n, b + n, c + n] for k, a, b, c in m["faces"])
            old["vertices"].extend(m["vertices"])
            old["objects"].extend(m["objects"])
        else:
            meta["streetModel"] = m
        buf = json.dumps(
            meta, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        ).encode()
        data = gzip.compress(
            struct.pack("<I", len(buf)) + buf + raw[offset:], compresslevel=6, mtime=0
        )
        path.write_bytes(data)
        stats = report[i]
        stats.pop("observations")
        stats["faces"] = len(m["faces"])
        stats["objects"] = len(m["objects"])
        return i, hashlib.sha256(data).hexdigest(), stats
    return i, None, {"empty": True}


def city(target, workers):
    stage(AREAS, target)
    root = target / "public/city/v1"
    files = json.loads((root / "manifest.json").read_text())
    audit = {}
    jobs = partition()
    with ProcessPoolExecutor(workers) as pool:
        for i, sha, report in pool.map(
            compile_tile, ((i, job, root) for i, job in enumerate(jobs))
        ):
            audit[i] = report
            if sha:
                files[f"{i}.bin"] = sha
            if i % 40 == 39:
                print(
                    i + 1,
                    "tiles",
                    sum("fallback" in v for v in audit.values()),
                    "fallbacks",
                    flush=True,
                )
    (target / "city-street-report.json").write_text(json.dumps(audit))
    (root / "manifest.json").write_text(json.dumps(files, separators=(",", ":")))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("target", type=Path)
    p.add_argument("--workers", type=int, default=5)
    args = p.parse_args()
    city(args.target, args.workers)
