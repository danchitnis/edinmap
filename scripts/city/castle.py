"""Fit the castle approaches to the Scottish Government DTM and OSM ways."""

import gzip
import json
from pathlib import Path

import numpy as np
import shapely as sh
from estates import heights
from fetch import cache


def generate():
    stairs = [
        304973514,
        304973506,
        304973507,
        304973508,
        304973509,
        304973512,
        304973511,
        304973510,
    ]
    ids = {
        4301293,
        290611921,
        290611927,
        204976576,
        204976575,
        23971310,
        23971309,
        23971359,
        *stairs,
    }
    paths = {}
    with (cache / "street-features.jsonl").open() as source:
        for line in source:
            i, _, geom = json.loads(line)
            if i in ids:
                paths[i] = sh.from_wkb(geom).simplify(0.12)
    if paths.keys() != ids:
        raise ValueError(f"Missing castle ways {ids - paths.keys()}")

    # Sample open ground, including the thresholds. Interpolate between them
    # under the vaults and across the ditch where airborne returns are ambiguous.
    def route(i, width):
        line = paths[i]
        if i in (204976575, 290611927, 23971359, 23971309):
            line = line.segmentize(4)
        xy = sh.get_coordinates(line)
        coords = (xy - [322500, 672500]) * [1, -1]
        y = heights(*xy.T)
        return np.c_[coords, y, np.full(len(y), width / 2)]

    bridge = route(4301293, 4.4)[[0, -1]]
    outer = route(290611921, 3.4)[[0, -1]]
    lower = route(290611927, 4.4)
    inner = route(204976576, 3.2)[[0, -1]]
    upper = route(204976575, 4)
    approach = route(23971310, 2)
    # The Royal Route gives a total of 70 risers. Distribute them over
    # mapped flights by run, with level landings and equal rise.
    flights = [38, 0, 12, 0, 14, 0, 6, 0]
    climb = []
    base = approach[-1, 2]
    crest = route(stairs[-1], 2)[-1, 2]
    rise = (crest - base) / sum(flights)
    for i, n in zip(stairs, flights, strict=True):
        line = paths[i]
        count = n or len(line.coords) - 1
        xy = (
            sh.get_coordinates(
                sh.line_interpolate_point(line, np.linspace(0, line.length, n + 1))
            )
            if n
            else sh.get_coordinates(line)
        )
        climb.extend(
            np.c_[
                (xy[1:] - [322500, 672500]) * [1, -1],
                base + np.linspace(0, n, count + 1)[1:] * rise,
                np.full(count, 1.0),
            ]
        )
        base += n * rise
    # The last turn opens into Crown Square. Continue inside its mapped
    # perimeter to give the two narrow entrances a short run-out.
    upper[-1, 3] = 1.15
    upper = np.vstack([upper, [2686, -953, 131, 1.35]])
    walk = route(23971359, 2)
    walk = np.vstack([walk, [2658, -954, 131.8, 1]])
    main = np.vstack([bridge, outer[1:], lower[1:], inner[1:], upper[1:]])
    # The DSM spike on the route at Foog's Gate fixes the lintel station.
    line = paths[204976575]
    xy = sh.get_coordinates(
        sh.line_interpolate_point(line, np.arange(0, line.length, 0.2))
    )
    x, z = ((xy - [322500, 672500]) * [1, -1]).T
    surface = heights(*xy.T, "DSM")
    gate = (abs(x - 2633) < 2) & (abs(z + 975.6) < 2) & (surface > 134)
    if not gate.any():
        raise ValueError("No Foog's Gate roof return")
    foog = np.median(np.c_[x, z, heights(*xy.T), surface][gate], axis=0)

    result = {
        "portcullis": len(bridge) + len(outer) + len(lower) - 3,
        "road": main,
        "stairs": np.vstack([approach, climb]),
        "chapel": route(23971309, 2.3),
        "square": walk,
        "foog": foog,
    }
    payload = json.dumps(
        {k: np.asarray(v).round(2).tolist() for k, v in result.items()},
        separators=(",", ":"),
        allow_nan=False,
    )
    Path("public/city/v1/castle.dat").write_bytes(
        gzip.compress(payload.encode(), mtime=0)
    )
    print("Edinburgh Castle", len(main), "road stations, Foog’s Gate", foog)


if __name__ == "__main__":
    generate()
