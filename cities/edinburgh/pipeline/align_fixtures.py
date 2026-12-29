"""Fit the frozen council lighting inventory and mapped litter bins to the street edges."""

import argparse
import gzip
import hashlib
import json
import math
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path

import numpy as np
import osmium
import shapely as sh
from shapely.ops import nearest_points
from street_city import terrain
from street_model import cache, cell, corner, point
from timetable import encode


def union(parts):
    return sh.union_all(parts, grid_size=0.001) if parts else sh.Polygon()


# Metres. Include the collision halo (30 cm) as well as decimetre rounding.
TREE_MARGIN = 0.40
LAMP_SETBACK = 0.85
LAMP_LIMIT = 5.5


def blocked_trees(trees, traffic):
    """Return indices into the original tree inventory, never canopy centres."""
    active = [i for i, t in enumerate(trees) if t[9:] != [0]]
    if not active or traffic.is_empty:
        return []
    roots = sh.points([(trees[i][0] / 10, trees[i][1] / 10) for i in active])
    radii = [min(0.53, trees[i][3] * 0.0021) + TREE_MARGIN for i in active]
    sh.prepare(traffic)
    return [active[i] for i in np.flatnonzero(sh.dwithin(traffic, roots, radii))]


# A ground column needs 15 cm for the collar, 27 cm clear of traffic
# and a metre of continuous walking space behind it on a walled pavement.
NEAR_SETBACK = 0.42
CLEAR_WALK = 1.0
WALL_GAP = 0.45


def masonry():
    """The rendered low-wall layer also contains fences and hedges."""
    tags = [("barrier", k) for k in ("wall", "city_wall", "retaining_wall")]
    ways = osmium.FileProcessor(cache / "scotland.osm.pbf", osmium.osm.WAY)
    ids = {w.id for w in ways.with_filter(osmium.filter.TagFilter(*tags))}
    walls = []
    with (cache / "outline.jsonl").open() as outlines:
        for line in outlines:
            kind, oid, _, wkb = json.loads(line)
            if kind == "wall" and oid in ids:
                coords = sh.get_coordinates(sh.from_wkb(wkb))
                walls.append(sh.LineString((coords - [322500, 672500]) * [1, -1]))
    return sh.STRtree(walls)


def walled_edge(p, start, line, inner, asphalt, walls, inset):
    """Inspect just beyond this pavement in the outward direction."""
    front, back = sorted(
        (sh.Point(line.coords[i]) for i in (0, -1)), key=start.distance
    )
    width = front.distance(back)
    dx, dz = (back.x - front.x) / width, (back.y - front.y) / width

    def along(distance):
        return sh.Point(front.x + distance * dx, front.y + distance * dz)

    # Only walls beyond the same walking strip count. A wall on a return
    # at a junction or across another street must not flip the placement.
    probe = sh.LineString([back, along(width + inset + WALL_GAP)])
    hit = probe.intersection(walls)
    if hit.is_empty or probe.intersects(asphalt):
        return None
    wall = nearest_points(back, hit)[1]
    approach = sh.LineString([start, back])
    if approach.intersects(walls) or approach.intersection(asphalt).length > 0.01:
        return None
    # Kerb and footway outlines can be separated by a verge. Measure
    # setback from actual traffic and step slightly inside the eroded path.
    near = along(max(0.005, NEAR_SETBACK - front.distance(asphalt)))
    if (
        p.distance(near) <= LAMP_LIMIT
        and near.distance(asphalt) >= NEAR_SETBACK - 0.001
        and near.distance(walls) >= inset
        and inner.covers(near)
        and near.distance(back) + inset >= CLEAR_WALK + 0.15
        and sh.LineString([start, near]).intersection(asphalt).length < 0.01
    ):
        return near, "near"
    # No usable pole footprint. This is only a proposed mounting point.
    # Require a real exterior facade and street frontage before accepting.
    return wall, "wall"


def facade_mount(q, angle, ground, facades, pavement, buildings):
    """Require a continuous, tall street-facing facade, never a garden wall."""
    dx, dz = -math.sin(angle), math.cos(angle)
    outside = sh.Point(q.x + 0.42 * dx, q.y + 0.42 * dz)
    if not pavement.covers(outside):
        return False
    arm = sh.LineString(
        [
            (q.x + 0.05 * dx, q.y + 0.05 * dz),
            (q.x + 1.38 * dx, q.y + 1.38 * dz),
        ]
    )
    if arm.intersects(buildings):
        return False
    for poly, floor, eaves in facades:
        if floor > ground + 1 or eaves < ground + 6.15:
            continue
        if poly.exterior.distance(q) > 0.01:
            continue
        # Back plate needs masonry behind both corners, with a clear front.
        if all(
            poly.contains(sh.Point(q.x - dx * 0.12 - dz * u, q.y - dz * 0.12 + dx * u))
            and not buildings.covers(
                sh.Point(q.x + dx * 0.12 - dz * u, q.y + dz * 0.12 + dx * u)
            )
            for u in (-0.15, 0.15)
        ):
            return True
    return False


def adjacent_column(p, start, line, inner, asphalt, walls, inset, dx, dz, length):
    # Try along this kerb before inferring a wall bracket.
    # Stay in the same continuous pavement, within the
    # original council search radius even at a corner.
    foot = nearest_points(start, line)[1]
    continuous = inner.buffer(0.01)
    for shift in (0.75, -0.75, 1.5, -1.5, 3, -3):
        x = start.x - shift * dz / length
        z = start.y + shift * dx / length
        offset = sh.LineString([(x, z), (x + 8 * dx / length, z + 8 * dz / length)])
        for part in sh.get_parts(offset.intersection(inner)):
            if part.geom_type != "LineString" or part.length < 0.05:
                continue
            edge = nearest_points(part, asphalt)[1]
            other = walled_edge(p, edge, part, inner, asphalt, walls, inset)
            if (
                other
                and other[1] == "near"
                and continuous.covers(sh.LineString([foot, other[0]]))
            ):
                return other
    return None


def pavement_edge(p, inner, asphalt, walls, inset):
    """Choose an edge on this side of the road using the pavement cross section."""
    if inner.is_empty:
        return None
    boundary = inner.boundary
    # A nearest-point search alone chooses the traffic-facing edge. Trace
    # outwards from the nearest kerb through the first continuous footway.
    at_road = asphalt.covers(p)
    start = nearest_points(p, asphalt.boundary)[1]
    dx, dz = p.x - start.x, p.y - start.y
    if at_road:
        dx, dz = -dx, -dz
    length = math.hypot(dx, dz)
    if length < 0.001:
        # At an exact kerb use the direction into the usable footway.
        side = nearest_points(p, inner)[1]
        dx, dz = side.x - p.x, side.y - p.y
        length = math.hypot(dx, dz)
    if length > 0:
        ray = sh.LineString(
            [start, (start.x + 13 * dx / length, start.y + 13 * dz / length)]
        )
        intervals = [
            line
            for line in sh.get_parts(ray.intersection(inner))
            if line.geom_type == "LineString" and line.length > 0.05
        ]
        intervals.sort(key=lambda line: line.distance(p))
        for line in intervals:
            if not walls.is_empty:
                placement = walled_edge(p, start, line, inner, asphalt, walls, inset)
                if placement:
                    if placement[1] == "near":
                        return placement
                    return (
                        adjacent_column(
                            p, start, line, inner, asphalt, walls, inset, dx, dz, length
                        )
                        or placement
                    )
            q = max((sh.Point(line.coords[i]) for i in (0, -1)), key=start.distance)
            if (
                q.distance(p) <= LAMP_LIMIT
                and asphalt.distance(q) >= LAMP_SETBACK
                and not sh.LineString([start, q]).crosses(asphalt)
                and not sh.LineString([start, q]).intersects(walls)
            ):
                return q, "back"
    # On a bend the normal can miss the back edge. Reject lateral edges
    # that still have usable pavement on their far side.
    outer = boundary.difference(asphalt.buffer(LAMP_SETBACK, quad_segs=8))
    if outer.is_empty:
        return None
    q = nearest_points(p, outer)[1]
    if p.distance(q) > LAMP_LIMIT or q.distance(asphalt) < LAMP_SETBACK - 0.01:
        return None
    road = nearest_points(q, asphalt)[1]
    dx, dz = q.x - road.x, q.y - road.y
    distance = math.hypot(dx, dz)
    beyond = sh.Point(q.x + inset * dx / distance, q.y + inset * dz / distance)
    link = sh.LineString([p, q])
    if (
        inner.covers(beyond)
        or link.crosses(walls)
        or (not at_road and link.crosses(asphalt))
    ):
        return None
    return q, "back"


def fit(p, kind, foot, traffic, walls):
    """Map metres. Inset the whole base, including the desktop iron collar."""
    lamp = kind == "street_lamp"
    inset = 0.21 if lamp else 0.36
    limit = LAMP_LIMIT if lamp else 4
    # Clip locally before buffering. Shared triangle, block and tile seams
    # have already been dissolved, so none can act as a false kerb.
    window = sh.box(p.x - 8, p.y - 8, p.x + 8, p.y + 8)

    def clip(area):
        return sh.clip_by_rect(area, *window.bounds).buffer(0)

    path = clip(foot)
    asphalt = clip(traffic)
    buildings = clip(walls)
    safe = path.difference(asphalt).difference(buildings)
    inner = safe.buffer(-inset, quad_segs=4)
    q, side = p, "existing"
    roadside = lamp and p.distance(asphalt) <= LAMP_LIMIT
    if roadside and (
        path.covers(p)
        or asphalt.distance(p) < LAMP_SETBACK
        or buildings.distance(p) < inset
    ):
        q, side = pavement_edge(p, inner, asphalt, buildings, inset) or (None, "verge")
        if side == "wall":
            if q.distance(p) > LAMP_LIMIT or q.distance(asphalt) < 0.4:
                return None
            target = nearest_points(q, asphalt)[1]
            return q, round(math.atan2(q.x - target.x, target.y - q.y), 5), 1.05, side
    elif not inner.is_empty and not roadside:
        # Bins retain their existing kerb fit. Detached paths use the nearer edge.
        edge = inner.boundary
        if not lamp and not asphalt.is_empty:
            kerb = edge.intersection(asphalt.buffer(inset + 0.12, quad_segs=4))
            if not kerb.is_empty and p.distance(kerb) <= limit:
                edge = kerb
        candidate = nearest_points(p, edge)[1]
        if p.distance(candidate) <= limit and (
            path.covers(p)
            or asphalt.distance(p) < inset
            or buildings.distance(p) < inset
        ):
            q, side = candidate, "path"
    # A narrow path may have no space for furniture. Try the adjacent
    # verge, never the carriageway. Keep existing clear off-path locations.
    setback = NEAR_SETBACK if side == "near" else LAMP_SETBACK
    if (
        q is None
        or asphalt.distance(q) < (setback - 0.01 if lamp else inset - 0.02)
        or buildings.distance(q) < inset - 0.02
        or (
            side != "near"
            and path.covers(q)
            and path.boundary.distance(q) > inset + 0.1
        )
    ):
        side = "verge"
        free = window.difference(union([asphalt, buildings, path]).buffer(inset))
        if roadside:
            free = free.difference(asphalt.buffer(LAMP_SETBACK + 0.02))
            # A strip between kerb and footway is not the back of the path.
            if not path.is_empty and p.distance(path) < 1:
                free = free.difference(asphalt.buffer(1.5))
        if free.is_empty or p.distance(free) > limit:
            return None
        q = nearest_points(p, free)[1]
        if lamp and (
            q.distance(asphalt) < LAMP_SETBACK - 0.01
            or sh.LineString([p, q]).crosses(buildings)
        ):
            return None
    # Orient road lights over traffic, path lights over the walking strip.
    if not asphalt.is_empty and q.distance(asphalt) <= (LAMP_LIMIT if lamp else 3):
        target = nearest_points(q, asphalt)[1]
        dx, dz = target.x - q.x, target.y - q.y
        arm = 1.05
    elif not path.is_empty and q.distance(path) <= 2:
        target = nearest_points(q, path.boundary)[1]
        sign = -1 if path.covers(q) else 1
        dx, dz = sign * (target.x - q.x), sign * (target.y - q.y)
        arm = 0.52
    else:
        dx = dz = arm = 0
    return q, round(math.atan2(-dx, dz), 5), arm, side


def number(i):
    return i // 160 * 10 + i % 40 // 4


def fit_cells(stage, cells, boundaries):
    root = stage / "public/city/v1"
    manifest = json.loads((root / "manifest.json").read_text())

    def read(name):
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(data)

    stats = Counter()

    @lru_cache(12)
    def group(n):
        return json.loads(read(f"streets-{n}.dat"))

    @lru_cache(32)
    def surfaces(i):
        raw = read(f"{i}.bin")
        meta = json.loads(raw[4 : 4 + int.from_bytes(raw[:4], "little")])
        parts = defaultdict(list)
        bins = []
        for num, _ in meta.get("sections", []):
            block = json.loads(read(f"surface-{num}.dat"))
            bins.extend(
                (k, kind, x, z, "")
                for k, kind, x, z, *_ in block["objects"]
                if kind == "waste_basket"
            )
            if not block["faces"]:
                continue
            vertices = np.asarray(block["vertices"])[:, [0, 2]]
            faces = np.asarray(block["faces"])
            for k in (1, 2, 3, 5):
                triangles = faces[faces[:, 0] == k, 1:]
                if len(triangles):
                    parts[k].extend(sh.polygons(vertices[triangles]))
        # Include the road and footpath paint underneath gaps in the survey.
        for kind, _, width, _, rings in meta.get("s", []) + group(number(i)).get(
            str(i), []
        ):
            if kind in ("pavement", "carriageway", "verge"):
                paths = [
                    np.asarray(r).reshape(-1, 2) / 10 for r in rings if len(r) >= 6
                ]
                if paths:
                    poly = sh.Polygon(paths[0], paths[1:])
                    parts[kind].append(poly if poly.is_valid else poly.buffer(0))
            elif kind in (
                "road",
                "walk",
                "cycle_lane",
                "cycle_track",
                "steps",
                "zebra",
            ):
                for r in rings:
                    if len(r) >= 4 and width:
                        line = sh.LineString(np.asarray(r).reshape(-1, 2) / 10)
                        parts[kind].append(line.buffer(width / 20, quad_segs=4))
        facades = []
        for b in meta["b"]:
            paths = [np.asarray(r).reshape(-1, 2) / 10 for r in b[6] if len(r) >= 6]
            if paths:
                poly = sh.Polygon(paths[0], paths[1:])
                parts["walls"].append(poly if poly.is_valid else poly.buffer(0))
                if poly.is_valid and not b[5] and b[4] and b[2] >= 65:
                    floor, height = b[1] / 10, b[2] / 10
                    eaves = floor + height - min(3.2, height * 0.24)
                    facades.append((poly, floor, eaves))
        return meta["t"], bins, {k: sh.STRtree(v) for k, v in parts.items()}, facades

    sample = lru_cache(6)(terrain)
    result = defaultdict(list)
    report = []
    changes = {}
    for i, observations in cells:
        trees, bins, _, _ = surfaces(i)
        stats["cells"] += 1
        stats["trees"] += len(trees)
        stats["previously hidden"] += sum(t[9:] == [0] for t in trees)
        if not trees and not bins and not observations:
            continue
        x0, z0 = point(*corner(i))
        bounds = sh.box(x0 - 10, z0 - 10, x0 + 635, z0 + 635)
        nearby = defaultdict(list)
        facades = []
        for j in range(max(0, i // 40 - 1), min(24, i // 40 + 2)):
            for col in range(max(0, i % 40 - 1), min(40, i % 40 + 2)):
                _, _, data, fronts = surfaces(j * 40 + col)
                facades.extend(fronts)
                for k, index in data.items():
                    nearby[k].extend(index.geometries[index.query(bounds)])

        # Use the actual upper faces first. Fill unmodelled areas in the
        # same order as paintStreets. Nominal road widths cannot erase a kerb.
        def merge(*kinds, nearby=nearby):
            return union([p for k in kinds for p in nearby[k]])

        raised = merge(2)
        pavement = union([raised, merge("pavement")])
        roads = union(
            [
                merge(1, 3, 5, "cycle_lane", "cycle_track", "steps", "zebra"),
                merge("carriageway").difference(raised),
                merge("road").difference(union([pavement, merge("verge")])),
            ]
        )
        if trees:
            hits = blocked_trees(trees, roads)
            if hits:
                changes[i] = hits
                stats["hidden for clearance"] += len(hits)
        if not observations and not bins:
            continue
        foot = union(
            [pavement, merge("walk").difference(union([raised, roads, merge("verge")]))]
        )
        facades = [entry for entry in facades if entry[0].intersects(bounds)]
        buildings = merge("walls")
        barriers = [line.buffer(0.06, quad_segs=2) for line in boundaries.get(i, [])]
        walls = union([buildings, *barriers]) if barriers else buildings
        for key, kind, x, z, name in observations + bins:
            p = sh.Point(x, z)
            placement = fit(
                p, kind, foot, roads, walls if kind == "street_lamp" else buildings
            )
            if not placement:
                stats["unresolved " + kind] += 1
                report.append([key, kind, name, x, z, None])
                continue
            q, rotation, arm, side = placement
            u, v = round(q.x, 3), round(q.y, 3)
            owner = cell(322500 + u, 672500 - v)
            try:
                h = round(sample(*corner(owner))(322500 + u, 672500 - v), 3)
            except ValueError:
                stats["no terrain"] += 1
                continue
            if side == "wall" and not facade_mount(
                q, rotation, h, facades, pavement, buildings
            ):
                stats["unresolved " + kind] += 1
                report.append([key, kind, name, x, z, None])
                continue
            solid = side != "wall" and raised.covers(q)
            row = [key, kind, u, v, rotation, solid, False, h, arm]
            if side in ("near", "wall"):
                row.append(side)
            result[owner].append(row)
            stats[kind] += 1
            if p.distance(q) > 0.01:
                stats["adjusted " + kind] += 1
            report.append([key, kind, name, x, z, u, v, side])
    return result, report, stats, changes


def build(stage):
    root = stage / "public/city/v1"
    manifest = json.loads((root / "manifest.json").read_text())
    if (stage / "fixture-report.json").exists():
        raise ValueError("Use an unfitted street stage")

    def read(name):
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != manifest[name]:
            raise ValueError(name)
        return gzip.decompress(data)

    layer = next(
        l
        for l in json.loads(read("layers.dat"))["layers"]
        if l["name"] == "Lighting columns"
        and l["source"] == "City of Edinburgh Council"
    )
    rows = json.loads(read(layer["file"]))
    if not rows or len(rows) != layer["count"]:
        raise ValueError("Missing lighting column records")
    source = defaultdict(list)
    stats = Counter()
    seen = set()
    for x, z, name, _, _, key, *_ in rows:
        if (x, z) in seen:
            stats["coincident columns"] += 1
            continue
        seen.add((x, z))
        source[cell(322500 + x, 672500 - z)].append(
            (int(key), "street_lamp", x, z, name)
        )

    # Process strips in parallel. Commit only after all workers have read
    # their neighbours from the same immutable set of section hashes.
    jobs = [
        [
            (r * 40 + c, source[r * 40 + c])
            for r in range(row, row + 6)
            for c in range(col, col + 8)
        ]
        for row in range(0, 24, 6)
        for col in range(0, 40, 8)
    ]
    result = defaultdict(list)
    report, removed = [], []
    changes = {}
    wall_index = masonry()

    def boundaries(job):
        cells = {}
        for i, observations in job:
            if observations:
                x, z = point(*corner(i))
                bounds = sh.box(x - 10, z - 10, x + 635, z + 635)
                cells[i] = wall_index.geometries[wall_index.query(bounds)]
        return cells

    with ProcessPoolExecutor(max_workers=5) as pool:
        for fitted, positions, counts, blocked in pool.map(
            fit_cells, [stage] * len(jobs), jobs, map(boundaries, jobs)
        ):
            for i, fixtures in fitted.items():
                result[i].extend(fixtures)
            stats.update(counts)
            changes.update(blocked)
            report.extend(positions)
            print(dict(stats), flush=True)
    for i, hits in changes.items():
        name = f"{i}.bin"
        raw = read(name)
        offset = 4 + int.from_bytes(raw[:4], "little")
        meta = json.loads(raw[4:offset])
        for index in hits:
            tree = meta["t"][index]
            removed.append([i, index, tree[8], tree[0] / 10, tree[1] / 10])
            tree[9:] = [0]
        header = json.dumps(meta, separators=(",", ":"), ensure_ascii=False).encode()
        buf = gzip.compress(
            len(header).to_bytes(4, "little") + header + raw[offset:], mtime=0
        )
        (root / name).write_bytes(buf)
        manifest[name] = hashlib.sha256(buf).hexdigest()
    (stage / "tree-clearance.json").write_text(
        json.dumps(
            {
                "columns": ["cell", "index", "source", "x", "z"],
                "removed": removed,
            }
        )
    )
    for n in range(60):
        data = json.loads(read(f"streets-{n}.dat"))
        data["fixtures"] = {i: rows for i, rows in result.items() if number(i) == n}
        name = f"streets-{n}.dat"
        buf = encode(data)
        (root / name).write_bytes(buf)
        manifest[name] = hashlib.sha256(buf).hexdigest()
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    (stage / "fixture-report.json").write_text(
        json.dumps({"source": layer, "totals": stats, "placements": report})
    )
    print(stats, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
