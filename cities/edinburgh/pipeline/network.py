"""Build a coastal and inland water mask and individual railway centrelines."""

import gzip
import heapq
import json
from pathlib import Path

import numpy as np
import osmium
import shapely as sh
from estates import heights
from fetch import cache
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import distance_transform_edt, median_filter

survey = sh.box(310000, 665000, 335000, 680000)
extent = sh.box(310000, 665000, 335000, 681400)
output = Path("public/city/v1")


def ways():
    project = Transformer.from_crs(4326, 27700, always_xy=True)
    factory = osmium.geom.WKBFactory()
    for way in (
        osmium.FileProcessor(cache / "scotland.osm.pbf")
        .with_locations("flex_mem")
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.KeyFilter("natural", "railway", "waterway"))
    ):
        tags = way.tags
        if not (
            tags.get("natural") == "coastline"
            or tags.get("railway") == "rail"
            or tags.get("waterway") in ("river", "canal", "stream")
        ):
            continue
        if len(way.nodes) < 2 or not any(
            n.location.valid() and -3.5 < n.lon < -2.8 and 55.8 < n.lat < 56.1
            for n in way.nodes
        ):
            continue
        line = sh.transform(
            sh.from_wkb(factory.create_linestring(way)),
            project.transform,
            interleaved=False,
        )
        if extent.intersects(line):
            yield way.id, dict(tags), line


def water(coast, rivers):
    # Close both shorelines on the map boundary. The Forth channel seed
    # selects one face, leaving offshore islands as interior rings.
    shore = sh.union_all(coast).intersection(extent).union(extent.boundary)
    faces = sh.get_parts(sh.polygonize(sh.get_parts(shore)))
    (sea,) = [f for f in faces if f.contains(sh.Point(312500, 679500))]
    if not 95e6 < sea.area < 125e6:
        raise ValueError("Check the Forth coastline for missing or disconnected ways")
    with (cache / "street-features.jsonl").open() as source:
        for row in source:
            _, tags, wkb = json.loads(row)
            if wkb and isinstance(tags, dict) and tags.get("natural") == "water":
                rivers.append(sh.from_wkb(wkb))
    mask = rasterize(
        [(g, 128) for g in rivers] + [(sea, 255)],
        out_shape=(4100, 6250),
        transform=from_origin(310000, 681400, 4, 4),
        dtype="uint8",
    )
    # North Queensferry, beyond the last survey row. Give the mapped
    # shore a rising bank for the bridge landings, never used for Measure.
    north = mask[:350, :1200]
    land = north == 0
    distance = distance_transform_edt(north != 255) * 4
    rows, cols = np.indices(north.shape)
    east, northing = 310002 + 4 * cols, 681398 - 4 * rows
    bank = np.minimum(52, distance * 0.15)
    # Taper the three estimated abutments into the bank and down to sea level.
    for x, y, h in [(312402, 681017, 43), (312591, 680786, 42), (313234, 680545, 49)]:
        radius = np.hypot(east - x, northing - y)
        grade = h - np.maximum(radius - 18, 0) * 0.32
        bank = np.maximum(bank, np.minimum(grade, distance * 0.62))
    north[land] = np.rint(bank[land]).astype("uint8")
    # Limit the depth tint to a narrow coastal band. This is distance to
    # shore, not bathymetry. Process in strips to cap peak memory.
    for i in range(0, 2250, 250):
        lo, hi = max(0, i - 32), i + 282
        near = mask[lo:hi] >= 208
        dist = distance_transform_edt(near)[i - lo : i - lo + 250]
        row = mask[i : i + 250]
        wet = row == 255
        row[wet] = 208 + np.minimum(47, dist[wet] * 1.8).astype("uint8")
    (output / "water.dat").write_bytes(gzip.compress(mask.tobytes(), mtime=0))


def limit_grades(sections):
    """Share heights at switches and keep tracks below spurious road-deck returns."""
    neighbours = {}
    level = {}
    for _, path in sections:
        previous = None
        for x, z, h in path:
            node = (x, z)
            neighbours.setdefault(node, [])
            level[node] = min(level.get(node, h), h)
            if previous is not None:
                # Horizontal coordinates are decimetres. Permit a 5.5% grade
                # as an upper bound, including steep industrial sidings.
                rise = 0.0055 * np.hypot(x - previous[0], z - previous[1])
                neighbours[previous].append((node, rise))
                neighbours[node].append((previous, rise))
            previous = node
    # A multi-source shortest path propagates the grade limit along the
    # rails only. Nearby, unconnected tracks can sit at different heights.
    queue = [(h, node) for node, h in level.items()]
    heapq.heapify(queue)
    while queue:
        h, node = heapq.heappop(queue)
        if level[node] < h:
            continue
        for other, rise in neighbours[node]:
            if level[other] > h + rise:
                level[other] = h + rise
                heapq.heappush(queue, (h + rise, other))
    for _, path in sections:
        path[:, 2] = [round(level[x, z] * 100) for x, z, _ in path]


def tracks(lines):
    # Sample in one batch so each 1 km survey square is read only once.
    paths = [sh.get_coordinates(sh.segmentize(g, 3)) for g, _ in lines]
    xy = np.concatenate(paths)
    ground = heights(*xy.T)
    # Both track ways meet the same deck at the south end of the Forth
    # Bridge. The ground grid under the western track falls away here.
    ground[np.hypot(xy[:, 0] - 313800.5, xy[:, 1] - 678250.5) < 3] = 50.5
    sections = []
    offset = 0
    for points, (_, bridge) in zip(paths, lines):
        h = ground[offset : offset + len(points)]
        offset += len(points)
        if not np.isfinite(h).any():
            continue
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))]
        valid = np.isfinite(h)
        if bridge:
            valid[1:-1] = False
            if not valid.any():
                continue
        y = np.interp(s, s[valid], h[valid])
        if not bridge:
            y = median_filter(y, size=5, mode="nearest")
        coords = np.rint((points - [322500, 672500]) * [10, -10])
        sections.append((int(bridge), np.column_stack((coords, y))))
    limit_grades(sections)
    result = [[flag, *path.ravel().astype(int).tolist()] for flag, path in sections]
    (output / "tracks.dat").write_bytes(
        gzip.compress(json.dumps(result, separators=(",", ":")).encode(), mtime=0)
    )
    print(len(result), "railway sections")


def generate(features):
    coast, rivers, lines = [], [], []
    for identifier, tags, line in features:
        if tags.get("natural") == "coastline":
            coast.append(line)
        if tags.get("tunnel", "no") != "no" or tags.get("location") == "underground":
            continue
        if tags.get("railway") == "rail" and identifier not in (4074164, 312411250):
            for g in sh.get_parts(line.intersection(survey)):
                if g.length > 0.1:
                    lines.append((g, tags.get("bridge", "no") != "no"))
        radius = {"river": 5, "canal": 5, "stream": 1.6}.get(tags.get("waterway"))
        if radius:
            rivers.append(line.buffer(radius, quad_segs=3))
    water(coast, rivers)
    tracks(lines)


if __name__ == "__main__":
    generate(ways())
