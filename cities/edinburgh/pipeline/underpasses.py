"""Audit mapped grade separations and fit lower routes from flanking DTM samples."""

import argparse
import csv
import gzip
import json
from collections import Counter
from pathlib import Path

import numpy as np
import shapely as sh
from estates import heights
from fetch import cache
from streets import features

root = Path("public/city/v1")
out = Path(__file__).resolve().parents[1] / "survey" / "underpasses.json"


def local(g):
    return sh.transform(g, lambda a: (a - [322500, 672500]) * [1, -1])


def lines():
    below = []
    above = []
    for row in (cache / "street-features.jsonl").open():
        oid, t, w = json.loads(row)
        if (
            not w
            or not isinstance(t, dict)
            or "highway" not in t
            or t.get("indoor") == "yes"
        ):
            continue
        g = sh.from_wkb(w)
        if g.geom_type != "LineString" or g.length < 0.3:
            continue
        geometry = next(features(t, g), None)
        if not geometry or geometry[0] not in ("road", "walk"):
            continue
        path = local(g)
        name = t.get("name", "")
        if t.get("bridge") not in (None, "no"):
            above.append((oid, name, path, geometry[2] / 2, False))
        elif not t.get("tunnel"):
            below.append((oid, name, path, geometry[2] / 2, geometry[0] == "road"))
    with gzip.open(root / "tracks.dat") as f:
        for j, row in enumerate(json.load(f)):
            a = np.array(row[1:]).reshape(-1, 3)
            path = sh.LineString(a[:, :2] * 0.1)
            if row[0]:
                above.append((-(j + 1), "rail", path, 1.86, True))
            else:
                below.append((-(j + 1), "rail", path, 1.86, False))
    return below, above


def tangent(line, p):
    s = line.project(p)
    a, b = [np.array(line.interpolate(k).coords[0]) for k in [max(0, s - 4), s + 4]]
    d = b - a
    return d / max(0.01, np.linalg.norm(d))


# A DTM can contain a whole flyover, including its adjoining carriageway.
# Walk along the lower way rather than projecting a straight line through a
# bend. Continue the end tangents at OSM splits for the bank search only.
radius = 65


def corridor(line, pos):
    t = line.project(sh.Point(pos)) + np.arange(-radius, radius + 1)
    points = sh.get_coordinates(
        sh.line_interpolate_point(line, np.clip(t, 0, line.length))
    )
    for offset, end in ((np.minimum(t, 0), 0), (np.maximum(t - line.length, 0), -1)):
        points += offset[:, None] * tangent(line, sh.Point(line.coords[end]))
    return points


def banks(points, heights, top, width, motor, limits):
    """Find two supported low approaches, allowing asymmetric multi-span decks."""
    # Median of three metres rejects narrow parapets and isolated low returns.
    h = np.median(np.lib.stride_tricks.sliding_window_view(heights, 3), axis=1)
    centre = radius - 1
    offsets = np.arange(4, centre - 2)
    left, right = h[centre - offsets], h[centre + offsets]
    # Penalise distant anchors. A real hill must not be mistaken for a deck.
    grade = 0.12 if motor else 0.18
    run = offsets[:, None] + offsets
    rise = right - left[:, None]
    score = left[:, None] + right + grade * run
    ok = (np.abs(rise) <= grade * run) & (np.maximum(left[:, None], right) < top - 2)
    if not ok.any():
        return
    i, j = np.unravel_index(np.argmin(np.where(ok, score, np.inf)), ok.shape)
    slope = rise[i, j] / run[i, j]
    mid = left[i] + slope * offsets[i]
    residual = h - mid - slope * np.arange(-centre, centre + 1)
    if np.max(residual[centre - 4 : centre + 5]) < 0.45 and (
        not motor or top - mid < 3
    ):
        return
    # Extend to sound pavement beyond the last contaminated sample on each
    # side. A small gap between parallel decks is not a reliable approach.
    ends = []
    for sign, anchor in ((-1, offsets[i]), (1, offsets[j])):
        end = anchor
        for k in range(anchor, centre - 5):
            window = residual[centre + sign * np.arange(k, k + 6)]
            if np.all(np.abs(window) < 0.55):
                end = k + 3
                break
            if abs(window[0]) > 1.25 and k > anchor + 10:
                break
        # A second deck can fall just beyond an apparently good verge.
        # Include neighbouring raised runs with a matching far shoulder.
        side = residual[centre + sign * np.arange(centre)]
        high = np.flatnonzero(side[: min(centre, end + 25)] > 1.5)
        if len(high):
            for k in range(high[-1] + 1, centre - 4):
                if np.all(np.abs(side[k : k + 4]) < 0.85):
                    end = max(end, k + 2)
                    break
        ends.append(max(end + (4 if motor else 1), 12 if motor else 7))
    # The extrapolated samples can locate a shoulder beyond a way
    # split, but must not cut through the next block along that tangent.
    a, b = [
        min(radius, n, int(limit) + 4) for n, limit in zip(ends, limits, strict=True)
    ]
    if a + b < 5:
        return
    return mid, slope, list(segments(points, -a, b, mid, slope, width))


def segments(points, start, stop, mid, slope, width):
    """Fit overlapping chords instead of widening a straight trench around bends."""
    path = points[radius + start : radius + stop + 1]
    delta = path[-1] - path[0]
    length = np.linalg.norm(delta)
    if length < 0.1:
        return
    axis = delta / length
    bend = np.max(np.abs((path - path[0]) @ [-axis[1], axis[0]]))
    if stop - start > 6 and (bend > 1.5 or length < (stop - start) * 0.92):
        split = (start + stop) // 2
        yield from segments(points, start, split, mid, slope, width)
        yield from segments(points, split, stop, mid, slope, width)
        return
    yield (
        (path[0] + path[-1]) / 2,
        axis,
        mid + slope * (start + stop) / 2,
        slope * (stop - start) / length,
        length / 2,
        width + bend,
    )


def scan(report, check=False):
    below, above = lines()
    deck = {i: g for i, _, g, _, _ in above}
    tree = sh.STRtree([r[2] for r in below])
    print(len(above), "upper ways", len(below), "lower ways")
    samples = []
    jobs = []
    for uid, upper, bridge, r, rail in above:
        for k in sorted(tree.query(bridge, predicate="intersects")):
            oid, name, way, width, motor = below[k]
            if oid < 0 and rail:
                continue
            for p in sh.get_parts(way.intersection(bridge)):
                if p.geom_type != "Point" or not (
                    -12500 < p.x < 12500 and -7500 < p.y < 7500
                ):
                    continue
                d = tangent(way, p)
                axis = tangent(bridge, p)
                angle = abs(d[0] * axis[1] - d[1] * axis[0])
                dist = min(32, ((r + 5) if rail else (r + 4.5)) / max(0.35, angle))
                pos = np.array([p.x, p.y])
                # Sample both verges as well as the centre. A cluster of parallel rails
                # may have a different OSM ID per track through one abutment.
                s = np.linspace(-dist - 5, dist + 5, 61)
                samples.append(
                    pos
                    + s[:, None] * d
                    + np.array([-d[1], d[0]])
                    * np.array([[-0.45], [0], [0.45]])[:, None]
                )
                jobs.append(
                    (
                        uid,
                        upper,
                        oid,
                        name,
                        pos,
                        d,
                        axis,
                        angle,
                        width,
                        motor,
                        rail,
                        dist,
                        s,
                    )
                )
    coords = np.array(samples)
    dtm = heights(322500 + coords[..., 0], 672500 - coords[..., 1])
    dsm = heights(322500 + coords[:, 1, 30, 0], 672500 - coords[:, 1, 30, 1], "DSM")
    with gzip.open(root / "tracks.dat") as src:
        tracks = json.load(src)
    ways = {i: g for i, _, g, _, _ in below}
    routes = np.array([corridor(ways[j[2]], j[4]) for j in jobs])
    levels = heights(322500 + routes[..., 0], 672500 - routes[..., 1])
    result = []
    landings = []
    approaches = []
    rows = []
    dedicated = (
        "North Bridge",
        "Waverley Bridge",
        "North Ramp",
        "South Ramp",
        "Dean Bridge",
        "George IV Bridge",
        "South Bridge",
        "Waterloo Place",
        "Belford Bridge",
        "St Bernard's Bridge",
    )
    for meta, values, top, points, profile in zip(
        jobs, dtm, dsm, routes, levels, strict=True
    ):
        uid, upper, oid, name, pos, d, axis, angle, width, motor, rail, dist, s = meta
        h = np.median(values, axis=0)
        a, b = np.median(h[:6]), np.median(h[-6:])
        slope = (b - a) / (s[-3] - s[2])
        mid = (a + b) * 0.5
        rise = np.max(h - mid - s * slope)
        # Exclude existing engineered arches and decks. Fit North Bridge's
        # lower Market Street independently of the station track bed.
        if oid < 0:
            path = np.array(tracks[-oid - 1][1:]).reshape(-1, 3)
            at = np.argmin(np.linalg.norm(path[:, :2] / 10 - pos, axis=1))
            mid = path[at, 2] / 100
            end = min(at + 3, len(path) - 1)
            start = max(0, at - 3)
            slope = (path[end, 2] - path[start, 2]) / max(
                1, 10 * np.linalg.norm(path[end, :2] - path[start, :2])
            )
            rise = np.max(h - mid - s * slope)
        location = sh.Point(pos)
        crossing = deck[uid].project(location)
        junction = not rail and min(crossing, deck[uid].length - crossing) < 0.6
        if not np.isfinite(h).all() or not np.isfinite(top):
            status = "no survey"
        elif angle < 0.35:
            status = "oblique"
        elif abs(slope) > 0.12:
            status = "steep approaches"
        elif oid < 0 and (top - mid < 2 or rise < 0.25):
            status = "clear track"
        elif oid < 0 and upper not in ("North Bridge", "Waverley Bridge"):
            status = "fit"
        elif oid < 0:
            status = "station bed"
        elif upper == "North Bridge" and name == "Market Street":
            status = "station"
        elif junction:
            status = "deck junction"
        elif upper in dedicated:
            status = "dedicated model"
        elif top - mid < 2:
            status = "low separation"
        elif not rail and (rise < 0.45 or np.max(h[23:38]) - mid < 0.45):
            status = "clear terrain"
        else:
            status = "fit"
        pieces = []
        if (
            oid > 0
            and upper not in dedicated
            and not junction
            and angle >= 0.35
            and status != "no survey"
        ):
            t = ways[oid].project(location)
            limits = (t, ways[oid].length - t)
            # A laser return through a narrow deck can put the single DSM
            # sample on the road below. Accept a raised strip only when the
            # cross-road median has a sustained crest between low shoulders.
            ceiling = top
            if (
                status == "low separation"
                and motor
                and min(limits) > 8
                and abs(slope) < 0.08
                and abs(mid - top) < 1
            ):
                crest = np.max(
                    np.minimum.reduce(
                        np.lib.stride_tricks.sliding_window_view(h[22:39], 3), axis=1
                    )
                )
                if crest > mid + 3:
                    ceiling = crest
                    # Sample the upper path beyond both lips. A single
                    # endpoint can still land on a parapet or down the bank.
                    reach = max(14, int(width + 7))
                    probes = pos + np.outer([-reach, reach], axis)
                    levels_above = heights(322500 + probes[:, 0], 672500 - probes[:, 1])
                    if (
                        np.all(np.isfinite(levels_above))
                        and np.min(levels_above) > mid + 3
                    ):
                        landings.append(
                            np.column_stack([probes, levels_above])
                            .flatten()
                            .round(3)
                            .tolist()
                        )
            repair = banks(points, profile, ceiling, width, motor, limits)
            # At small culverts the survey can fill the entire width of a
            # footway except for a deep notch at one mouth. Only infer a
            # recessed pedestrian grade when that notch supports headroom
            # and both approaches are present on the mapped way.
            if (
                not repair
                and status == "low separation"
                and not motor
                and min(limits) >= 12
                and angle > 0.7
                and top - np.min(profile[radius - 8 : radius + 9]) >= 3
                and np.max(np.abs(np.diff(profile[radius - 8 : radius + 9]))) > 1.5
            ):
                base = top - 2.85
                pieces = list(segments(points, -3, 3, base, 0, width))
                for side in (-1, 1):
                    reach = min(18, int(limits[int(side > 0)]))
                    y = profile[radius + side * reach]
                    gradient = side * (y - base) / (reach - 3)
                    if not np.isfinite(y) or abs(gradient) > 0.30:
                        pieces = []
                        break
                    start, stop = sorted((3 * side, reach * side))
                    pieces.extend(
                        segments(
                            points,
                            start,
                            stop,
                            base - 3 * side * gradient,
                            gradient,
                            width,
                        )
                    )
                repair = (base, 0, pieces)
            if repair and repair[2]:
                mid, slope, pieces = repair
                rise = np.max(h - mid - s * slope)
                status = "fit"
        if not pieces and status in ("station", "fit"):
            pieces = [(pos, d, mid, slope, dist, width)]
        for centre, axis, level, gradient, extent, breadth in pieces:
            half = breadth + (2.35 if motor else 0.5)
            if status == "station":
                extent = 19
                half = 6.35
            if oid < 0:
                half = 2.2
            if rail and motor:
                half = max(half, 5.9)
            result.append(
                [
                    *(
                        round(float(x), 4)
                        for x in [*centre, *axis, level, gradient, extent, half]
                    ),
                    int(motor),
                    int(rail),
                    uid,
                    oid,
                ]
            )
        # The independent audit follows each original way, including
        # rejected fits and the transitions beyond the generated chords.
        way = ways[oid]
        t = way.project(location)
        begin = max(-20, int(-t - 0.01))
        end = min(20, int(way.length - t + 0.01))
        approaches.append(
            {
                "upper": uid,
                "lower": oid,
                "inside": round(min(crossing, deck[uid].length - crossing), 2),
                "tail": round(min(t, way.length - t), 2),
                "motor": bool(motor),
                "status": status,
                "start": begin,
                "points": points[radius + begin : radius + end + 1].round(3).tolist(),
            }
        )
        rows.append(
            [
                uid,
                upper,
                oid,
                name,
                *np.round(pos, 2),
                round(mid, 2),
                round(top, 2),
                round(rise, 2),
                status,
            ]
        )
    print(Counter(r[-1] for r in rows))
    print("selected", len(result))
    with report.open("w", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(
            [
                "upper_id",
                "upper",
                "lower_id",
                "lower",
                "east",
                "south",
                "lower_m",
                "surface_m",
                "rise_m",
                "status",
            ]
        )
        writer.writerows(rows)
    report.with_suffix(".routes.json").write_text(
        json.dumps(approaches, separators=(",", ":"), allow_nan=False) + "\n"
    )
    banks_file = out.with_name("deckLandings.json")
    if check:
        if json.loads(banks_file.read_text()) != landings:
            raise ValueError(
                "Generated bridge landings differ from the checked-in survey"
            )
        if json.loads(out.read_text()) != result:
            raise ValueError(
                "Generated crossing profiles differ from the checked-in survey"
            )
    else:
        banks_file.write_text(json.dumps(landings, separators=(",", ":")) + "\n")
        out.write_text(
            json.dumps(result, separators=(",", ":"), allow_nan=False) + "\n"
        )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument(
        "--check", action="store_true", help="compare profiles without rewriting them"
    )
    args = parser.parse_args()
    scan(args.report, args.check)
