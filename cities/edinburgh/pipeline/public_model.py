"""Build a release-bound library of public map layers from frozen local inputs."""

import argparse
import datetime
import gzip
import hashlib
import json
import re
from itertools import pairwise
from pathlib import Path

import shapely as sh
from fetch import cache
from public_fetch import catalogue, root
from timetable import encode, stops

BOUNDS = sh.box(310000, 665000, 335000, 680000)
NAMES = [
    "name",
    "ent_title",
    "school_nam",
    "est_name",
    "school",
    "sch_name",
    "name1",
    "name_of_aq",
    "site_name",
    "ward_name",
    "naturalcom",
    "label",
    "letting_area",
    "location",
    "street",
    "name_r",
    "conname",
    "habitat_ty",
    "polling_pl",
    "venue",
    "desc_",
    "layer",
]
DETAILS = [
    "des_ref",
    "category",
    "precision_",
    "site_id",
    "mode",
    "feature__1",
    "feature_type_name",
    "support_ma",
    "commission",
    "covered",
    "capacity",
    "access",
    "path_type",
    "r_status",
    "zone_type",
    "zone_no",
    "route_no",
    "on_off_roa",
    "pollutant",
    "designation",
    "status",
    "status_r",
    "ward_code",
    "pa_code",
    "sitetype",
    "site_ha",
    "category_",
    "form",
    "maxbuildht",
    "ownership",
    "ry_use",
    "type",
    "waste_type",
    "poll_dist",
    "polling_di",
    "policy",
    "psl_sum_of_total_stock_owned",
]


def summary(info, attr):
    attrs = {
        k.lower(): str(v).strip()
        for k, v in attr.items()
        if v is not None and str(v).strip()
    }
    year = info["name"][-2:]
    name = next(
        (attrs[k] for k in [f"descrip{year}", *NAMES] if k in attrs), info["name"]
    )
    details = []
    for k in [*DETAILS, f"useclass{year}"]:
        if k in attrs and attrs[k] != name:
            label = {
                "precision_": "Position",
                "support_ma": "Material",
                "psl_sum_of_total_stock_owned": "PSL stock",
                "site_ha": "Hectares",
                "maxbuildht": "Height limit",
                "des_ref": "Listing",
            }.get(k, "")
            details.append((label + " " + attrs[k]).strip())
    for k, v in sorted(attrs.items()):
        if re.fullmatch(r"f\d{4}_count", k) and v.lower() != "no count":
            details.append(f"{k[1:5]} count {v.removesuffix('.0')}")
    return name[:200], " · ".join(dict.fromkeys(details))[:360]


def xy(x, y):
    return round(x - 322500, 2), round(672500 - y, 2)


def geometry(g):
    if "x" in g:
        if (
            g["x"] is not None
            and 310000 <= g["x"] < 335000
            and 665000 < g["y"] <= 680000
        ):
            return (*xy(g["x"], g["y"]), [])
        return
    segments = []
    centre = None
    size = 0
    for ring in g.get("rings", g.get("paths", [])):
        if len(ring) < 2:
            continue
        line = sh.LineString(ring)
        if "rings" in g and len(ring) >= 4:
            polygon = sh.make_valid(sh.Polygon(ring)).intersection(BOUNDS)
            if polygon.area > size:
                centre = polygon.representative_point()
                size = polygon.area
        for path in sh.get_parts(line.intersection(BOUNDS)):
            if path.geom_type != "LineString" or path.length <= 0:
                continue
            if centre is None or ("paths" in g and path.length > size):
                centre = path.interpolate(0.5, normalized=True)
                size = path.length
            segments.append([n for p in path.simplify(0.7).coords for n in xy(*p)])
    if centre is not None:
        return (*xy(centre.x, centre.y), segments)


def build(out, timetable):
    out.mkdir(parents=True, exist_ok=False)
    layers = []
    log = []

    def add(name, phase, source, url, date, licence, digest, features):
        if not features:
            log.append([name, "No features in this map"])
            return
        file = f"layer-{len(layers)}.dat"
        (out / file).write_bytes(encode(features))
        layers.append(
            {
                "name": name,
                "phase": phase,
                "file": file,
                "count": len(features),
                "source": source,
                "url": url,
                "date": date,
                "licence": licence,
                "input": digest,
            }
        )
        print(name, len(features), flush=True)

    inventory = json.loads((root / "inventory.json").read_text())
    if inventory["unavailable"]:
        raise ValueError("Incomplete snapshot")
    for file, sha in inventory["inputs"].items():
        if hashlib.sha256((root / file).read_bytes()).hexdigest() != sha:
            raise ValueError(file)
    refs = {}
    if timetable:
        refs = json.loads((timetable / "refs.json").read_text())
        for f in timetable.glob("*.dat"):
            (out / f.name).write_bytes(f.read_bytes())
    atco = stops()
    stamp = (
        datetime.datetime.fromtimestamp(
            (root / "stops-620.csv").stat().st_mtime, tz=datetime.UTC
        )
        .date()
        .isoformat()
    )
    for title, kinds in [
        ("Bus stops", ("BCT", "BCS")),
        ("Taxi ranks", ("TXR",)),
        ("Rail entrances", ("RSE",)),
    ]:
        features = []
        for code, row in atco.items():
            if row["StopType"] in kinds:
                details = " · ".join(
                    dict.fromkeys(
                        filter(
                            None,
                            [
                                row["Indicator"] or row["Bearing"],
                                row["Street"],
                                row["LocalityName"],
                            ],
                        )
                    )
                )
                features.append(
                    [
                        *xy(int(row["Easting"]), int(row["Northing"])),
                        row["CommonName"],
                        details,
                        [],
                        code,
                        refs.get(code),
                    ]
                )
        add(
            title,
            3,
            "DfT NaPTAN",
            "https://beta-naptan.dft.gov.uk/download/la",
            stamp,
            "OGL v3",
            {k: v for k, v in inventory["inputs"].items() if k.endswith(".csv")},
            features,
        )

    for item in catalogue:
        if "INSPIRE copy" in item["description"] or item["description"].startswith(
            "Already used"
        ):
            log.append([item["name"], item["description"]])
            continue
        file = item["item"] + ".json"
        raw = json.loads((root / file).read_bytes())
        if item["url"] != raw["url"]:
            raise ValueError(file)
        features = []
        for r in raw["features"]:
            point = geometry(r.get("geometry") or {})
            if not point:
                continue
            x, z, paths = point
            name, info = summary(item, r["attributes"])
            features.append(
                [x, z, name, info, paths, str(r["attributes"][raw["field"]]), None]
            )
        add(
            item["name"],
            item["phase"],
            "City of Edinburgh Council",
            item["url"],
            raw["retrieved"],
            "OGL v3",
            inventory["inputs"][file],
            features,
        )

    obs = json.loads(Path("build/staging/observations.json").read_bytes())
    osm = json.loads(Path("public/city/v1/sources.json").read_text())["files"][
        "scotland.osm.pbf"
    ]
    if obs["osm"] != osm["sha256"]:
        raise ValueError("Different OSM edition")

    def osm_layer(title, phase, features):
        add(
            title,
            phase,
            "OpenStreetMap contributors",
            "https://www.openstreetmap.org/copyright",
            osm["cachedUTC"][:10],
            "ODbL",
            obs["osm"],
            features,
        )

    nodes = {}
    for title, phase, items in [
        ("Traffic signals", 3, "traffic_signals"),
        ("Crossings and kerbs", 3, "kerb crossing"),
        ("Traffic calming", 3, "hump bump table island cushion"),
        (
            "Street furniture",
            3,
            "bollard bench post_box street_cabinet cycle_barrier shelter sign",
        ),
        ("Drainage", 3, "drain manhole sewer"),
        ("Electricity pylons", 4, "tower"),
        ("Electricity poles", 4, "pole"),
        ("Generation and substations", 4, "generator substation"),
        ("Charging points", 4, "charging_station"),
        ("Healthcare", 8, "doctors clinic hospital pharmacy dentist"),
        ("Community facilities", 8, "library community_centre police fire_station"),
        ("Public amenities", 8, "toilets drinking_water recycling"),
    ]:
        features = []
        for ref, x, y, kind, tags in obs["nodes"]:
            if kind not in items.split():
                continue
            if kind in ("tower", "pole"):
                nodes[ref] = [x, y]
            name = tags.get("name", kind.replace("_", " ").capitalize())
            detail = []
            if kind == "traffic_signals":
                detail.append("Junction point · pole position unconfirmed")
            for k in (
                "traffic_signals",
                "traffic_signals:direction",
                "direction",
                "crossing",
                "kerb",
                "tactile_paving",
                "material",
                "height",
                "ref",
            ):
                if k in tags:
                    detail.append(k.replace("_", " ") + " " + tags[k])
            features.append([*xy(x, y), name, " · ".join(detail), [], str(ref), None])
        osm_layer(title, phase, features)
    spans = []
    cycles = []
    ways = {}
    for ref, kind, ids, tags in obs["ways"]:
        if kind == "line":
            paths = [
                [nodes[a], nodes[b]]
                for a, b in pairwise(ids)
                if a in nodes and b in nodes
            ]
            if paths:
                x, z, segments = geometry({"paths": paths})
                spans.append(
                    [
                        x,
                        z,
                        "Overhead line",
                        "Mapped support connections · height unknown",
                        segments,
                        str(ref),
                        None,
                    ]
                )
        elif kind == "cycleway" or any(
            k.startswith("cycleway") and v not in ("no", "none")
            for k, v in tags.items()
        ):
            ways[ref] = [kind, tags]
    osm_layer("Overhead lines", 4, spans)
    with (cache / "street-features.jsonl").open() as f:
        for line in f:
            ref = int(line[1 : line.index(",")])
            if ref not in ways:
                continue
            kind, tags = ways[ref]
            g = sh.from_wkb(json.loads(line)[2])
            if g.geom_type != "LineString":
                continue
            data = geometry({"paths": [g.coords]})
            if data:
                x, z, paths = data
                detail = " · ".join(
                    k + " " + v
                    for k, v in tags.items()
                    if k.startswith("cycleway")
                    or k in ("width", "surface", "segregated")
                )
                cycles.append(
                    [
                        x,
                        z,
                        "Cycleway"
                        if kind == "cycleway"
                        else "Cycle provision along road",
                        detail,
                        paths,
                        str(ref),
                        None,
                    ]
                )
    osm_layer("Cycle lanes and tracks", 3, cycles)
    if timetable:
        calendar = json.loads(
            gzip.decompress((timetable / "calendar.dat").read_bytes())
        )
        platforms = json.loads((timetable / "platforms.json").read_text())
        features = []
        for code, (x, y, name, platform) in sorted(platforms.items()):
            shard = refs[code]
            events = json.loads(
                gzip.decompress((timetable / f"departures-{shard}.dat").read_bytes())
            )[code]
            heads = sorted(
                {
                    head.removesuffix(" (Edinburgh Trams)")
                    for _, _, head, _ in events
                    if head
                }
            )
            direction = " · ".join(
                filter(
                    None, ["Platform " + platform if platform else "", ", ".join(heads)]
                )
            )
            features.append([*xy(x, y), name, direction, [], code, shard])
        stamp = (
            datetime.datetime.strptime(calendar["version"][:8], "%Y%m%d")
            .replace(tzinfo=datetime.UTC)
            .date()
            .isoformat()
        )
        add(
            "Tram platforms and times",
            3,
            "DfT BODS Scotland",
            "https://data.bus-data.dft.gov.uk/downloads/",
            stamp,
            "Local preview",
            calendar["source"],
            features,
        )
    # The base painter already uses these files. Preserve useful attributes
    # independently of the mesh so a rejected width can be inspected.
    inventory = json.loads(Path("public/city/v1/sources.json").read_text())["files"]
    for file in ("bays-v1.jsonl", "adopted-v1.jsonl"):
        path = cache / file
        record = inventory[file]
        with path.open("rb") as src:
            if hashlib.file_digest(src, "sha256").hexdigest() != record["sha256"]:
                raise ValueError("Different adopted street edition")
        by_kind = {}
        with path.open() as src:
            for line in src:
                feature = json.loads(line)
                a = feature["attributes"]
                point = geometry(feature.get("geometry") or {})
                if not point:
                    continue
                x, z, paths = point
                if "Bay_Type" in a:
                    group = "Parking bay types"
                    name = a["Bay_Type"] or "Parking bay"
                    info = "Illustrative boundary"
                else:
                    group = {
                        "Carriageway": "Road widths and materials",
                        "Footway": "Pavements and materials",
                        "Verge": "Road verges",
                        "Fway/Cycleway (Redetermined)": "Shared footways and cycleways",
                    }[a["type"]]
                    name = a.get("primary_ns") or a["type"]
                    width = a.get("width")
                    info = " · ".join(
                        filter(
                            None,
                            [
                                a["type"],
                                a.get("surface"),
                                f"Recorded width {width:g} m"
                                if width and width > 0
                                else "Width unavailable",
                            ],
                        )
                    )
                by_kind.setdefault(group, []).append(
                    [x, z, name, info, paths, str(a["OBJECTID"]), None]
                )
        stamp = (
            datetime.datetime.fromtimestamp(path.stat().st_mtime, tz=datetime.UTC)
            .date()
            .isoformat()
        )
        for label, features in by_kind.items():
            add(
                label,
                3,
                "City of Edinburgh Council",
                record["url"],
                stamp,
                "OGL v3",
                record["sha256"],
                features,
            )
    (out / "layers.dat").write_bytes(
        encode(
            {
                "version": 1,
                "layers": layers,
                "omissions": log,
                "schedule": bool(timetable),
            }
        )
    )
    print(len(layers), "layers", sum(l["count"] for l in layers), "features")


def attach(out, target):
    root = target / "public/city/v1"
    path = root / "manifest.json"
    manifest = json.loads(path.read_text())
    if "layers.dat" in manifest or not (target / "street-report.json").exists():
        raise ValueError("Use a fresh street stage")
    for f in sorted(out.glob("*.dat")):
        data = f.read_bytes()
        (root / f.name).write_bytes(data)
        manifest[f.name] = hashlib.sha256(data).hexdigest()
    path.write_text(json.dumps(manifest, separators=(",", ":")))
    with (root.parent / "credits.txt").open("a") as f:
        f.write(
            "\nPublic layers include City of Edinburgh Council and Department for Transport NaPTAN data licensed under the Open Government Licence v3.0, and © OpenStreetMap contributors under ODbL. Source IDs, coverage dates and credits accompany each layer.\n"
        )
        if "calendar.dat" in manifest:
            f.write(
                "Local timetable preview only. DfT Bus Open Data Service Scotland GTFS. Redistribution review pending.\n"
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("output", type=Path)
    p.add_argument("--local-schedule", type=Path)
    p.add_argument("--attach", type=Path)
    args = p.parse_args()
    if args.attach:
        attach(args.output, args.attach)
    else:
        build(args.output, args.local_schedule)
