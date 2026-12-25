"""Split a verified all-cell stage into independently checked 125 m street sections."""

import argparse
import gzip
import hashlib
import json
import math
import shutil
import struct
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from itertools import pairwise
from pathlib import Path

from street_city import terrain
from street_model import cell, corner, point
from timetable import encode


def power_network():
    obs = json.loads(Path("build/staging/observations.json").read_text())
    objects = {}
    cables = {}
    known = {}

    # Only use observed supports. A wire is accepted only between consecutive
    # supports on one mapped way. The estimated base spacing is never solid.
    @lru_cache(8)
    def sampler(i):
        return terrain(*corner(i))

    def ground(x, y):
        return sampler(cell(x, y))(x, y)

    for ref, x, y, kind, _ in obs["nodes"]:
        if kind not in ("tower", "pole"):
            continue
        try:
            h = round(ground(x, y), 3)
        except ValueError:
            continue
        known[ref] = (x, y, h, kind)
    edges = set()
    rejected = []
    angles = {}
    for way, kind, ids, _ in obs["ways"]:
        if kind != "line":
            continue
        for a, b in pairwise(ids):
            if a not in known or b not in known:
                rejected.append([way, a, b, "missing support"])
                continue
            edge = tuple(sorted((a, b)))
            if edge in edges:
                continue
            edges.add(edge)
            x, y, h, k = known[a]
            u, v, level, k2 = known[b]
            tower = k == "tower"
            length = math.hypot(x - u, y - v)
            if k != k2 or not 4 <= length <= (500 if tower else 120):
                rejected.append([way, a, b, "unconfirmed connection"])
                continue
            # Conservative visual estimates. Reject a hanging span whose
            # lowest wire intersects terrain anywhere along 2 m samples.
            top = 27 if tower else 8
            sag = min(top * 0.28, length * 0.032)
            n = math.ceil(length / 2)
            try:
                ok = all(
                    h + (level - h) * t + top - 4 * sag * t * (1 - t)
                    > ground(x + (u - x) * t, y + (v - y) * t) + 2
                    for t in (j / n for j in range(1, n))
                )
            except ValueError:
                ok = False
            if not ok:
                rejected.append([way, a, b, "terrain or clearance"])
                continue
            angle = math.atan2(u - x, v - y)
            angles[a] = angles[b] = angle
            cables.setdefault(cell(x, y), []).append(
                [*point(x, y), h, *point(u, v), level, top, round(sag, 3)]
            )
    # The two ends must meet the cross-arms even as a line turns.
    orient = {
        tuple(point(x, y)): round(angles.get(ref, 0), 4)
        for ref, (x, y, _, _) in known.items()
    }
    for spans in cables.values():
        for record in spans:
            record.extend([orient[tuple(record[:2])], orient[tuple(record[3:5])]])
    for ref, (x, y, h, k) in known.items():
        objects.setdefault(cell(x, y), []).append(
            [ref, k, *point(x, y), round(angles.get(ref, 0), 4), False, False, h]
        )
    return (
        objects,
        cables,
        {
            "supports": len(known),
            "spans": sum(map(len, cables.values())),
            "unresolved": rejected,
            "estimates": "Support dimensions, orientation and parabolic sag. Lowest attachments at 27 m for towers or 8 m for poles. No inferred feet block walking.",
        },
    )


def split(job):
    i, path, objects, spans = job
    raw = gzip.decompress(path.read_bytes())
    offset = 4 + int.from_bytes(raw[:4], "little")
    meta = json.loads(raw[4:offset])
    model = meta.pop("streetModel", None)
    if not model and not objects and not spans:
        return {}
    x, y = point(*corner(i))
    blocks = {}

    def section(a, b):
        def index(v):
            return min(4, max(0, int(v // 125)))

        num = i * 25 + index(a - x) + 5 * index(b - y)
        if num not in blocks:
            blocks[num] = (
                {"version": 1, "vertices": [], "faces": [], "objects": [], "spans": []},
                {},
            )
        return blocks[num]

    if model:
        vertices = model["vertices"]
        for kind, a, b, c in model["faces"]:
            px, _, pz = vertices[a]
            data, ids = section(px, pz)
            tri = [kind]
            for j in (a, b, c):
                if j not in ids:
                    ids[j] = len(ids)
                    data["vertices"].append(vertices[j])
                tri.append(ids[j])
            data["faces"].append(tri)
        for obj in model["objects"]:
            section(obj[2], obj[3])[0]["objects"].append(obj)
    # Taller structures and connections need a longer viewing distance.
    if objects or spans:
        meta["power"] = {
            "version": 1,
            "vertices": [],
            "faces": [],
            "objects": objects,
            "spans": spans,
        }
    files = {}
    meta["sections"] = []
    for num, (data, _) in sorted(blocks.items()):
        name = f"surface-{num}.dat"
        buf = encode(data)
        files[name] = hashlib.sha256(buf).hexdigest()
        (path.parent / name).write_bytes(buf)
        meta["sections"].append([num, files[name]])
    header = json.dumps(
        meta, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode()
    final = gzip.compress(
        struct.pack("<I", len(header)) + header + raw[offset:], mtime=0
    )
    path.write_bytes(final)
    files[path.name] = hashlib.sha256(final).hexdigest()
    return files


def build(source, out):
    if out.exists() or not (source / "city-street-report.json").exists():
        raise ValueError("Use a compiled city and a fresh destination")
    out.mkdir(parents=True)
    shutil.copytree(source / "public", out / "public")
    for name in ["street-report.json", "city-street-report.json"]:
        shutil.copyfile(source / name, out / name)
    root = out / "public/city/v1"
    manifest = json.loads((root / "manifest.json").read_text())
    if any(k.startswith("surface-") for k in manifest):
        raise ValueError("Already split")
    objs, spans, report = power_network()
    (out / "power-report.json").write_text(json.dumps(report))
    print(report["supports"], "supports", report["spans"], "spans", flush=True)
    with ProcessPoolExecutor(5) as pool:
        for files in pool.map(
            split,
            (
                (i, root / f"{i}.bin", objs.get(i, []), spans.get(i, []))
                for i in range(960)
            ),
        ):
            manifest.update(files)
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    print(len(manifest), "assets")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    build(args.source, args.out)
