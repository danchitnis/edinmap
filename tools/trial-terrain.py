"""Sample the local DTM once for both offline replay targets."""

from pathlib import Path

import numpy as np
import rasterio as rio
from rasterio.windows import from_bounds

dest = Path("tests/trial-terrain")
dest.mkdir(parents=True, exist_ok=True)
# Local coordinates, step in metres, and number of cells.
for name, x, z, step, count in [
    ("region", -7500, -7500, 25, 600),
    ("mile", 3800, -1950, 2, 512),
    ("dean", 1200, -2000, 2, 512),
    ("seat", 4500, -960, 2, 512),
]:
    a = np.zeros((count + 1, count + 1), dtype="<i2")
    for path in Path("data/edinburgh/inputs").glob("*_50CM_DTM_PHASE5.tif"):
        with rio.open(path) as src:
            xx = 322500 + x + np.arange(count + 1) * step
            yy = 672500 - z - np.arange(count + 1) * step
            cols = np.flatnonzero((xx >= src.bounds.left) & (xx < src.bounds.right))
            rows = np.flatnonzero((yy > src.bounds.bottom) & (yy <= src.bounds.top))
            if not len(cols) or not len(rows):
                continue
            window = from_bounds(
                xx[cols[0]] - step / 2,
                yy[rows[-1]] - step / 2,
                xx[cols[-1]] + step / 2,
                yy[rows[0]] + step / 2,
                src.transform,
            )
            data = src.read(
                1, window=window, out_shape=(len(rows), len(cols)), boundless=True
            )
            a[np.ix_(rows, cols)] = np.rint(np.clip(data, 0, 400) * 50)
    if not a.any():
        raise ValueError("Missing ground survey")
    a.tofile(dest / (name + ".bin"))
    print(name, a[count // 2, count // 2] / 50)
