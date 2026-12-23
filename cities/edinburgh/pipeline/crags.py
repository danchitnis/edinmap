"""Bake the exposed flanks of Castle Rock from the Phase 5 ground grid."""

import json
from pathlib import Path

import numpy as np
from estates import heights

# Each section runs from just inside the defences to the foot of the
# exposed rock. Follow the bends of the walls and stop short of the roads.
# Local metres east and south. Continue round the west to the north face.
SECTIONS = [
    (2723, -956, 2733, -950),
    (2714, -944, 2732, -939),
    (2712, -931, 2729, -914),
    (2711, -923, 2718, -895),
    (2691, -922, 2698, -890),
    (2660, -922, 2663, -884),
    (2643, -923, 2636, -888),
    (2619, -929, 2615, -890),
    (2587, -926, 2586, -899),
    (2568, -933, 2550, -913),
    (2544, -965, 2506, -933),
    (2526, -983, 2489, -967),
    (2527, -1024, 2470, -1020),
    (2528, -1050, 2487, -1076),
    (2540, -1062, 2528, -1106),
    (2570, -1070, 2565, -1103),
    (2610, -1054, 2612, -1091),
    (2649, -1046, 2657, -1085),
]


def profiles():
    out = []
    for a, b in zip(SECTIONS, SECTIONS[1:]):
        delta = (np.array(b) - a).reshape(2, 2)
        steps = int(np.ceil(np.linalg.norm(delta, axis=1).max() / 6))
        for row in np.linspace(a, b, steps, endpoint=False):
            out.append(row.round().astype(int).tolist())
    out.append(list(SECTIONS[-1]))
    lines = np.array(out).reshape(-1, 2, 2)
    x, z = np.linspace(lines[:, 0], lines[:, 1], 11).T
    grid = heights(322500 + x, 672500 - z)
    if not np.all((grid > 40) & (grid < 140)):
        raise ValueError("Missing or invalid Castle Rock samples")
    return np.column_stack((out, grid.round().astype(int))).tolist()


if __name__ == "__main__":
    rows = ",\n".join("  " + json.dumps(row) for row in profiles())
    Path(__file__).parents[1].joinpath("crags.json").write_text("[\n" + rows + "\n]\n")
