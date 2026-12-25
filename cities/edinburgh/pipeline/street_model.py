"""Compile 3D street cells from original BNG outlines, OSM and local Phase 5 heights.

Only a staged copy is modified. Coordinates in the resulting meshes use EdinMap
metres. Source IDs and all inferred dimensions are retained in the build report.
"""

import argparse
import gzip
import hashlib
import json
import math
import shutil
import struct
from functools import lru_cache
from itertools import pairwise
from pathlib import Path

import numpy as np
import rasterio
import shapely as sh
from fetch import cache, tiles
from shapely.ops import nearest_points, substring

AREAS = {
    "princes": (325580, 673929),
    "leith": (326386, 674889),
    "close": (325864, 673730),
}
COLOURS = {"Carriageway": 1, "Footway": 2}
FIXTURES = {
    "bollard",
    "street_lamp",
    "waste_basket",
    "bicycle_parking",
    "post_box",
    "street_cabinet",
    "bus_stop",
    "bench",
    "drain",
    "manhole",
    "sign",
    "tram_stop",
}
WEB = Path("public/city/v1")


def cell(x, y):
    return int((x - 310000) // 625) + 40 * int((680000 - y) // 625)


def corner(i):
    return 310000 + i % 40 * 625, 680000 - i // 40 * 625


def point(x, y):
    return [round(x - 322500, 3), round(672500 - y, 3)]


def parts(g):
    if g.geom_type == "Polygon":
        if g.area > 0.001:
            yield g
    elif hasattr(g, "geoms"):
        for p in g.geoms:
            yield from parts(p)


def survey(x, y):
    col, row = int((x - 310000) // 5000), int((680000 - y) // 5000)
    with rasterio.open(cache / f"{tiles[row * 5 + col]}_50CM_DTM_PHASE5.tif") as f:
        window = rasterio.windows.from_bounds(
            x - 100, y - 100, x + 100, y + 100, f.transform
        )
        pixels = f.read(1, window=window, boundless=True, fill_value=-9999)

    def sample(a, b):
        u, v = (a - x + 100) * 2 - 0.5, (100 + y - b) * 2 - 0.5
        i, j = math.floor(u), math.floor(v)
        q = pixels[j : j + 2, i : i + 2]
        if q.shape != (2, 2) or float(q.min()) < -100:
            raise ValueError(f"Missing terrain at {a}, {b}")
        return (1 - v + j) * (
            (1 - u + i) * float(q[0, 0]) + (u - i) * float(q[0, 1])
        ) + (v - j) * ((1 - u + i) * float(q[1, 0]) + (u - i) * float(q[1, 1]))

    return sample


def sources(areas):
    records = {k: [] for k in areas}
    with (cache / "adopted-v1.jsonl").open() as f:
        for line in f:
            row = json.loads(line)
            if not row.get("geometry"):
                continue
            a = row["attributes"]
            if a["type"] not in COLOURS:
                continue
            rings = row["geometry"]["rings"]
            x, y = rings[0][0]
            for k, (u, v) in areas.items():
                if max(abs(u - x), abs(v - y)) > 500 and not any(
                    abs(px - u) < 100 and abs(py - v) < 100
                    for ring in rings
                    for px, py in ring
                ):
                    continue
                poly = sh.Polygon()
                for ring in rings:
                    if len(ring) >= 4:
                        poly = poly.symmetric_difference(
                            sh.make_valid(sh.Polygon(ring))
                        )
                if poly.intersects(sh.box(u - 76, v - 76, u + 76, v + 76)):
                    records[k].append((a, poly))
    return records


def cycle_width(tags):
    """Separate crossing links and the pedestrian portion of shared paths."""
    if tags.get("cycleway") in ("crossing", "shared_lane") or tags.get("crossing"):
        return None
    if tags.get("segregated") == "no" and tags.get("foot") in ("yes", "designated"):
        return None
    raw = tags.get("cycleway:width", tags.get("width", ""))
    try:
        width = float(str(raw).removesuffix("m").strip())
    except ValueError:
        return 2.2
    if "cycleway:width" not in tags and tags.get("segregated") == "yes":
        width = min(2.2, width)
    return width if 0.6 <= width <= 4 else 2.2


def fit_flight(line, count, width, road, height):
    """Trim approach links, keeping the full tread width off the carriageway."""
    if not 0.5 <= width <= 8:
        return None
    if line.distance(road) <= width / 2:
        local = road.intersection(sh.box(*line.bounds).buffer(width + 1))
        line = max(
            sh.get_parts(line.difference(local.buffer(width / 2 + 0.06))),
            key=lambda p: p.length,
            default=None,
        )
    if line is None or line.length < count * 0.15:
        return None
    # Long routing ways can span level approaches at both ends. Use the
    # steepest plausible continuous run, sampled from the 50 cm terrain.
    if line.length > count * 0.75:
        run = count * 0.45

        def relief(d):
            return abs(
                height(*line.interpolate(d + run).coords[0])
                - height(*line.interpolate(d).coords[0])
            )

        start = max(
            np.linspace(0, line.length - run, math.ceil((line.length - run) * 2) + 1),
            key=relief,
        )
        line = substring(line, start, start + run)
    return line


def add_area(name, centre, rows, observations, meshes, audit, city=None):
    x, y = centre
    half = 75 if city is None else 312.5
    height = lru_cache(None)(survey(x, y) if city is None else city["height"])
    bounds = sh.box(x - half, y - half, x + half, y + half)
    if city is not None:
        bounds = bounds.difference(city["reserved"])
    nodes = [
        n
        for n in observations["nodes"]
        if max(abs(n[1] - x), abs(n[2] - y)) < half + 8
        and (city is not None or bounds.covers(sh.Point(n[1:3])))
    ]
    ways = {k: tags for k, kind, _, tags in observations["ways"] if kind != "line"}

    # These records refer to the source polygons, before the street painter
    # rounds and simplifies them. A width of zero never overrides a polygon.
    def surface(kind):
        shapes = [g for a, g in rows if a["type"] == kind]
        return (
            sh.union_all(
                list(parts(sh.union_all(shapes, grid_size=0.001).intersection(bounds)))
            )
            if shapes
            else sh.Polygon()
        )

    foot = surface("Footway")
    road = sh.union_all(list(parts(surface("Carriageway").difference(foot))))
    report = audit[name] = {
        "centre": centre,
        "adopted": [a["OBJECTID"] for a, _ in rows],
        "rejectedWidths": [
            a["OBJECTID"] for a, _ in rows if not (a.get("width") or 0) > 0
        ],
        "observations": nodes,
        "steps": [],
        "cycleways": [],
        "unresolved": [],
        "surfaces": {},
    }
    # Keep all step transitions for a flight in the same longitudinal profile,
    # then clip each tread to the owning cells. Don't refit at the tile edge.
    stairs, cycles = [], []

    def features():
        if city is not None:
            yield from city["features"]
        else:
            with (cache / "street-features.jsonl").open() as f:
                yield from f

    for line in features():
        k = int(line[1 : line.index(",")])
        if k not in ways:
            continue
        _, tags, raw = json.loads(line)
        g = sh.from_wkb(raw)
        if g.geom_type != "LineString" or not g.intersects(bounds):
            continue
        p = ways[k]
        if tags.get("highway") == "steps" and str(p.get("step_count", "")).isdigit():
            count = int(p["step_count"])
            if 0 < count <= 300 and (
                bounds.covers(g)
                or (city is not None and not g.intersects(city["reserved"]))
            ):
                stairs.append(
                    (
                        k,
                        g,
                        count,
                        float(p.get("width", "1.8"))
                        if str(p.get("width", "")).replace(".", "").isdigit()
                        else 1.8,
                    )
                )
        if tags.get("highway") == "cycleway" or (
            p.get("segregated") == "yes" and p.get("bicycle") == "designated"
        ):
            width = cycle_width({**tags, **p})
            if width is None:
                continue
            cycles.append(g.buffer(width / 2, cap_style="flat"))
            report["cycleways"].append([k, width, p])
    cycle = (
        sh.union_all(
            list(parts(sh.union_all(cycles).intersection(bounds).difference(road)))
        )
        if cycles
        else sh.Polygon()
    )
    # Hold back implausible flights before subtracting their footprints.
    accepted = []
    for k, g, count, width in stairs:
        try:
            g = fit_flight(g, count, width, road, height)
            if g is None:
                report["unresolved"].append([k, "no clear stair footprint"])
                continue
            rise = (height(*g.coords[-1]) - height(*g.coords[0])) / count
        except ValueError:
            report["unresolved"].append([k, "missing stair endpoint height"])
            continue
        if 0.05 <= abs(rise) <= 0.28 and 0.5 <= width <= 8:
            accepted.append((k, g, count, width))
        else:
            report["unresolved"].append([k, "inconsistent stair dimensions"])
    stairs = accepted
    flights = sh.union_all([g.buffer(w / 2, cap_style="flat") for _, g, _, w in stairs])
    # A mapped dropped kerb marks the ramp. Where records put it a little
    # inside the footway, carry the flush landing all the way to the road.
    ramps = []
    for _, a, b, kind, tags in nodes:
        if tags.get("kerb") not in ("flush", "lowered"):
            continue
        p = sh.Point(a, b)
        for edge in parts(foot):
            if edge.distance(p) > 1.5:
                continue
            q = nearest_points(p, edge.boundary)[1]
            if q.distance(p) <= 2.5:
                ramps.append(sh.LineString([p, q]))
    drops = sh.union_all(ramps)
    bumps = [
        (a, b, 4 if kind == "table" else 1.8)
        for _, a, b, kind, _ in nodes
        if kind in ("hump", "table", "bump", "cushion")
    ]
    # A shared lattice constrains the maximum face span and matches edge cuts.
    step = 5 if city is None else 25
    xx, yy = np.meshgrid(
        np.arange(x - half, x + half, step), np.arange(y - half, y + half, step)
    )
    grid = sh.box(xx.ravel(), yy.ravel(), xx.ravel() + step, yy.ravel() + step)

    def compile_cell(i, left, top):
        tile = sh.box(left, top - 625, left + 625, top)
        data = meshes.setdefault(
            i, {"version": 1, "vertices": [], "faces": [], "objects": []}
        )
        verts = {}

        def vertex(a, b, h):
            u, v = point(a, b)
            key = (u, round(h, 3), v)
            if key not in verts:
                verts[key] = len(data["vertices"])
                data["vertices"].append(key)
            return verts[key]

        def face(kind, ids):
            if len(set(ids)) == 3:
                data["faces"].append([kind, *ids])

        def triangulate(g, kind, elev):
            for tri in sh.get_parts(sh.constrained_delaunay_triangles(g)):
                try:
                    face(
                        kind,
                        [
                            vertex(a, b, elev(a, b))
                            for a, b in list(tri.exterior.coords)[:3]
                        ],
                    )
                except ValueError:
                    report["missingFaces"] = report.get("missingFaces", 0) + 1

        def skirt(a, b, h1, h2, lo1, lo2):
            m, n = vertex(*a, h1), vertex(*b, h2)
            u, v = vertex(*a, lo1), vertex(*b, lo2)
            face(4, [m, n, u])
            face(4, [n, v, u])

        @lru_cache(None)
        def raise_at(a, b):
            if drops.is_empty:
                return 0.12
            d = sh.distance(sh.Point(a, b), drops)
            return 0.12 * max(0, min(1, (d - 1.1) / 1.5))

        @lru_cache(None)
        def road_at(a, b):
            bump = max(
                [0]
                + [
                    max(0, min(1, (1 - math.hypot(a - u, b - v) / w) * 2))
                    for u, v, w in bumps
                ]
            )
            return height(a, b) + 0.025 + 0.075 * bump

        def foot_at(a, b):
            return road_at(a, b) + raise_at(a, b)

        def draw(poly, kind, elev):
            if poly.is_empty:
                return
            poly = sh.union_all(
                list(
                    parts(
                        poly.intersection(tile)
                        if kind == 1
                        else poly.intersection(tile).difference(flights)
                    )
                )
            )
            if poly.is_empty:
                return
            # Insert the ramp contours so the mesh actually contains the
            # flat approach as well as the top of its transition.
            if kind in (2, 5) and not drops.is_empty:
                low = drops.buffer(1.1, quad_segs=4)
                high = drops.buffer(2.6, quad_segs=4)
                pieces = [
                    poly.intersection(low),
                    poly.intersection(high.difference(low)),
                    poly.difference(high),
                ]
            else:
                pieces = [poly]
            if bumps and kind == 1:
                for bx, by, radius in bumps:
                    edge = sh.Point(bx, by)
                    for r in [radius, radius / 2]:
                        shape = edge.buffer(r, quad_segs=5)
                        pieces = [
                            q
                            for g in pieces
                            if not g.is_empty
                            for q in (
                                [g.difference(shape), g.intersection(shape)]
                                if g.intersects(shape)
                                else [g]
                            )
                        ]
            for piece in pieces:
                for area in parts(piece):
                    for polygon in parts(
                        sh.GeometryCollection(
                            sh.intersection(grid[sh.intersects(grid, area)], area)
                        )
                    ):
                        triangulate(
                            sh.segmentize(polygon, 2.5 if city is None else 8),
                            kind,
                            elev,
                        )
            report["surfaces"][kind] = round(
                report["surfaces"].get(kind, 0) + poly.area, 2
            )

        draw(road, 1, road_at)
        draw(foot.difference(cycle), 2, foot_at)
        draw(cycle.intersection(foot), 5, foot_at)
        draw(cycle.difference(foot), 5, road_at)
        for polygon in parts(foot):
            for ring in [polygon.exterior, *polygon.interiors]:
                for edge in sh.get_parts(ring.intersection(tile)):
                    if edge.geom_type != "LineString":
                        continue
                    pts = list(sh.segmentize(edge, 1 if city is None else 6).coords)
                    for a, b in pairwise(pts):
                        try:
                            skirt(
                                a,
                                b,
                                foot_at(*a),
                                foot_at(*b),
                                height(*a) - 0.035,
                                height(*b) - 0.035,
                            )
                        except ValueError:
                            report["missingEdges"] = report.get("missingEdges", 0) + 1
        for k, g, count, width in stairs:
            start, end = height(*g.coords[0]), height(*g.coords[-1])
            rise = (end - start) / count
            if i == cell(*g.coords[0]):
                report["steps"].append([k, count, start, end, width])
            for j in range(count):
                a = g.interpolate(j / count, normalized=True)
                b = g.interpolate((j + 1) / count, normalized=True)
                tread = sh.LineString([a, b]).buffer(width / 2, cap_style="flat")
                h = start + (j + 0.5) * rise
                for p in parts(tread.intersection(tile)):
                    triangulate(p, 3, lambda *_, level=h: level)
                    for left_pt, right_pt in pairwise(p.exterior.coords):
                        if (
                            abs(
                                (right_pt[0] - left_pt[0]) * (b.x - a.x)
                                + (right_pt[1] - left_pt[1]) * (b.y - a.y)
                            )
                            > 1e-6
                        ):
                            skirt(
                                left_pt,
                                right_pt,
                                h,
                                h,
                                min(h - 0.3, height(*left_pt) - 0.15),
                                min(h - 0.3, height(*right_pt) - 0.15),
                            )
                if i == cell(a.x, a.y) and j:
                    dx, dy = (
                        (b.x - a.x) / a.distance(b) * width / 2,
                        (b.y - a.y) / a.distance(b) * width / 2,
                    )
                    skirt(
                        (a.x - dy, a.y + dx),
                        (a.x + dy, a.y - dx),
                        h,
                        h,
                        h - rise,
                        h - rise,
                    )
        for key, a, b, kind, tags in nodes:
            if (
                cell(a, b) != i
                or kind not in FIXTURES
                or not bounds.covers(sh.Point(a, b))
            ):
                continue
            p = sh.Point(a, b)
            # Do not turn an approximate boarding point into a wall.
            try:
                base = height(a, b)
            except ValueError:
                report["unresolved"].append([key, "no terrain at fixture"])
                continue
            anchored = foot.covers(p) and (
                kind != "street_lamp" or city is None or key in city["matched"]
            )
            q = nearest_points(p, road.boundary)[1] if not road.is_empty else p
            angle = math.atan2(a - q.x, b - q.y) if p.distance(q) > 0.01 else 0
            solid = (
                anchored
                and kind
                in (
                    "street_lamp",
                    "bollard",
                    "post_box",
                    "waste_basket",
                    "street_cabinet",
                )
                and (drops.is_empty or p.distance(drops) > 1.2)
            )
            u, v = point(a, b)
            data["objects"].append(
                [
                    key,
                    kind,
                    u,
                    v,
                    round(angle, 4),
                    solid,
                    tags.get("shelter") == "yes",
                    round(base, 3),
                ]
            )

    if city is not None:
        compile_cell(name, *corner(name))
        return
    for c in range(40):
        for r in range(24):
            i = r * 40 + c
            left, top = corner(i)
            if (
                x + 75 <= left
                or x - 75 >= left + 625
                or y - 75 >= top
                or y + 75 <= top - 625
            ):
                continue
            compile_cell(i, left, top)
    print(name, report["surfaces"], "m²", len(report["steps"]), "flights", flush=True)


def stage(selected, target):
    if target.exists():
        raise ValueError(f"Use a fresh staging directory: {target}")
    # Rebuilding on top of a street release would double its fixtures and
    # reuse stale 125 m sections. Start with the original unsplit survey.
    base = WEB
    if (WEB / "layers.dat").exists():
        base = Path("data/edinburgh/prepared/street-base/public/city/v1")
    if not (base / "manifest.json").is_file() or (base / "layers.dat").exists():
        raise ValueError("Missing unsplit street inputs. See docs/streets.md")
    obs = json.loads(Path("build/staging/observations.json").read_text())
    if (
        obs["osm"]
        != json.loads((base / "sources.json").read_text())["files"]["scotland.osm.pbf"][
            "sha256"
        ]
    ):
        raise ValueError("Mismatched observations")
    areas = {k: AREAS[k] for k in selected}
    adopted = sources(areas)
    meshes, report = {}, {}
    for k, centre in areas.items():
        add_area(k, centre, adopted[k], obs, meshes, report)
    root = target / "public/city/v1"
    shutil.copytree(base.parent.parent, root.parent.parent)
    manifest = json.loads((root / "manifest.json").read_text())
    for i, model in meshes.items():
        path = root / f"{i}.bin"
        raw = gzip.decompress(path.read_bytes())
        offset = 4 + int.from_bytes(raw[:4], "little")
        meta = json.loads(raw[4:offset])
        meta["streetModel"] = model
        buf = json.dumps(
            meta, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        ).encode()
        path.write_bytes(
            gzip.compress(struct.pack("<I", len(buf)) + buf + raw[offset:], mtime=0)
        )
        manifest[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
        print(
            i,
            len(model["vertices"]),
            len(model["faces"]),
            len(model["objects"]),
            path.stat().st_size,
        )
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    (target / "street-report.json").write_text(
        json.dumps(
            {
                "osm": obs["osm"],
                "estimates": "DTM interpolation, 120 mm kerbs, ramp extents, hump profiles, fixture orientation and stair dimensions",
                "areas": report,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", type=Path)
    parser.add_argument("--areas", nargs="+", choices=AREAS, default=list(AREAS))
    args = parser.parse_args()
    stage(args.areas, args.destination)
