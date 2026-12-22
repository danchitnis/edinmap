"""Read just the parts of the ground, surface and point surveys under each object."""

import json
import math
from functools import lru_cache
from pathlib import Path

import laspy
import numpy as np
import rasterio
from fetch import cache, tiles
from rasterio.windows import Window


# Store x and z in the renderer's local frame. Heights are absolute metres.
def index(file):
    path = Path(file)
    base = cache / "points-v1" / path.stem
    base.parent.mkdir(exist_ok=True)
    offsets = base.with_suffix(".npz")
    data = base.with_suffix(".npy")
    if (
        offsets.exists()
        and data.exists()
        and offsets.stat().st_mtime_ns > path.stat().st_mtime_ns
    ):
        return
    left = 300000 + int(path.name[2:4]) * 1000
    north = 601000 + int(path.name[4:6]) * 1000
    points = []
    ground = []
    with laspy.open(path) as reader:
        h = reader.header
        crs = h.parse_crs()
        if (
            (crs and crs.to_epsg() != 27700)
            or not h.point_count
            or not (
                left - 0.1 <= h.mins[0] <= h.maxs[0] <= left + 1000.1
                and north - 1000.1 <= h.mins[1] <= h.maxs[1] <= north + 0.1
            )
        ):
            raise ValueError(f"Unexpected survey header {path}")
        for chunk in reader.chunk_iterator(500000):
            xyz = np.column_stack(
                (chunk.x - 322500, 672500 - np.asarray(chunk.y), chunk.z)
            ).astype("f4")
            cls = np.asarray(chunk.classification)
            # Skip ground, noise, withheld returns and shots that pierced a crown.
            valid = (np.asarray(chunk.withheld) == 0) & np.isfinite(xyz).all(axis=1)
            ground.append(xyz[valid & (cls == 2)][::1024])
            points.append(
                xyz[valid & (cls == 1) & (np.asarray(chunk.number_of_returns) == 1)]
            )
    pts = np.concatenate(points)
    ix = np.clip(((pts[:, 0] - (left - 322500)) / 10).astype(int), 0, 99)
    iz = np.clip(((pts[:, 1] + (north - 672500)) / 10).astype(int), 0, 99)
    keys = iz * 100 + ix
    starts = np.r_[0, np.bincount(keys, minlength=10000).cumsum()]
    with base.with_suffix(".tmp").open("wb") as f:
        np.save(f, pts[keys.argsort(kind="stable")])
    base.with_suffix(".tmp").replace(data)
    with base.with_suffix(".tmp").open("wb") as f:
        np.savez(f, starts=starts, ground=np.concatenate(ground))
    base.with_suffix(".tmp").replace(offsets)


@lru_cache(24)
def raster(col, row, layer):
    name = tiles[row * 5 + col]
    f = rasterio.open(cache / f"{name}_50CM_{layer}_PHASE5.tif")
    if (
        f.shape != (10000, 10000)
        or (f.crs and f.crs.to_epsg() != 27700)
        or not np.allclose(
            tuple(f.transform)[:6],
            (0.5, 0, 310000 + 5000 * col, 0, -0.5, 680000 - 5000 * row),
            rtol=0,
            atol=0.001,
        )
    ):
        raise ValueError(f"Unexpected {name} georeferencing")
    return f


@lru_cache(12)
def square(i, j, layer):
    return raster(i // 5, j // 5, layer).read(
        1, window=Window(i % 5 * 2000, j % 5 * 2000, 2000, 2000)
    )


@lru_cache(16)
def cloud(i, j):
    name = f"NT{i + 10:02}{79 - j:02}_4PPM_LAS_PHASE5.laz"
    if name not in catalogue():
        return None
    path = cache / name
    if not path.exists() or path.stat().st_size != catalogue()[name]:
        raise ValueError(f"Missing or incomplete survey input {name}")
    index(path)
    base = cache / "points-v1" / path.stem
    with np.load(base.with_suffix(".npz")) as f:
        ground = f["ground"]
        if len(ground) > 20:
            x, z, y = ground.T
            ref = square(i, j, "DTM")[
                np.clip(((z + 7500 - j * 1000) * 2).astype(int), 0, 1999),
                np.clip(((x + 12500 - i * 1000) * 2).astype(int), 0, 1999),
            ]
            valid = (ref > -100) & np.isfinite(ref)
            if valid.sum() > 20 and np.median(abs(ref[valid] - y[valid])) > 0.6:
                raise ValueError(f"Ground check failed for {name}")
        return np.load(base.with_suffix(".npy"), mmap_mode="r"), f["starts"]


@lru_cache(1)
def catalogue():
    return json.loads((cache / "survey.json").read_text())


def windows(bounds):
    a, b, c, d = bounds
    for j in range(
        max(0, math.floor((b + 7500) / 1000)), min(15, math.ceil((d + 7500) / 1000))
    ):
        for i in range(
            max(0, math.floor((a + 12500) / 1000)),
            min(25, math.ceil((c + 12500) / 1000)),
        ):
            yield i, j, i * 1000 - 12500, j * 1000 - 7500


def samples(bounds, raw):
    a, b, c, d = bounds
    batches = []
    for i, j, x, z in windows(bounds):
        step = 10 if raw else 0.5
        l, t = max(0, math.floor((a - x) / step)), max(0, math.floor((b - z) / step))
        r, u = (
            min(int(1000 / step), math.ceil((c - x) / step)),
            min(int(1000 / step), math.ceil((d - z) / step)),
        )
        if raw:
            block = cloud(i, j)
            if block is None:
                continue
            pts, offset = block
            for k in range(t * 100, u * 100, 100):
                batches.append(pts[offset[k + l] : offset[k + r]])
        else:
            values = square(i, j, "DSM")[t:u, l:r]
            rows, cols = np.indices(values.shape)
            batches.append(
                np.column_stack(
                    (
                        x + 0.25 + (l + cols.ravel()) * 0.5,
                        z + 0.25 + (t + rows.ravel()) * 0.5,
                        values.ravel(),
                    )
                )
            )
    return np.concatenate(batches) if batches else np.empty((0, 3))


if __name__ == "__main__":
    import sys

    for path in sys.argv[1:]:
        index(path)
