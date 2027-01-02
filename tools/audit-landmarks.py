"""Summarise a reopened Blender inventory, joining the original detail library by site."""

import json
import sys
from pathlib import Path

report = json.loads(Path(sys.argv[1]).read_text())
# Each key names a mapped shell or profile. These titles are the object
# names in the original, reviewed landmarks.blend.
links = {
    "academy": "Royal Scottish Academy",
    "balmoral": "Balmoral",
    "castle": "Edinburgh Castle",
    "college": "Old College",
    "gallery": "Scottish National Gallery",
    "gate": "Castle Gatehouse",
    "giles": "St Giles",
    "holyrood": "Palace of Holyroodhouse",
    "hub": "The Hub",
    "mary": "St Mary's Cathedral",
    "mcewan": "McEwan Hall",
    "national": "National Monument",
    "nelson": "Nelson Monument",
    "observatory": "City Observatory",
    "parliament": "Scottish Parliament",
    "scott": "Scott Monument",
    "stadium": "Murrayfield Stadium",
    "stewart": "Dugald Stewart Monument",
    "usher": "Usher Hall",
    "waverley": "Waverley Station",
    108954506: "Edinburgh Futures Institute",
    53129758: "Surgeons' Hall",
}
assert set(links.values()) == {row["name"] for row in report["legacy"]}
rows = []
for site in sorted({r["site"] for r in report["groups"]}):
    groups = [g for g in report["groups"] if g["site"] == site]
    primary = next(
        (g for g in groups if g["id"] == site and g["kind"] != "profile"), groups[0]
    )
    model = primary["model"]
    overlay = links.get(model or site, "")
    name = overlay or primary["name"]
    if site == 4147210:
        name = "Edinburgh Airport • aprons, taxiways, runway and stands"
    if site == 82599952:
        name = "Edinburgh Castle • north wall"
    faces = [n for label, n in report["objects"].values() if label == site]
    assert faces and min(faces) > 0
    rows.append(
        {
            "site": site,
            "name": name,
            "model": model,
            "overlay": overlay,
            "kind": primary["kind"],
            "objects": len(faces),
            "faces": sum(faces),
        }
    )
assert sum(row["objects"] for row in rows) == len(report["objects"])
assert {row["overlay"] for row in rows if row["overlay"]} == set(links.values())
rows.sort(key=lambda row: row["name"].lower())
Path("cities/edinburgh/pipeline/landmark-inventory.json").write_text(
    json.dumps(rows, ensure_ascii=False, indent=2) + "\n"
)
