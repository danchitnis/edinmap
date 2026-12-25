"""Prepare a local, dated GTFS schedule. No network calls or real-time feeds."""

import argparse
import csv
import datetime as dt
import gzip
import hashlib
import io
import json
import zipfile
from collections import defaultdict
from pathlib import Path
from zoneinfo import ZoneInfo

from public_fetch import root as ROOT
from pyproj import Transformer


def stops():
    points = {}
    for area in (620, 627, 628, 629, 650):
        with (ROOT / f"stops-{area}.csv").open(encoding="utf-8-sig") as src:
            for row in csv.DictReader(src):
                x, y = int(row["Easting"]), int(row["Northing"])
                if (
                    row["Status"] == "active"
                    and 310000 <= x < 335000
                    and 665000 < y <= 680000
                ):
                    points[row["ATCOCode"]] = row
    return points


def days(start, end):
    d = dt.date.fromisoformat(start)
    while d <= dt.date.fromisoformat(end):
        yield d
        d += dt.timedelta(days=1)


def encode(obj):
    return gzip.compress(
        json.dumps(obj, separators=(",", ":"), ensure_ascii=False).encode(),
        compresslevel=6,
        mtime=0,
    )


def read(z, file):
    with io.TextIOWrapper(
        z.open(file + ".txt"), encoding="utf-8-sig", newline=""
    ) as src:
        rows = csv.reader(src)
        next(rows)
        yield from rows


def build(source, out):
    out.mkdir(parents=True, exist_ok=False)
    with source.open("rb") as f:
        sha = hashlib.file_digest(f, "sha256").hexdigest()
    with zipfile.ZipFile(source) as z:
        _, _, _, start, end, version = next(read(z, "feed_info"))
        calendar = list(days(start, end))
        # GTFS service days begin 12 hours before local noon, including
        # the two clock-change days. Times beyond 24:00 retain their trip date.
        tz = ZoneInfo("Europe/London")
        anchors = [
            int(dt.datetime.combine(d, dt.time(12), tz).timestamp()) - 43200
            for d in calendar
        ]
        valid = defaultdict(set)
        for sid, *flags, lo, hi in read(z, "calendar"):
            valid[sid] = {
                d
                for d in days(max(lo, start), min(hi, end))
                if flags[d.weekday()] == "1"
            }
        for sid, date, change in read(z, "calendar_dates"):
            if start <= date <= end:
                d = dt.date.fromisoformat(date)
                if change == "1":
                    valid[sid].add(d)
                elif change == "2":
                    valid[sid].discard(d)
                else:
                    raise ValueError(change)
        places = {k for k, r in stops().items() if r["StopType"] in ("BCT", "BCS")}
        # Use the feed's actual boarding platforms. Council records can
        # describe different generations of stops or midpoints between tracks.
        project = Transformer.from_crs(4326, 27700, always_xy=True)
        platforms = {}
        for key, _, name, lat, lon, _, location, _, platform in read(z, "stops"):
            if location not in ("", "0") or not name.endswith("(Edinburgh Trams)"):
                continue
            x, y = project.transform(float(lon), float(lat))
            if 310000 <= x < 335000 and 665000 < y <= 680000:
                platforms[key] = [
                    x,
                    y,
                    name.removesuffix(" (Edinburgh Trams)"),
                    platform,
                ]
        places.update(platforms)
        routes = {
            key: short or long
            for key, _, short, long, mode in read(z, "routes")
            if mode in ("3", "0")
        }
        trips = {
            trip: (sid, routes[route], head)
            for route, sid, trip, head, *_ in read(z, "trips")
            if route in routes and valid[sid]
        }
        events = defaultdict(lambda: defaultdict(list))
        for trip, _, time, key, _, dest, pickup, *_ in read(z, "stop_times"):
            if (
                key not in places
                or pickup not in ("", "0")
                or not time
                or trip not in trips
            ):
                continue
            sid, route, head = trips[trip]
            h, m, s = map(int, time.split(":"))
            events[key][sid, route, dest or head].append(3600 * h + 60 * m + s)
        tram = {k: v for k, v in platforms.items() if k in events}
        (out / "platforms.json").write_text(json.dumps(tram))
        print(
            len(events) - len(tram),
            "bus stops and",
            len(tram),
            "tram boarding points",
            flush=True,
        )
        ids = {}
        services = []
        shards = [{} for _ in range(64)]
        refs = {}
        for i, (key, rows) in enumerate(sorted(events.items())):
            result = []
            for (sid, route, head), times in sorted(rows.items()):
                if sid not in ids:
                    ids[sid] = len(services)
                    services.append(sorted((d - calendar[0]).days for d in valid[sid]))
                result.append([ids[sid], route, head, sorted(set(times))])
            refs[key] = i % len(shards)
            shards[refs[key]][key] = result
        for i, shard in enumerate(shards):
            (out / f"departures-{i}.dat").write_bytes(encode(shard))
        (out / "calendar.dat").write_bytes(
            encode(
                {
                    "anchors": anchors,
                    "services": services,
                    "first": calendar[0].isoformat(),
                    "last": calendar[-1].isoformat(),
                    "version": version,
                    "source": sha,
                }
            )
        )
        (out / "refs.json").write_text(json.dumps(refs))
        print(len(ids), "service calendars", version, len(calendar), "days")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("source", type=Path)
    p.add_argument("out", type=Path)
    args = p.parse_args()
    build(args.source, args.out)
