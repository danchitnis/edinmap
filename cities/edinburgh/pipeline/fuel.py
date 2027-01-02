"""Fit open petrol forecourts to Edinburgh's pinned OpenStreetMap extract.

Each row records the fuel feature, the way carrying the canopy, an approximate
drive axis (degrees clockwise from east) and a clear lane offset in metres.
Negative IDs are nodes. The last site is the Tesco multipolygon at Corstorphine.
"""

import json
import math
from pathlib import Path

import osmium
import rasterio
from fetch import cache
from pyproj import Transformer
from shapely import LineString, Polygon
from shapely.affinity import rotate, translate

LAYOUT = [
    (-29019294, 232318168, 80, 0),
    (-31518341, 85708591, 112, -2),
    (-33131575, 1014030500, 74, -0.6),
    (-151205024, 101573438, 60, 0),
    (-249811471, 217132068, 164, -10),
    (-322064657, 156315683, 154, -4),
    (-338331414, 404649229, 45, -5),
    (-652827204, 205462970, -49, 3),
    (-668799096, 135474824, 21, 6),
    (-2071520572, 196859423, 30, 2.7),
    (-2266708012, 102686776, 15, -6),
    (-2266712401, 974035139, -86, 0),
    (-2266852717, 41586114, 5, 3),
    (-2267605813, 91164067, 115, 4),
    (-2307513130, 221701893, 185, 1),
    (-2349728120, 319276930, 129, 1),
    (-2506299231, 282467061, -64, 0),
    (-3639543928, 359200749, 70, -3),
    (-4235378515, 154328729, 60, -1),
    (-4356031960, 437805492, 76, 6),
    (-14287607594, 217563645, -43, -7),
    (-14287607595, 170447711, 30, 0),
    (-14287607596, 134516674, 22, 0),
    (-14287607597, 94131647, 90, -2),
    (-14287607598, 93324189, 170, 1),
    (-14287607599, 49138249, 80, 1),
    (-14287607600, 48661245, -55, 0),
    (-14287692901, 23110286, -10, 1),
    (-14306773398, 752062674, 37, 2.65),
    (-14306796501, 385152310, 42, -2.6),
    (-14306796506, 1571142574, 70, 0),
    (-14306796507, 100521091, 86, 0),
    (-14306796511, 32029554, 60, 0),
    (-14306796512, 29260865, 74, 0),
    (-14316259981, 607489104, 48, 2.8),
    (-14316259982, 1572012524, 140, 0),
    (61319550, 888196296, -87, 0),
    (93237470, 219390475, 78, 1),
    (95641580, 61118360, 77, 0),
    (146655205, 0, 17, 0),
    (216235623, 216235625, 88, 0),
    (217696089, 197974237, 76, 0),
    (230777633, 310847303, 170, 0),
    (683528255, 683528256, -28, -6),
    (706236525, 184267417, 27, 0),
    (1175899709, 217957148, 10, -9),
    (1498068577, 1455562331, 37, 1),
    (1379562, 0, 12, 0),
]

# Building polygons in these five cases are the overhead structures.
# Keep the shop buildings and every other source footprint intact.
OPEN_ROOFS = {752062674, 385152310, 32029554, 29260865, 607489104}
OUT = Path(__file__).resolve().parents[1] / "survey/fuel.json"


def extract():
    source = cache / "scotland.osm.pbf"
    objects = {}
    ids = {abs(i) for i, *_ in LAYOUT}
    roofs = {roof for _, roof, *_ in LAYOUT if roof}
    for o in osmium.FileProcessor(source).with_filter(
        osmium.filter.IdFilter(list(ids | roofs))
    ):
        if o.is_way() and o.id in roofs:
            objects[o.id] = [n.ref for n in o.nodes]
        if o.id in ids and o.tags.get("amenity") == "fuel":
            objects[-o.id if o.is_node() else o.id] = o.tags.get("brand", "Fuel")
    refs = {node for oid in roofs for node in objects[oid]}
    project = Transformer.from_crs(4326, 27700, always_xy=True)
    points = {}
    for o in osmium.FileProcessor(source, osmium.osm.NODE).with_filter(
        osmium.filter.IdFilter(list(refs))
    ):
        x, y = project.transform(o.lon, o.lat)
        points[o.id] = (round(x - 322500, 1), round(672500 - y, 1))
    for oid in roofs:
        objects[oid] = Polygon([points[i] for i in objects[oid]])
    return objects


def ground(x, z):
    east, north = 322500 + x, 672500 - z
    col, row = int(east // 10000) % 10, int(north // 10000) % 10
    suffix = ("N" if north % 10000 >= 5000 else "S") + (
        "E" if east % 10000 >= 5000 else "W"
    )
    with rasterio.open(cache / f"NT{col}{row}{suffix}_50CM_DTM_PHASE5.tif") as f:
        y = float(next(f.sample([(east, north)]))[0])
    if not -1 < y < 300:
        raise ValueError((x, z, y))
    return round(y, 2)


def generate(objects):
    for oid, roof, angle, lane in LAYOUT:
        if roof:
            ring = objects[roof]
        elif oid == 1379562:
            # The kiosk is a separate building. Fit only the open part of the site.
            ring = Polygon(
                [
                    (-3208.8, -111.7),
                    (-3206.2, -124.4),
                    (-3183.7, -119.8),
                    (-3186.3, -107.1),
                ]
            )
        else:
            # Leave the commercial building standing and use the service
            # apron between the building and its southern drive.
            ring = translate(
                rotate(
                    Polygon([(-7, -3.8), (7, -3.8), (7, 3.8), (-7, 3.8)]), angle, (0, 0)
                ),
                4310,
                -4234,
            )
        rect = ring.minimum_rotated_rectangle
        x, z = rect.centroid.coords[0]
        a, b = list(rect.exterior.coords)[:2]
        edge = math.degrees(math.atan2(b[1] - a[1], b[0] - a[0]))
        angle = edge + 90 * round((angle - edge) / 90)
        footprint = rotate(translate(ring, -x, -z), -angle, (0, 0))
        half, width = footprint.bounds[2:]
        t = math.radians(angle)

        def height(u, v, x=x, z=z, t=t):
            return ground(
                x + u * math.cos(t) - v * math.sin(t),
                z + u * math.sin(t) + v * math.cos(t),
            )

        # Offset islands to either side of the through lane. On L-shaped
        # roofs shorten the row to the length of the corresponding chord.
        pumps = []
        for sign in [-1, 1]:
            for j in range(7):
                v = lane + sign * (2.65 + 5.3 * j)
                # The eastern spur at Gyle covers the shop doorway.
                if roof == 216235625 and v < -5:
                    continue
                if abs(v) > width - 0.85:
                    break
                chord = footprint.buffer(-0.75).intersection(
                    LineString([(-half, v), (half, v)])
                )
                if chord.length < 4:
                    continue
                if chord.geom_type == "MultiLineString":
                    chord = max(chord.geoms, key=lambda p: p.length)
                left, _, right, _ = chord.bounds
                count = max(1, min(4, int((right - left + 1) / 9)))
                for k in range(count):
                    u = round(left + (k + 0.5) * (right - left) / count, 2)
                    pumps.append([u, round(v, 2), height(u, v)])
        assert pumps, oid
        y = max(p[2] for p in pumps)
        yield {
            "id": oid,
            "brand": objects[oid],
            "building": roof * 2 if roof in OPEN_ROOFS else 0,
            "x": round(x, 2),
            "z": round(z, 2),
            "angle": round(t, 6),
            "y": y,
            "half": round(half, 2),
            "lane": lane,
            "roof": [
                [round(u, 2), round(v, 2)]
                for u, v in list(footprint.exterior.coords)[:-1]
            ],
            "pumps": pumps,
        }


if __name__ == "__main__":
    records = list(generate(extract()))
    OUT.write_text(json.dumps(records, separators=(",", ":")) + "\n")
