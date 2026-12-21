"""Build compact, independently loadable city cells. See docs/city.md."""

import collections
import gzip
import itertools
import json
import re
import sys
from pathlib import Path

import numpy as np
import rasterio
import shapely as sh
from fetch import cache, tiles
from light import sunlight
from rasterio.features import rasterize
from rasterio.warp import reproject
from scipy import ndimage
from scipy.spatial import cKDTree

out = Path("public/city/v1")
out.mkdir(parents=True, exist_ok=True)
# IDs are osmium area IDs (twice the way ID, or twice the relation ID plus one).
landmarks = {
    78089638: "scott",
    28426099: "balmoral",
    84814120: "giles",
    33538885: "holyrood",
    44825688: "national",
    931877056: "nelson",
    641949356: "stewart",
    1876169116: "parliament",
    10365490: "academy",
    10365492: "gallery",
    10417732: "waverley",
    450941668: "mary",
    461134314: "usher",
    67421: "college",
    150337: "stadium",
    44823498: "observatory",
    85995978: "hub",
    31496869: "mcewan",
    581223964: "castle",
    82599974: "gate",
}


def num(s):
    match = re.match(r"\d+(?:\.\d+)?", s or "")
    return float(match[0]) if match else 0


def style(p, h, area, x, z):
    k = p["building"]
    if k == "retail":
        return 8
    if k in ("warehouse", "industrial", "supermarket", "hangar", "manufacture"):
        return 5
    if k in ("church", "chapel", "cathedral", "mosque", "temple"):
        return 6
    if k in ("garage", "garages", "shed", "hut", "greenhouse") or h < 3.7:
        return 0
    if k in ("commercial", "office", "hotel") or h > 24 or area > 1400:
        return 4
    if k in ("detached", "house", "semidetached_house", "bungalow") or h < 9:
        return 1
    if 1750 < x < 3690 and -2330 < z < -1360:
        return 3
    if 2610 < x < 4210 and -1320 < z < -800:
        return 7
    return 2


def packed(points):
    return [round(v * 10) for a, b in points for v in (a - 322500, 672500 - b)]


def load():
    features = []
    unique = {}
    with (cache / "outline.jsonl").open() as outlines:
        for line in outlines:
            kind, oid, p, w = json.loads(line)
            geom = sh.from_wkb(w)
            for g in sh.get_parts(geom):
                if g.is_empty or g.geom_type not in ["Polygon", "LineString"]:
                    continue
                if kind == "building":
                    key = g.normalize().wkb
                    if key in unique:
                        idx = unique[key]
                        old = features[idx]
                        if (oid in landmarks, len(p)) > (
                            old[1] in landmarks,
                            len(old[2]),
                        ):
                            features[idx] = (kind, oid, p, g)
                        continue
                    unique[key] = len(features)
                features.append((kind, oid, p, g))
    return features, sh.STRtree([f[-1] for f in features])


def trees():
    for t in json.loads((cache / "trees.json").read_text()):
        pos = t.get("geometry")
        if not pos:
            continue
        a = t["attributes"]
        yield pos["x"], pos["y"], a


def bucket(x, y):
    return int((x - 310000) // 625) + 40 * int((680000 - y) // 625)


def size(a):
    sizes = re.findall(r"\d+", a or "")
    return np.mean([float(v) for v in sizes]) if sizes else 0


def build(index):
    name = tiles[index]
    left = 310000 + 5000 * (index % 5)
    top = 680000 - 5000 * (index // 5)
    # One metre samples for classification, half metre source retained for navigation.
    grid = rasterio.transform.from_origin(left, top, 1, 1)
    shape = (5000, 5000)

    def read(layer):
        with rasterio.open(cache / f"{name}_50CM_{layer}_PHASE5.tif") as src:
            assert src.bounds.left == left and src.bounds.top == top
            return src.read(
                1, out_shape=shape, resampling=rasterio.enums.Resampling.bilinear
            )

    ground = read("DTM")
    roof = read("DSM")
    relief = np.where(
        (ground > -100) & (roof > -100), np.clip(roof - ground, 0, 120), 0
    )
    canopy = np.zeros(shape, dtype="uint8")
    for file in sorted(cache.glob("0*.tif")):
        with rasterio.open(file) as src:
            reproject(
                rasterio.band(src, 1),
                canopy,
                dst_transform=grid,
                dst_crs="EPSG:27700",
                init_dest_nodata=False,
                resampling=rasterio.enums.Resampling.bilinear,
            )

    def cell(a, b):
        return max(0, min(4999, int(top - b))), max(0, min(4999, int(a - left)))

    def inside(a, b):
        return left <= a < left + 5000 and top - 5000 < b <= top

    contents = {
        bucket(left + 625 * i, top - 625 * j): {
            "v": 1,
            "b": [],
            "t": [],
            "w": [],
            "d": [],
            "p": [],
        }
        for i in range(8)
        for j in range(8)
    }
    stats = collections.Counter()
    groups = collections.defaultdict(list)
    for n in sorted(tree.query(sh.box(left - 50, top - 5050, left + 5050, top + 50))):
        k, i, p, g = features[n]
        groups[k].append((i, p, g))

    def mask(k):
        if not groups[k]:
            return np.zeros(shape, dtype=bool)
        return rasterize(
            [g for _, _, g in groups[k]],
            out_shape=shape,
            transform=grid,
            default_value=1,
            dtype="uint8",
        ).astype(bool)

    buildings = mask("building")
    roads = np.zeros(shape, dtype="uint8")
    for val, key, width in [
        (1, "green", 0),
        (2, "water", 0),
        (3, "road", 3),
        (4, "path", 1.2),
        (4, "passage", 1.2),
    ]:
        if groups[key]:
            rasterize(
                [
                    g.buffer(width, quad_segs=2) if width else g
                    for _, _, g in groups[key]
                ],
                out=roads,
                transform=grid,
                default_value=val,
            )
    # Filter roof shoulders using the satellite canopy estimate. Do not clip crowns at roof edges.
    peak = ndimage.gaussian_filter(
        np.where((canopy >= 2) & (~buildings) & (relief > 2.5), relief, 0), 1.25
    )
    maxima = (
        (peak == ndimage.maximum_filter(peak, size=7))
        & (peak > 2.6)
        & (canopy >= 2)
        & (~buildings)
    )
    rr, cc = np.nonzero(maxima)
    coords = np.array([cc + left + 0.5, top - rr - 0.5]).T
    known = []
    for x, y, a in council:
        if not inside(x, y):
            continue
        r, c = cell(x, y)
        if buildings[r, c] or ground[r, c] < -100:
            continue
        known.append((x, y, a))
    matches = {}
    if known and len(coords):
        ds, ns = cKDTree(coords).query([(x, y) for x, y, a in known])
        for d, n, j in sorted(zip(ds, ns, range(len(ds)))):
            if d <= 5 and n not in matches:
                matches[n] = j

    def plant(x, y, h, s, dx, dy, code, oid):
        base = ground[cell(x, y)]
        if base < -100:
            return
        contents[bucket(x, y)]["t"].append(
            [
                *packed([(x, y)]),
                round(base * 10),
                round(h * 10),
                round(s * 10),
                round(dx * 10),
                round(dy * 10),
                code,
                oid,
            ]
        )
        stats["recorded" if oid else "inferred"] += 1

    for n, (x, y) in enumerate(coords):
        if n in matches:
            continue
        # The satellite classifier mistakes the monument's open arches for foliage.
        if (x - 325585.85) ** 2 + (y - 673902.2) ** 2 < 11**2:
            continue
        r, c = rr[n], cc[n]
        if roads[r, c] in (2, 3, 4):
            continue
        h = min(32, float(relief[r, c]))
        if h < 3 or h > canopy[r, c] * 3 + 4:
            continue
        s = min(6, max(1.4, h * 0.28))
        patch = canopy[max(r - 5, 0) : r + 6, max(c - 5, 0) : c + 6]
        a, b = np.nonzero(patch > max(1, h * 0.35))
        if not len(a):
            continue
        plant(
            x,
            y,
            h,
            s,
            (float(b.mean()) - min(5, c)) * 0.6,
            (float(a.mean()) - min(5, r)) * 0.6,
            0,
            0,
        )
    offsets = {j: coords[n] for n, j in matches.items()}
    for j, (x, y, a) in enumerate(known):
        cx, cy = offsets.get(j, (x, y))
        h = size(a["Height"]) or 7
        val = relief[cell(cx, cy)]
        if 2 < val < 35 and abs(val - h) < 7:
            h = float(val)
        genus = (a["LatinName"] or "").split(" ")[0]
        code = (
            2
            if genus
            in ("Pinus", "Picea", "Abies", "Taxus", "Cedrus", "Cupressus", "Larix")
            else 1
        )
        plant(
            x,
            y,
            h,
            max(1.2, size(a["Spread"]) / 2 or h * 0.28),
            cx - x,
            y - cy,
            code,
            a["OBJECTID"],
        )
    # Store three bits for surface type, then three for diffuse shadow.
    roads += sunlight(ground, roof) * 8
    # Cache surface type as a compact palette, sampled in the walking terrain shader.
    roads[((roads % 8) == 0) & (canopy > 1) & (~buildings)] += 1
    for j in range(8):
        for i in range(8):
            key = bucket(left + i * 625, top - j * 625)
            contents[key]["land"] = roads[
                j * 625 : j * 625 + 625, i * 625 : i * 625 + 625
            ].tobytes()
    for oid, p, g in groups["building"]:
        centre = g.centroid
        x, y = centre.x, centre.y
        if not inside(x, y) or g.area < 3:
            continue
        r, c = cell(x, y)
        r0, c0 = cell(g.bounds[0], g.bounds[3])
        r1, c1 = cell(g.bounds[2], g.bounds[1])
        step = max(1, int(max(r1 - r0, c1 - c0) / 22))
        rows, cols = np.mgrid[r0 : r1 + 1 : step, c0 : c1 + 1 : step]
        valid = sh.contains_xy(g, left + cols + 0.5, top - rows - 0.5) & (
            ground[rows, cols] > -100
        )
        samples = relief[rows[valid], cols[valid]]
        exposed = canopy[rows[valid], cols[valid]] < 3
        heights = samples[exposed & (samples > 2)]
        base = (
            float(np.median(ground[rows[valid], cols[valid]]))
            if valid.any()
            else float(ground[r, c])
        )
        if base < -100:
            continue
        levels = num(p.get("building:levels"))
        measured = num(p.get("height"))
        if len(heights) >= 3:
            h = float(np.percentile(heights, 80))
            source = 1
        elif measured or levels:
            h = measured or levels * 3.2
            source = 2
        else:
            h = 3 if g.area < 38 else 8
            source = 0
        h = max(2.4, min(h, 85))
        if oid == 641949358:
            h = 3  # Nelson Monument's plinth, excluding its tower.
        kind = style(p, h, g.area, x - 322500, 672500 - y)
        mark = landmarks.get(oid, "")
        if mark and g.area < 150 and mark in ("parliament", "holyrood", "mcewan"):
            mark = ""
        rings = [packed(list(ring.coords)[:-1]) for ring in [g.exterior, *g.interiors]]
        data = [oid, round(base * 10), round(h * 10), kind, source, mark, rings]
        contents[bucket(x, y)]["b"].append(data)
        stats[["approximate", "survey", "mapped"][source]] += 1
        if mark:
            stats[mark] += 1
    for kind, key in [("wall", "w"), ("passage", "p"), ("bridge", "d")]:
        for oid, p, g in groups[kind]:
            if g.geom_type != "LineString":
                continue
            line = g.segmentize(5)
            path = list(line.coords)
            if key == "d":
                # Suppress vehicles and railings in the surface sample.
                samples = np.array([roof[cell(*pt)] for pt in path])
                deck = ndimage.median_filter(samples, size=5, mode="nearest")
                if p.get("name") == "North Bridge":
                    deck = np.linspace(68, 74, len(path))
            for idx, (a, b) in enumerate(itertools.pairwise(path)):
                x, y = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
                if not inside(x, y):
                    continue
                r, c = cell(x, y)
                if ground[r, c] < -100:
                    continue
                row = packed([a, b])
                for j, point in enumerate((a, b)):
                    rc = cell(*point)
                    z = deck[idx + j] if key == "d" else ground[rc]
                    row.append(round((z if z > -100 else ground[r, c]) * 10))
                if key == "d":
                    row.append(
                        95
                        if p.get("name") in ("North Bridge", "Waverley Bridge")
                        else 22
                    )
                contents[bucket(x, y)][key].append(row)
                stats[kind] += 1
    for key, data in contents.items():
        land = data.pop("land")
        raw = json.dumps(
            data, separators=(",", ":"), allow_nan=False, default=int
        ).encode()
        payload = len(raw).to_bytes(4, "little") + raw + land
        (out / f"{key}.bin").write_bytes(
            gzip.compress(payload, compresslevel=6, mtime=0)
        )
    print(name, stats, flush=True)
    return stats


if __name__ == "__main__":
    features, tree = load()
    council = list(trees())
    report = {}
    for name in sys.argv[1:] or tiles:
        report[name] = build(tiles.index(name))
    if len(report) != len(tiles) and (out / "coverage.json").exists():
        report = {**json.loads((out / "coverage.json").read_text()), **report}
    if len(report) == len(tiles):
        (out / "coverage.json").write_text(json.dumps(report, indent=2) + "\n")
