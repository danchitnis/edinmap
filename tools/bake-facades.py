"""Bring Edinburgh's fitted shells into Blender and export editable city finishes.

Run after tools/facades.ts. Pass OUTPUT_DIR SHELLS.bin after --, or open the
saved scene and pass just OUTPUT_DIR to export edits. Coordinates are metres.
"""

import json
import struct
import sys
from pathlib import Path

import bpy
import numpy as np


def material():
    mat = bpy.data.materials.new("Edinburgh exterior")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    paint = nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "Paint"
    paint.location = (-420, 250)
    shader = nodes.get("Principled BSDF")
    links.new(paint.outputs["Color"], shader.inputs["Base Color"])
    shader.inputs["Roughness"].default_value = 0.81
    return mat


def cell_mesh(cell, records, a, mat):
    # Keep contiguous roof and wall faces editable together. Weld within a
    # footprint only. Joining across a party wall would couple unrelated homes.
    points = a[:, :9].reshape(-1, 3)[:, [0, 2, 1]].copy()
    points[:, 1] *= -1
    parts = a[:, 9].astype(np.int32)
    keyed = np.column_stack((points, parts.repeat(3).astype(np.float32)))
    verts, indices = np.unique(keyed, axis=0, return_inverse=True)
    faces = indices.reshape(-1, 3)
    valid = (faces != np.roll(faces, 1, axis=1)).all(axis=1)
    a = a[valid]
    faces = faces[valid]
    name = f"Edinburgh {cell:03}"
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts[:, :3].tolist(), [], faces.tolist())
    mesh.materials.append(mat)
    for key, col in (("Part", 9), ("Surface", 10)):
        attr = mesh.attributes.new(key, "INT", "FACE")
        attr.data.foreach_set("value", a[:, col].astype(np.int32))
    colour = a[:, 11].astype(np.uint32)
    rgba = np.ones((len(a), 4), dtype=np.float32)
    for i, shift in enumerate((16, 8, 0)):
        rgba[:, i] = ((colour >> shift) & 255) / 255.0
    tint = mesh.color_attributes.new("Paint", "BYTE_COLOR", "CORNER")
    tint.data.foreach_set("color_srgb", rgba.repeat(3, axis=0).ravel())
    uv = mesh.uv_layers.new(name="Bays")
    uv.data.foreach_set(
        "uv", (a[:, 12:].reshape(-1, 2) / [3, 3.2]).astype(np.float32).ravel()
    )
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    obj["cell"] = cell
    obj["frontages"] = records
    bpy.context.collection.objects.link(obj)
    return obj


def build(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mat = material()
    with path.open("rb") as f:
        for cell in range(960):
            size, count = struct.unpack("<II", f.read(8))
            records = f.read(size).decode()
            if count:
                a = np.fromfile(f, dtype="<f4", count=18 * count).reshape(-1, 18)
                cell_mesh(cell, records, a, mat)
        if f.read(1):
            raise ValueError("Unexpected city data")
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            space = area.spaces.active
            space.clip_end = 40000
            space.region_3d.view_distance = 520
            space.region_3d.view_location = (4202, -3850, 136)
            space.shading.color_type = "VERTEX"


def export(path):
    # Existing survey tiles own the shape, collision and openings. Read a
    # representative wall and roof paint per part from the editable meshes.
    cells = [{} for _ in range(960)]
    for obj in bpy.context.scene.objects:
        if "frontages" not in obj:
            continue
        mesh = obj.data
        records = json.loads(obj["frontages"])
        cells[obj["cell"]] = records
        parts = np.empty(len(mesh.polygons), dtype=np.int32)
        surface = np.empty_like(parts)
        mesh.attributes["Part"].data.foreach_get("value", parts)
        mesh.attributes["Surface"].data.foreach_get("value", surface)
        rgb = np.empty((len(mesh.loops), 4), dtype=np.float32)
        mesh.color_attributes["Paint"].data.foreach_get("color_srgb", rgb.ravel())
        first = np.empty_like(parts)
        mesh.polygons.foreach_get("loop_start", first)
        paint = np.rint(rgb[first, :3] * 255).astype(np.int32) @ [65536, 256, 1]
        for field, mask in ((1, surface > 0), (2, (surface == -2) | (surface == -4))):
            # Skip contrasting plinths. Only the principal finish determines
            # the wall colour, independently of trim, doors and the roof.
            if field == 1:
                styles = np.zeros(parts.max() + 1, dtype=np.int32)
                for key, row in records.items():
                    if int(key) < len(styles):
                        styles[int(key)] = row[0] % 20
                mask &= (surface % 20) == styles[parts]
            ids, offsets = np.unique(parts[mask], return_index=True)
            for part, value in zip(ids, paint[mask][offsets]):
                records[str(part)][field] = int(value)
    count = sum(map(len, cells))
    if not count:
        raise ValueError("No fitted façades")
    path.write_bytes(b"EFA1" + json.dumps(cells, separators=(",", ":")).encode())
    print(count, "fitted building parts in", sum(bool(c) for c in cells), "cells")


args = sys.argv[sys.argv.index("--") + 1 :]
out = Path(args[0]).resolve()
out.mkdir(exist_ok=True, parents=True)
if len(args) == 2:
    build(Path(args[1]))
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "facades.blend"), compress=True)
export(out / "facades.bin")
