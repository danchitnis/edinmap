"""Sample illustrative airfield lighting on the same OSM axes as the paint."""
import json
import math
from pathlib import Path

import rasterio
from fetch import cache
from shapely.geometry import LineString, Point

survey = Path(__file__).resolve().parents[1] / "survey"
field = json.loads((survey / "airfield.json").read_text())


def axis(coords):
    return LineString([(x / 10, z / 10) for x, z in zip(coords[::2], coords[1::2])])


runway = axis(field["runway"]["4147210"])
taxiways = [axis(coords) for coords in field["taxiway"].values()]
lamps = {}
white, amber, red, green, blue = range(5)


def light(x, z, code):
    # Suppress duplicates at split ways and curved junctions.
    key = (round(x / 2), round(z / 2))
    for i in range(key[0] - 1, key[0] + 2):
        for j in range(key[1] - 1, key[1] + 2):
            previous = lamps.get((i, j))
            if previous and math.hypot(previous[0] - x, previous[1] - z) < 2.9:
                return
    lamps[key] = (round(x, 1), round(z, 1), code)


# Use the straight painted centreline, including the displaced ends.
(x0, z0), (x1, z1) = runway.coords[0], runway.coords[-1]
length = math.hypot(x1 - x0, z1 - z0)
ux, uz = (x1 - x0) / length, (z1 - z0) / length


def strip(distance, offset, code):
    light(x0 + ux * distance - uz * offset, z0 + uz * distance + ux * offset, code)


for end, direction in [(0, 1), (length, -1)]:
    for lateral in range(-21, 22, 3):
        strip(end, lateral, green)
        strip(end - direction * 180, lateral, red)
    for distance in range(30, 180, 30):
        for offset in [-3, 0, 3]:
            strip(end - direction * distance, offset, white)
        for offset in [-22, 22]:
            strip(end - direction * distance, offset, amber)

count = round(length / 15)
for k in range(1, count):
    d = k * length / count
    margin = min(d, length - d)
    strip(d, 0, red if margin < 300 and k % 2 else white)
    if k % 2 == 0:
        for side in [-22, 22]:
            strip(d, side, amber if margin < 300 else white)

for way in taxiways:
    n = max(1, round(way.length / 20))
    for k in range(n + 1):
        d = k * way.length / n
        p = way.interpolate(d)
        if runway.distance(p) > 26:
            light(p.x, p.y, green)
        a = way.interpolate(max(0, d - 3))
        b = way.interpolate(d + 3)
        angle = math.atan2(b.y - a.y, b.x - a.x)
        for side in [-10, 10]:
            q = Point(p.x - side * math.sin(angle), p.y + side * math.cos(angle))
            if runway.distance(q) > 26 and all(w.distance(q) >= 9.4 for w in taxiways):
                light(q.x, q.y, blue)

# Store each lamp once in its owning 625 m cell. X/Z in dm, elevation in cm.
cells = {}
for side in ["SW", "SE"]:
    with rasterio.open(cache / f"NT17{side}_50CM_DTM_PHASE5.tif") as terrain:
        for x, z, code in lamps.values():
            if (side == "SW") != (x < -7500):
                continue
            y = next(terrain.sample([(322500 + x, 672500 - z)]))[0]
            if not 0 < y < 100:
                raise ValueError((x, z, y))
            cell = int((x + 12500) // 625 + 40 * ((z + 7500) // 625))
            cells.setdefault(cell, []).extend([round(x * 10), round(z * 10), round(y * 100), code])
(survey / "airfieldLights.json").write_text(json.dumps(cells, separators=(",", ":")) + "\n")
