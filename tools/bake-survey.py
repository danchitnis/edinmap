"""Assemble and audit the Edinburgh landmark library and export the custom builds.

Run node tools/landmark-inventory.ts then run Blender in background mode with
--python-exit-code 1 --python tools/bake-survey.py -- OUTPUT
"""

import base64
import json
import os
import struct
import sys
import zlib
from collections import Counter
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import itertools

import kings
import quarter

src = Path(".survey-input").resolve()
out = Path(
    sys.argv[sys.argv.index("--") + 1]
    if "--" in sys.argv
    else os.environ["TEST_ARTIFACT_DIR"]
).resolve()
out.mkdir(exist_ok=True, parents=True)
inputs = json.loads((src / "sites.json").read_text())
legacy = json.loads((src / "landmarks.json").read_text())
bpy.ops.wm.open_mainfile(filepath=str(src / "landmarks.blend"), load_ui=False)
for entry in legacy:
    mesh = bpy.data.objects[entry["name"]].data
    mesh.calc_loop_triangles()
    assert len(mesh.loop_triangles) == entry["triangles"], entry["name"]
assert len(legacy) == len(bpy.context.scene.objects)
bpy.ops.wm.open_mainfile(filepath=str(src / "Forth.blend"), load_ui=False)
bridge = [
    o.name for o in bpy.context.scene.objects if o.type == "MESH" and o.data.polygons
]
assert bridge
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
scene = bpy.context.scene
materials = {}
collections = {}


def material(rgb):
    if rgb not in materials:
        mat = bpy.data.materials.new(f"{rgb:06X}")
        mat.diffuse_color = (*[((rgb >> i & 255) / 255) ** 2.2 for i in (16, 8, 0)], 1)
        mat.metallic = (
            0.73
            if rgb
            in (
                quarter.COPPER,
                quarter.EDGE,
                quarter.SILVER,
                0xAF6A46,
                0xB9754D,
                0xB6714B,
            )
            else 0.06
        )
        mat.roughness = 0.23 if mat.metallic > 0.5 or rgb == quarter.GLASS else 0.67
        materials[rgb] = mat
    return materials[rgb]


def create(name, group, vertices, faces, colors, origin, site, part=0):
    if group not in collections:
        collections[group] = bpy.data.collections.new(group)
        scene.collection.children.link(collections[group])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    if mesh.validate() or not mesh.polygons:
        raise ValueError("Invalid geometry " + name)
    palette, indices = np.unique(np.asarray(colors), return_inverse=True)
    for rgb in palette:
        mesh.materials.append(material(int(rgb)))
    mesh.polygons.foreach_set("material_index", indices.astype(np.int32))
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    collections[group].objects.link(obj)
    obj.location = origin
    obj["site"] = str(site)
    obj["export_part"] = part
    return obj


def assemble():
    with (src / "sites.raw").open("rb") as f:
        for row in inputs["groups"]:
            if row["count"] == 0 and str(row["part"]) in inputs["footprints"]:
                continue  # Constructed directly in Blender.
            n = row["count"] * 3
            xyz = np.fromfile(f, "<f4", 3 * n).reshape(-1, 3)[:, [0, 2, 1]]
            xyz[:, 1] *= -1
            meta = np.fromfile(f, "<f4", 5 * n).reshape(-1, 5)
            origin = np.floor(xyz.mean(axis=0))
            vertices, indices = np.unique(xyz - origin, axis=0, return_inverse=True)
            faces = indices.reshape(-1, 3)
            valid = np.all(np.diff(np.sort(faces, axis=1), axis=1) > 0, axis=1)
            # Adjacent airport fittings can share a complete end cap.
            _, first = np.unique(np.sort(faces, axis=1), axis=0, return_index=True)
            unique = np.zeros(len(faces), dtype=bool)
            unique[first] = True
            valid &= unique
            colors = meta[::3, 1].astype(np.int32)[valid]
            group = {
                "quarter": "St James Quarter",
                "survey": "Surveyed buildings",
                "profile": "Skyline profiles",
                "shell": "Mapped shells",
                "airfield": "Airport grounds",
            }[row["kind"]]
            obj = create(
                row["name"],
                group,
                vertices.tolist(),
                faces[valid].tolist(),
                colors,
                origin,
                row["site"],
            )
            obj["footprint"] = str(row["id"])
            obj["cell"] = row["cell"]
            mesh = obj.data
            style = mesh.attributes.new("Surface", "INT", "FACE")
            style.data.foreach_set("value", meta[::3, 2][valid].astype(np.int32))
            uv = mesh.uv_layers.new(name="Bays")
            uv.data.foreach_set("uv", meta[:, 3:].reshape(-1, 6)[valid].flatten())
            row["object"] = obj.name
        assert not f.read(1)


def runway():
    # Ground paint is baked into the terrain pass in both viewers. Keep
    # editable plan geometry in the scene at the airport datum.
    for kind, ways in inputs["field"].items():
        verts, faces = [], []
        for line in ways.values():
            pts = [
                (x / 10 + 8100, -z / 10 - 1110, 0)
                for x, z in zip(line[::2], line[1::2])
            ]
            if kind == "apron":
                if pts[0] == pts[-1]:
                    pts.pop()
                faces.append(tuple(range(len(verts), len(verts) + len(pts))))
                verts.extend(pts)
            else:
                for (x, y, _), (u, v, _) in itertools.pairwise(pts):
                    d = complex(u - x, v - y)
                    if not d:
                        continue
                    t = (22.5 if kind == "runway" else 11.5) * 1j * d / abs(d)
                    faces.append(tuple(range(len(verts), len(verts) + 4)))
                    verts.extend(
                        ((p + s * t).real, (p + s * t).imag, 0)
                        for p, s in [
                            (complex(x, y), 1),
                            (complex(x, y), -1),
                            (complex(u, v), -1),
                            (complex(u, v), 1),
                        ]
                    )
        create(
            kind,
            "Airport grounds",
            verts,
            faces,
            [0x676C70] * len(faces),
            (-8100, 1110, 29.6),
            4147210,
        )


def origin_for(part):
    if str(part) in inputs["footprints"]:
        return (4180, -1840, 70)
    return (3360, 1680, 70)


def custom(name, part, polys, colors):
    east, north, height = origin_for(part)
    # Use real quads and editable n-gons. Blender tessellates the lofts
    # after reopening the project, including the concave roof outlines.
    lookup = {}
    faces = []
    finishes = []
    unique = set()
    for poly, color in zip(polys, colors, strict=True):
        face = []
        for x, z, y in poly:
            key = (round(x - east, 4), round(-z - north, 4), round(y - height, 4))
            face.append(lookup.setdefault(key, len(lookup)))
        key = tuple(sorted(face))
        if key in unique:
            continue
        unique.add(key)
        finishes.append(color)
        faces.append(face)
    campus = str(part) in inputs["footprints"]
    row = next(
        r
        for r in inputs["groups"]
        if r.get("part") == part
        and (r["count"] == 0 if campus else r["kind"] == "quarter")
    )
    obj = create(
        name,
        "King’s Buildings" if campus else "St James Quarter",
        list(lookup),
        faces,
        finishes,
        (east, north, height),
        row["site"],
        part,
    )
    obj["cell"] = row["cell"]
    obj["footprint"] = str(row["id"])


def inventory():
    return {o.name: (int(o["site"]), len(o.data.polygons)) for o in scene.objects}


def export():
    # One centimetre local coordinates, material colours, indexed triangles.
    # Compress each footprint separately so a cell need only decode it once.
    models = {}
    for o in sorted(scene.objects, key=lambda o: o.name):
        part = o["export_part"]
        if not part:
            continue
        east, north, height = origin_for(part)
        mesh = o.data
        mesh.calc_loop_triangles()
        data = models.setdefault(part, bytearray())
        data.extend(struct.pack("<HH", len(mesh.vertices), len(mesh.loop_triangles)))
        for v in mesh.vertices:
            x, z, y = o.matrix_world @ v.co
            data.extend(
                struct.pack(
                    "<3h",
                    round((x - east) * 100),
                    round((y - height) * 100),
                    round((-z + north) * 100),
                )
            )
        for tri in mesh.loop_triangles:
            mat = mesh.materials[tri.material_index]
            color = sum(
                round(max(0, min(1, c)) ** (1 / 2.2) * 255) << k
                for c, k in zip(mat.diffuse_color, (16, 8, 0))
            )
            data.extend(struct.pack("<3HI", *tri.vertices, color))
    campus = {int(p) for p in inputs["footprints"]}
    assert set(models) == {159, 188, 189, 190, 192, 204} | campus
    for name, parts in [("quarter", set(models) - campus), ("kings", campus)]:
        write_models(name, {p: models[p] for p in parts})


def write_models(name, models):
    (out / (name + ".json")).write_text(
        json.dumps(
            {
                p: base64.b64encode(zlib.compress(buf, 9)).decode()
                for p, buf in sorted(models.items())
            },
            indent=2,
        )
        + "\n"
    )


assemble()
runway()
quarter.build(custom)
kings.build(custom, inputs["footprints"], inputs["gateWalls"])
before = inventory()
scene.render.filepath = " " * 1023
scene.render.filepath = "//cityLandmarks.png"
for screen in bpy.data.screens:
    for area in screen.areas:
        for space in area.spaces:
            if space.type == "FILE_BROWSER" and space.params:
                space.params.directory = b" " * 767
                space.params.directory = b"//"
            if space.type == "VIEW_3D":
                space.clip_end = 40000
                space.region_3d.view_location = (3360, 1680, 87)
                space.region_3d.view_distance = 240
                space.shading.color_type = "MATERIAL"
path = out / "cityLandmarks.blend"
bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False)
scene = bpy.context.scene
assert before == inventory() and not bpy.data.libraries and not bpy.data.texts
assert not bpy.utils.blend_paths(absolute=False, packed=False)
export()
coverage = Counter(site for site, faces in before.values() if faces)
assert all(row["site"] in coverage for row in inputs["groups"])
report = {
    "version": bpy.app.version_string,
    "groups": inputs["groups"],
    "objects": before,
    "legacy": legacy,
    "bridge": bridge,
}
(out / "inventory.json").write_text(
    json.dumps(report, indent=2, ensure_ascii=False) + "\n"
)
print(
    "Reopened and verified",
    len(coverage),
    "site IDs,",
    len(before),
    "objects,",
    len(legacy),
    "original details,",
    len(bridge),
    "Forth meshes",
)

# Save a self-contained artist file as well as the registered city scene.
nucleus = {key: value for key, value in before.items() if value[0] == 1994071024}
assert len(nucleus) == 5
for obj in list(scene.objects):
    if obj.name not in nucleus:
        bpy.data.objects.remove(obj, do_unlink=True)
for group in list(bpy.data.collections):
    if not group.objects:
        bpy.data.collections.remove(group)
bpy.data.orphans_purge(do_recursive=True)
scene.render.filepath = " " * 1023
scene.render.filepath = "//Nucleus.png"
for screen in bpy.data.screens:
    for area in screen.areas:
        for space in area.spaces:
            if space.type == "VIEW_3D":
                space.region_3d.view_location = (4217, -1882, 84)
                space.region_3d.view_distance = 90
                from mathutils import Vector

                space.region_3d.view_rotation = Vector(
                    (-0.58, 0.83, -0.45)
                ).to_track_quat("-Z", "Y")
path = out / "Nucleus.blend"
bpy.ops.wm.save_as_mainfile(filepath=str(path), compress=True)
bpy.ops.wm.open_mainfile(filepath=str(path), load_ui=False)
scene = bpy.context.scene
assert inventory() == nucleus and not bpy.data.libraries and not bpy.data.texts
assert not bpy.utils.blend_paths(absolute=False, packed=False)
