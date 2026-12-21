"""Local OSM features missing from the older building and road layers."""

import itertools
import json
import re

import osmium
import shapely as sh
import shapely.affinity
from fetch import cache
from pyproj import Transformer


def extract():
    project = Transformer.from_crs(4326, 27700, always_xy=True)
    factory = osmium.geom.WKBFactory()
    tags = [
        "building:part",
        "building:levels",
        "building:material",
        "building:colour",
        "height",
        "min_height",
        "roof:height",
        "roof:angle",
        "roof:shape",
        "roof:direction",
        "roof:orientation",
        "roof:material",
        "roof:colour",
        "start_date",
    ]

    def pos(node):
        if not node.location.valid() or not (
            -3.46 < node.lon < -2.86 and 55.82 < node.lat < 56.07
        ):
            return
        e, n = project.transform(node.lon, node.lat)
        if 309950 <= e <= 335050 and 664950 <= n <= 680050:
            return [round(e - 322500, 2), round(672500 - n, 2)]

    temp = cache / "details.partial"
    with temp.open("w") as stream:
        for o in (
            osmium.FileProcessor(cache / "scotland.osm.pbf")
            .with_locations("flex_mem")
            .with_areas()
            .with_filter(
                osmium.filter.KeyFilter(
                    "building",
                    "building:part",
                    "entrance",
                    "natural",
                    "barrier",
                    "highway",
                    "railway",
                    "kerb",
                )
            )
        ):
            if o.is_node():
                kind = None
                if o.tags.get("natural") == "tree":
                    kind = "tree"
                elif o.tags.get("entrance") not in (None, "no", "exit", "emergency"):
                    kind = "door"
                elif o.tags.get("highway") == "crossing":
                    if (
                        o.tags.get("crossing:markings") == "zebra"
                        or o.tags.get("crossing") == "zebra"
                    ):
                        kind = "zebra"
                    elif (
                        o.tags.get("crossing:markings") in ("yes", "lines", "dashes")
                        or o.tags.get("crossing") == "traffic_signals"
                    ):
                        kind = "cross"
                elif o.tags.get("kerb") in ("lowered", "flush"):
                    kind = "kerb"
                if kind and o.tags.get("layer", "0") == "0" and (point := pos(o)):
                    print(json.dumps([kind, o.id, point]), file=stream)
            elif o.is_area() and ("building" in o.tags or "building:part" in o.tags):
                ring = next(iter(o.outer_rings()), None)
                if ring is None or not pos(ring[0]):
                    continue
                props = {k: o.tags[k] for k in tags if k in o.tags}
                if not props:
                    continue
                if (
                    o.tags.get("building:part") not in (None, "no")
                    and "building" not in o.tags
                ):
                    poly = sh.from_wkb(factory.create_multipolygon(o))
                    for g in sh.get_parts(
                        sh.transform(poly, project.transform, interleaved=False)
                    ):
                        if g.is_valid and g.area > 8:
                            g = sh.affinity.translate(g, -322500, -672500)
                            g = sh.affinity.scale(g, 1, -1, origin=(0, 0))
                            print(
                                json.dumps(["part", o.id, [props, g.wkb_hex]]),
                                file=stream,
                            )
                else:
                    print(json.dumps(["tags", o.id, props]), file=stream)
            elif (
                o.is_way()
                and o.tags.get("railway") == "tram"
                and len(o.nodes) > 1
                and pos(o.nodes[0])
            ):
                path = [pos(n) for n in o.nodes]
                if all(path):
                    print(json.dumps(["track", o.id, path]), file=stream)
    temp.replace(cache / "details.jsonl")


def metres(tag):
    found = re.fullmatch(r"(\d+(?:\.\d+)?)\s*m?", tag or "")
    return float(found[1]) if found else 0


if __name__ == "__main__":
    extract()


class Inventory:
    """Index point features, building parts and corroborated council lines once per build."""

    def __init__(self):
        self.tags = {}
        self.parts = []
        self.doors = []
        self.trees = []
        self.lines = []
        self.types = []
        self.nodes = []
        self.kinds = []
        tracks = []
        with (cache / "details.jsonl").open() as f:
            for line in f:
                kind, oid, data = json.loads(line)
                if kind == "tags":
                    self.tags[oid] = data
                elif kind == "part":
                    self.parts.append((sh.from_wkb(data[1]), data[0]))
                elif kind == "door":
                    self.doors.append(sh.Point(data))
                elif kind == "tree":
                    self.trees.append(data)
                elif kind == "track":
                    tracks.append(sh.LineString(data))
                else:
                    self.nodes.append(sh.Point(data))
                    self.kinds.append(kind)
        self.part_index = sh.STRtree([g for g, _ in self.parts])
        self.door_index = sh.STRtree(self.doors)
        self.node_index = sh.STRtree(self.nodes)
        tram = sh.STRtree(tracks)
        for layer in ("rails", "markings"):
            for _, kind, path in json.loads((cache / (layer + ".json")).read_text()):
                g = sh.LineString(
                    [(x - 322500, 672500 - y) for x, y, *_ in path]
                ).simplify(0.14)
                if kind == "rail":
                    # Only retain the portions also supported by mapped tram tracks.
                    refs = tram.query(g, predicate="dwithin", distance=3)
                    if not len(refs):
                        continue
                    g = g.intersection(
                        sh.union_all([tracks[i].buffer(3) for i in refs])
                    )
                for line in sh.get_parts(g):
                    if line.geom_type == "LineString" and line.length > 1:
                        self.types.append(kind)
                        self.lines.append(line)
        self.line_index = sh.STRtree(self.lines)

    def entrances(self, g):
        found = []
        shell = g.exterior
        for j in sorted(
            self.door_index.query(shell, predicate="dwithin", distance=0.45)
        ):
            node = self.doors[j]
            coords = list(shell.coords)
            segments = [sh.LineString([a, b]) for a, b in itertools.pairwise(coords)]
            i = min(range(len(segments)), key=lambda k: segments[k].distance(node))
            seg = segments[i]
            dm = round(seg.project(node) * 10)
            if 6 <= dm <= seg.length * 10 - 6 and [i, dm] not in found:
                found.append([i, dm])
        return found

    def streets(self, tile, left, top):
        import numpy as np

        window = sh.box(left - 15, top - 15, left + 640, top + 640)
        roads = []
        radii = []
        crossings = []

        def emit(kind, path, width):
            pts = [round(v * 10) for xy in path.coords for v in xy]
            if len(pts) >= 4 and len(set(zip(pts[::2], pts[1::2]))) > 1:
                tile["s"].append([kind, "tar", width, 0, [pts]])

        for kind, _, width, _, rings in tile["s"]:
            if kind in ("road", "zebra"):
                line = sh.LineString(np.array(rings[0]).reshape(-1, 2) / 10)
                if not line.length:
                    continue
                if kind == "zebra":
                    crossings.append(line)
                else:
                    roads.append(line)
                    radii.append(width / 20)
        road_index = sh.STRtree(roads)
        for i in sorted(self.line_index.query(window, predicate="intersects")):
            kind = self.types[i]
            for line in sh.get_parts(self.lines[i].intersection(window)):
                if line.geom_type != "LineString" or line.length < 0.5:
                    continue
                if kind == "rail":
                    emit(kind, line, 15)
                    continue
                # Reject restrictions outside a mapped carriageway or along its centre.
                stations = sh.line_interpolate_point(
                    line, np.linspace(0.05, 0.95, 5), normalized=True
                )
                if not roads:
                    continue
                ids = road_index.nearest(stations)
                ratios = (
                    sh.distance(stations, road_index.geometries[ids])
                    / np.array(radii)[ids]
                )
                if ((ratios > 0.48) & (ratios < 1.45)).sum() < 4:
                    continue
                emit(kind, line, 1)
        if not roads:
            return
        for i in sorted(self.node_index.query(window, predicate="intersects")):
            node = self.nodes[i]
            kind = self.kinds[i]
            j = road_index.nearest(node)
            road = roads[j]
            distance = road.distance(node)
            r = radii[j]
            if kind == "kerb":
                if abs(distance - r) > 1.25:
                    continue
            elif distance > 0.65 or any(x.distance(node) < 2 for x in crossings):
                continue
            pos = road.project(node)
            a, b = road.interpolate(max(0, pos - 1)), road.interpolate(pos + 1)
            direction = np.array([b.x - a.x, b.y - a.y])
            if np.linalg.norm(direction) < 0.1:
                continue
            direction /= np.linalg.norm(direction)
            extent = (
                direction * 0.85
                if kind == "kerb"
                else np.array([-direction[1], direction[0]]) * r
            )
            xy = np.array([node.x, node.y])
            emit(
                kind,
                sh.LineString([xy - extent, xy + extent]),
                5 if kind == "kerb" else 24,
            )
