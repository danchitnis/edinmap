"""Local street profiles in Dean Village, using surveyed ground and council boundaries."""

import gzip
import json
from pathlib import Path

import numpy as np
import shapely as sh
from adopted import features, source
from estates import heights
from fetch import cache
from scipy.ndimage import gaussian_filter1d, median_filter

west, north = 323740, 674100
step = 0.5
cols, rows = 1221, 741
extent = sh.box(west, north - 370, west + 610, north)
# Keep the parallel routes independent on the two sides of the retaining wall.
routes = [
    ("Belford Road", [21240295, 23033142], 5.0),
    ("Bell's Brae", [23094541, 468756370], 2.8),
    ("Dean Path", [23094497], 3.2),
    ("Dean Path", [23102570], 2.5),
    ("Hawthornbank Lane", [412714341, 23094453, 23094441], 2.0),
    ("Miller Row", [37137643, 26922248, 5057838], 1.55),
    ("West Mill Lane", [36893802], 1.8),
    ("Queensferry Street", [5654955, 1355573365], 5),
]


def way_shapes():
    ids = {i for _, ways, _ in routes for i in ways} | {1009344401}
    shapes = {}
    with (cache / "street-features.jsonl").open() as f:
        for line in f:
            i, t, wkb = json.loads(line)
            if i in ids and wkb and isinstance(t, dict):
                shapes[i] = sh.from_wkb(wkb)
    return shapes


def profile(line):
    # Narrow cross sections avoid picking up the high side of a retaining wall.
    s = np.linspace(0, line.length, 1 + int(np.ceil(line.length)))
    xy = sh.get_coordinates(sh.line_interpolate_point(line, s))
    tangent = np.gradient(xy, axis=0)
    normal = (
        tangent[:, ::-1]
        * [-1, 1]
        / np.maximum(0.01, np.linalg.norm(tangent, axis=1)[:, None])
    )
    samples = (
        xy[:, None, :] + normal[:, None, :] * np.arange(-0.75, 1, 0.25)[None, :, None]
    )
    h = np.nanmedian(heights(samples[:, :, 0], samples[:, :, 1]), axis=1)
    if not np.isfinite(h).all():
        raise ValueError("Missing Dean Village ground samples")
    clean = median_filter(h, size=5, mode="nearest")
    return s, gaussian_filter1d(clean, 1.7, mode="nearest")


def encode(grid):
    indices = np.flatnonzero(grid)
    return [
        [int(group[0]), *grid.ravel()[group].tolist()]
        for group in np.split(indices, np.flatnonzero(np.diff(indices) > 1) + 1)
        if len(group)
    ]


def retaining_walls(shapes):
    # The wall tops follow the upper pavement. Sampling directly on the
    # mapped wall instead alternates between the two street levels.
    upper = sh.line_merge(sh.MultiLineString([shapes[21240295], shapes[23033142]]))
    sections, levels = profile(upper)
    result = []
    with (cache / "outline.jsonl").open() as f:
        for line in f:
            kind, i, _, wkb = json.loads(line)
            if kind != "wall" or i not in (813434219, 326523166, 920265139):
                continue
            wall = sh.from_wkb(wkb).segmentize(5)
            xy = sh.get_coordinates(wall)
            station = sh.line_locate_point(upper, sh.points(xy))
            z = np.interp(station, sections, levels) + 0.10
            result.extend(
                np.rint(np.c_[xy[:, 0] - 322500, 672500 - xy[:, 1], z] * 10)
                .astype(int)
                .tolist()
            )
    return result


def generate():
    shapes = way_shapes()
    polygons = []
    names = {name for name, _, _ in routes}
    for a, rings in features(source):
        name = a["primary_ns"]
        if name not in names or a["type"] not in ("Footway", "Carriageway"):
            continue
        boundary = sh.symmetric_difference_all(
            [sh.make_valid(sh.Polygon(r)) for r in rings]
        )
        for g in sh.get_parts(boundary.intersection(extent)):
            if g.geom_type != "Polygon" or g.area < 0.4:
                continue
            foot = a["type"] == "Footway"
            polygons.append((name, g, foot))
    x = west + np.arange(cols) * step
    y = north - np.arange(rows) * step
    X, Y = np.meshgrid(x, y)
    total = np.zeros_like(X)
    weight = np.zeros_like(X)
    blend = np.zeros_like(X)
    confirmed = np.zeros_like(X, dtype=bool)
    for name, ids, radius in routes:
        lines = sh.line_merge(sh.MultiLineString([shapes[i] for i in ids]))
        for line in sh.get_parts(lines):
            sections, levels = profile(line)
            near = line.buffer(radius + 4)
            permitted = sh.union_all(
                [g for n, g, _ in polygons if n == name and near.intersects(g)]
            ).intersection(near)
            road = sh.union_all(
                [g for n, g, foot in polygons if n == name and not foot]
            )
            area = permitted.union(line.buffer(radius))
            if name == "Belford Road":
                confirmed |= sh.contains_xy(road.intersection(line.buffer(3.6)), X, Y)
            mask = sh.contains_xy(area.buffer(1.6), X, Y)
            pts = sh.points(X[mask], Y[mask])
            dist = sh.distance(line, pts)
            position = sh.line_locate_point(line, pts)
            z = np.interp(position, sections, levels)
            fade = np.clip(1 - sh.distance(area, pts) / 1.6, 0, 1)
            # A small kerb rise, feathered over the half-metre grid.
            if not road.is_empty:
                z += (
                    0.10
                    * np.clip(sh.distance(road, pts) / 0.6, 0, 1)
                    * sh.contains(permitted, pts)
                )
            # Give the centreline and the council outline precedence over
            # the feathered edge of a neighbouring road at a different level.
            w = fade**2 / (1 + dist**2)
            total[mask] += z * w
            weight[mask] += w
            blend[mask] = np.maximum(blend[mask], fade)
    target = total / np.maximum(weight, 1e-9)
    # Smoothly end at the local patch boundary. Leave the ravine intact
    # under Dean Bridge. Its carriageway has a separate deck mesh.
    edge = np.minimum(
        np.minimum(X - west, west + 610 - X), np.minimum(north - Y, Y - north + 370)
    )
    blend *= np.clip(edge / 6, 0, 1)
    # The ground raster includes the smaller Dean Path bridge as a dam.
    # Continue the channel between open water observations on either side.
    u = (X - 324113.33) * 0.905 + (673929.37 - Y) * 0.426
    v = (X - 324113.33) * 0.426 - (673929.37 - Y) * 0.905
    cut = np.clip(np.minimum(u - 1, 19 - u) / 2.2, 0, 1) * np.clip(
        (10 - np.abs(v)) / 3, 0, 1
    )
    target = np.where(cut > 0, 26.0 + 0.025 * v, target)
    blend = np.where(cut > 0, cut, blend)
    # Belford Bridge crosses both the river and the riverside walkway.
    # Carry the measured bank and channel levels through the embankment.
    u = (323822.62 - X) * 0.972 + (673780.19 - Y) * 0.237
    v = (323822.62 - X) * 0.237 - (673780.19 - Y) * 0.972
    # Set the solid abutments just below the masonry top. Survey noise
    # otherwise pokes through the surface at the ends of the arch.
    apron = np.clip(np.minimum(u, 51.77 - u) / 1.5, 0, 1) * np.clip(
        6.3 - np.abs(v), 0, 1
    )
    target = np.where(
        apron > 0, np.interp(u, [0, 28, 52], [46.05, 46.35, 46.15]), target
    )
    blend = np.where(apron > 0, apron, blend)
    arch = np.clip(np.minimum(u - 19, 44 - u) / 2, 0, 1) * np.clip(
        (10 - np.abs(v)) / 3, 0, 1
    )
    bank = np.interp(u, [19, 24, 34, 38, 44], [34.4, 31.4, 31.4, 34.2, 34.5])
    # A low sample at the outer west kerb would block the last step.
    exit_blend = (
        np.clip((56 - u) / 2, 0, 1)
        * np.clip(u - 50, 0, 1)
        * np.clip(6.2 - np.abs(v), 0, 1)
    )
    target = np.where(exit_blend > 0, 46.60 + 0.10 * (np.abs(v) > 3.9), target)
    blend = np.where(exit_blend > 0, exit_blend, blend)
    confirmed |= exit_blend > 0
    target = np.where(arch > 0, bank, target)
    blend = np.where(arch > 0, arch, blend)
    # OSM 1009344401 is the metal walkway UNDER Belford Road. The raw
    # surface here alternates between the deck and tree crowns (42–57 m).
    # The two exposed path ends are both near 34.6 m.
    walkway = shapes[1009344401]
    mask = sh.contains_xy(walkway.buffer(2.1), X, Y)
    pts = sh.points(X[mask], Y[mask])
    fade = np.clip((2.1 - sh.distance(walkway, pts)) / 0.9, 0, 1)
    target[mask] = target[mask] * (1 - fade) + 34.3 * fade
    blend[mask] = np.maximum(blend[mask], fade)
    confirmed[mask] = True
    path = sh.get_coordinates(walkway.segmentize(5))
    active = blend > 0.005
    raw = heights(X[active], Y[active])
    # Keep genuine drops outside the street, including the riverbank and
    # the narrow gap between Bell's Brae and Belford Road.
    blend[active] *= np.where(
        (cut[active] > 0)
        | (arch[active] > 0)
        | (apron[active] > 0)
        | confirmed[active],
        1,
        np.clip((2.0 - np.abs(target[active] - raw)) / 1.1, 0, 1),
    )
    packed = (np.rint(target * 100).astype("int32") << 7) + np.rint(blend * 100).astype(
        "int32"
    )
    packed[(packed & 127) == 0] = 0
    payload = {
        "x": west - 322500,
        "z": 672500 - north,
        "cols": cols,
        "rows": rows,
        "step": step,
        "runs": encode(packed),
        "walls": retaining_walls(shapes),
        "walkway": np.rint((path - [322500, 672500]) * [10, -10]).astype(int).tolist(),
    }
    dest = Path("public/city/v1/dean.dat")
    dest.write_bytes(
        gzip.compress(json.dumps(payload, separators=(",", ":")).encode(), mtime=0)
    )
    print(
        "Dean Village",
        len(polygons),
        "surface polygons,",
        np.count_nonzero(packed),
        "grade samples",
    )


if __name__ == "__main__":
    generate()
