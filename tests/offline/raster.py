"""Synthetic RGB tiles with the dimensions and layout expected by the web worker."""
from pathlib import Path
import numpy as np
import rasterio
from rasterio.transform import from_origin

target = Path("build/checks/offline/TCI.tif")
target.parent.mkdir(parents=True, exist_ok=True)
with rasterio.open(
    target, "w", driver="GTiff", width=10980, height=10980,
    count=3, dtype="uint8", tiled=True, blockxsize=1024, blockysize=1024,
    compress="DEFLATE", transform=from_origin(399960, 6300000, 10, 10),
) as dst:
    for (row, col), window in dst.block_windows(1):
        data = np.empty((3, int(window.height), int(window.width)), dtype="uint8")
        data[:] = np.array([90 + col, 125 + row, 105])[:, None, None]
        dst.write(data, window=window)
