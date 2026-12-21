"""Bake a soft daylight estimate from the bare ground and surveyed skyline."""

import numpy as np
from scipy import ndimage


def sunlight(ground, roof):
    # Afternoon sun from the south-west. Exclude low objects such as parked cars.
    shade = np.zeros(ground.shape, dtype="float32")
    for distance in (1, 2, 3, 4, 6, 8, 11, 15, 20, 26, 34, 45):
        dz = round(distance * 0.72)
        block = roof[dz:, :-distance] - ground[:-dz, distance:]
        shadow = block > distance * 1.05 + 1.8
        np.maximum(shade[:-dz, distance:], shadow, out=shade[:-dz, distance:])
    shade[ground < -100] = 0
    return (ndimage.gaussian_filter(shade, 0.86) * 6).round().astype("uint8")
