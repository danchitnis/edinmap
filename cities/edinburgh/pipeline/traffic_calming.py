"""Fit mapped traffic calming to the rendered carriageway and shared collision mesh."""

import argparse
import gzip
import hashlib
import json
import math
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import shapely as sh
from street_finish import packed
from street_model import cell, corner, point
from timetable import encode

# Metres. Heights and ramp lengths are model estimates, not surveyed dimensions.
RISE = 0.075
GUTTER = 0.25
LENGTHS = {"bump": 1.8, "hump": 1.8, "cushion": 1.8, "table": 4.0}


def ease(t):
    return 0.5 - 0.5 * np.cos(np.pi * np.clip(t, 0, 1))


@dataclass
class Profile:
    key: int
    centre: np.ndarray
    along: np.ndarray
    half: float
    radius: float

    @property
    def across(self):
        return self.along[::-1] * [-1, 1]

    @property
    def side(self):
        return min(0.65, self.half * 0.65)

    def world(self, s, t):
        return self.centre + s * self.along + t * self.across

    def height(self, points):
        rel = points - self.centre
        s, t = np.abs(rel @ self.along), np.abs(rel @ self.across)
        # Zero gradient at both joins. The longer table has a level crown.
        return (
            RISE
            * ease((self.radius - s) / min(1.8, self.radius))
            * ease((self.half - t) / self.side)
        )

    def perimeter(self, inset=0):
        a, b = self.radius - inset, self.half - inset
        return sh.Polygon(
            [self.world(s, t) for s, t in ((-a, -b), (a, -b), (a, b), (-a, b))]
        )

    def grid(self):
        # Resolve both cosine shoulders explicitly, even on an 8 m road triangle.
        def stations(extent, ramp, intervals):
            edge = np.linspace(extent - ramp, extent, intervals + 1)
            return np.unique(np.r_[-edge[::-1], 0, edge])

        s, t = np.meshgrid(
            stations(self.radius, min(1.8, self.radius), 9),
            stations(self.half, self.side, 5),
        )
        nodes = self.world(s[..., None], t[..., None])
        return sh.polygons(
            np.stack(
                [nodes[:-1, :-1], nodes[1:, :-1], nodes[1:, 1:], nodes[:-1, 1:]], axis=2
            ).reshape(-1, 4, 2)
        )

    def paint(self):
        mask = self.perimeter(0.17)
        paths = [packed(mask.exterior)]
        n = math.ceil((self.radius + self.half) / 1.1)
        for slope in (-1, 1):
            for i in range(-n, n + 1):
                line = sh.LineString(
                    [
                        self.world(s, slope * s + i * 1.1)
                        for s in (-self.radius, self.radius)
                    ]
                )
                stripe = mask.intersection(line)
                if stripe.length > 0.2:
                    paths.append(packed(stripe))
        return ["hatch", "tar", 2, 0, paths]


def fit(key, centre, kind, axis, width, road):
    """Measure both sides throughout the ramp, stopping at the first road edge."""
    p = sh.Point(centre)
    d = axis.project(p)
    tangent = np.array(axis.interpolate(min(axis.length, d + 3)).coords[0]) - np.array(
        axis.interpolate(max(0, d - 3)).coords[0]
    )
    if np.linalg.norm(tangent) < 0.5:
        return None
    tangent /= np.linalg.norm(tangent)
    normal = tangent[::-1] * [-1, 1]
    radius = LENGTHS[kind]
    inner = road.buffer(-GUTTER, quad_segs=8)
    if inner.is_empty:
        return None
    # Intersect the available widths, so a side street cannot stretch a
    # single ramp through the junction or across a central reservation.
    lo, hi = -12, 12
    for s in np.linspace(-radius, radius, 13):
        c = centre + s * tangent
        line = sh.LineString([c - 12 * normal, c + 12 * normal])
        spans = [
            a
            for a in sh.get_parts(inner.intersection(line))
            if a.geom_type == "LineString" and a.length >= 1.5
        ]
        if not spans:
            return None
        span = min(spans, key=sh.Point(c).distance)
        if span.distance(sh.Point(c)) > 1.0:
            return None
        bounds = (np.asarray(span.coords) - c) @ normal
        left, right = bounds.min(), bounds.max()
        lo, hi = max(lo, left), min(hi, right)
    if hi - lo < 1.5:
        return None
    if hi - lo > max(10, width + 2):
        lo = max(lo, -width / 2 + GUTTER)
        hi = min(hi, width / 2 - GUTTER)
    if hi - lo < 1.5:
        return None
    profile = Profile(
        key, centre + (lo + hi) * 0.5 * normal, tangent, (hi - lo) * 0.5, radius
    )
    # Test the continuous perimeter, including small intrusions between samples.
    if not road.covers(profile.perimeter().buffer(GUTTER - 0.001)):
        return None
    return profile


def subdivide(block, profiles):
    """Split intersected faces in place. Retain the original sloping plane under each ramp."""
    faces = np.asarray(block["faces"])
    road_indices = np.flatnonzero(faces[:, 0] == 1)
    if not len(road_indices):
        return False
    vertices = np.asarray(block["vertices"], dtype=float)
    source = vertices[faces[road_indices, 1:]]
    triangles = sh.polygons(source[:, :, [0, 2]])
    index = sh.STRtree(triangles)
    remove = set()
    cache = {}

    def vertex(q):
        k = tuple(q)
        if k not in cache:
            cache[k] = len(block["vertices"])
            block["vertices"].append(q.tolist())
        return cache[k]

    extra = []
    outlines = sh.STRtree([p.perimeter() for p in profiles])
    for profile in profiles:
        outline = profile.perimeter()
        selected = index.query(outline, predicate="intersects")
        if not selected.size:
            continue
        grid = profile.grid()
        for i in selected:
            tri = triangles[i]
            if tri.area < 1e-7 or tri.intersection(outline).area < 1e-8:
                continue
            # A long source triangle can touch more than one disjoint ramp.
            if int(road_indices[i]) in remove:
                continue
            remove.add(int(road_indices[i]))
            parts = [tri]
            relevant = [
                profiles[j] for j in outlines.query(tri, predicate="intersects")
            ]
            for p in relevant:
                rect = p.perimeter()
                cells = grid if p is profile else p.grid()
                inside = sh.intersection(cells[sh.intersects(cells, tri)], tri)
                parts = [g.difference(rect) for g in parts] + list(inside)
            pieces = sh.get_parts(sh.constrained_delaunay_triangles(parts))
            pieces = pieces[sh.area(pieces) > 1e-8]
            if abs(sh.area(pieces).sum() - tri.area) > 1e-5:
                raise ValueError(f"Road area changed at {profile.key}")
            coords = sh.get_coordinates(pieces).reshape(-1, 4, 2)[:, :3].reshape(-1, 2)
            # Solve for the old road height once for all inserted vertices.
            a, b, c = np.linalg.solve(
                np.c_[source[i][:, [0, 2]], np.ones(3)], source[i][:, 1]
            )
            heights = coords[:, 0] * a + coords[:, 1] * b + c
            heights += np.maximum.reduce([p.height(coords) for p in relevant])
            xyz = np.round(np.c_[coords[:, 0], heights, coords[:, 1]], 5).reshape(
                -1, 3, 3
            )
            for face in xyz:
                ids = [vertex(v) for v in face]
                if len(set(ids)) == 3:
                    extra.append([1, *ids])
    if not remove:
        return False
    block["faces"] = [
        f for j, f in enumerate(block["faces"]) if j not in remove
    ] + extra
    return True


def tiles(bounds):
    left, top, right, bottom = bounds
    for r in range(
        max(0, math.floor((top + 7500) / 625)),
        min(24, math.floor((bottom + 7500) / 625) + 1),
    ):
        for c in range(
            max(0, math.floor((left + 12500) / 625)),
            min(40, math.floor((right + 12500) / 625) + 1),
        ):
            yield r * 40 + c


def read(root, manifest, name):
    data = (root / name).read_bytes()
    if hashlib.sha256(data).hexdigest() != manifest[name]:
        raise ValueError(name)
    return gzip.decompress(data)


def plan(task):
    root, owner, nodes = task
    manifest = json.loads((root / "manifest.json").read_text())
    neighbours = set()
    roads = []
    widths = []
    areas = []
    for _, x, z, _ in nodes:
        neighbours.update(tiles((x - 15, z - 15, x + 15, z + 15)))
    for i in sorted(neighbours):
        raw = read(root, manifest, f"{i}.bin")
        m = json.loads(raw[4 : 4 + int.from_bytes(raw[:4], "little")])
        if i == owner:
            for k, _, width, _, rings in m.get("s", []):
                if k == "road" and len(rings[0]) >= 4:
                    roads.append(sh.LineString(np.array(rings[0]).reshape(-1, 2) / 10))
                    widths.append(width / 10)
        ox, oz = point(*corner(i))
        for num, _ in m.get("sections", []):
            cx, cz = ox + num % 5 * 125 + 62.5, oz + (num % 25 // 5) * 125 + 62.5
            if not any(max(abs(cx - x), abs(cz - z)) < 95 for _, x, z, _ in nodes):
                continue
            block = json.loads(read(root, manifest, f"surface-{num}.dat"))
            if not block["faces"]:
                continue
            faces = np.asarray(block["faces"])
            ids = faces[faces[:, 0] == 1, 1:]
            if len(ids):
                areas.extend(sh.polygons(np.asarray(block["vertices"])[:, [0, 2]][ids]))
    asphalt = sh.STRtree(areas)
    axes = sh.STRtree(roads)
    result = []
    for key, x, z, kind in nodes:
        site = sh.Point(x, z)
        j = axes.nearest(site)
        if j is None or site.distance(roads[j]) > max(4, widths[j] / 2):
            continue
        nearby = asphalt.query(sh.box(x - 15, z - 15, x + 15, z + 15))
        if not len(nearby):
            continue
        road = sh.union_all(asphalt.geometries[nearby], grid_size=0.001)
        profile = fit(key, np.array([x, z]), kind, roads[j], widths[j], road)
        if profile:
            result.append(profile)
    return result


def apply(task):
    root, n, profiles = task
    manifest = json.loads((root / "manifest.json").read_text())
    files = {}

    def write(name, buf):
        files[name] = hashlib.sha256(buf).hexdigest()
        (root / name).write_bytes(buf)
        return files[name]

    name = f"streets-{n}.dat"
    group = json.loads(read(root, manifest, name))
    for i, items in profiles.items():
        raw = read(root, manifest, f"{i}.bin")
        offset = 4 + int.from_bytes(raw[:4], "little")
        m = json.loads(raw[4:offset])
        for entry in m["sections"]:
            asset = f"surface-{entry[0]}.dat"
            block = json.loads(read(root, manifest, asset))
            if block["faces"] and subdivide(block, items):
                entry[1] = write(asset, encode(block))
        head = json.dumps(m, separators=(",", ":"), ensure_ascii=False).encode()
        write(
            f"{i}.bin",
            gzip.compress(
                len(head).to_bytes(4, "little") + head + raw[offset:], mtime=0
            ),
        )
        group.setdefault(str(i), []).extend(p.paint() for p in items)
    write(name, encode(group))
    return files


def build(stage):
    root = stage / "public/city/v1"
    report = stage / "calming-report.json"
    if report.exists():
        raise ValueError("Already fitted calming profiles")
    manifest = json.loads((root / "manifest.json").read_text())
    obs = json.loads(Path("build/staging/observations.json").read_text())
    nodes = defaultdict(list)
    for key, a, b, kind, _ in obs["nodes"]:
        if kind in LENGTHS:
            nodes[cell(a, b)].append((key, *point(a, b), kind))
    profiles = {}
    groups = defaultdict(lambda: defaultdict(list))
    with ProcessPoolExecutor(max_workers=5) as pool:
        for items in pool.map(plan, ((root, i, rows) for i, rows in nodes.items())):
            for p in items:
                rect = p.perimeter()
                owners = list(tiles(rect.bounds))
                if any(
                    rect.intersects(q.perimeter())
                    for i in owners
                    for q in groups[i // 160 * 10 + i % 40 // 4][i]
                ):
                    continue
                profiles[p.key] = [
                    p.centre.tolist(),
                    p.along.tolist(),
                    p.half,
                    p.radius,
                ]
                for i in owners:
                    groups[i // 160 * 10 + i % 40 // 4][i].append(p)
        print(len(profiles), "profiles", flush=True)
        for files in pool.map(apply, ((root, n, group) for n, group in groups.items())):
            manifest.update(files)
    (root / "manifest.json").write_text(json.dumps(manifest, separators=(",", ":")))
    missing = [k for rows in nodes.values() for k, *_ in rows if k not in profiles]
    report.write_text(json.dumps({"profiles": profiles, "unplaced": missing}))
    print(len(profiles), "hatched", len(missing), "unplaced")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("stage", type=Path)
    build(parser.parse_args().stage)
