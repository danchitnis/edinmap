"""Export editable scenes without local screen layouts or file browser history."""

import sys
from pathlib import Path

import bpy


def inventory():
    return sorted(
        (o.name, o.type, len(o.data.polygons) if o.type == "MESH" else 0)
        for o in bpy.context.scene.objects
    )


args = sys.argv[sys.argv.index("--") + 1 :]
source, destination = (Path(p).resolve() for p in args[:2])
projects = ("facades", "foliage", "joinery", "landmarks", "mineral", "sections")
if args[2:] == ["--vehicles"]:
    projects = ("Forth", "Cyclist", "Motorbike")
elif args[2:]:
    raise ValueError("Expected source, destination and optional --vehicles")
destination.mkdir(parents=True, exist_ok=False)
for name in projects:
    filename = name + ".blend"
    bpy.ops.wm.open_mainfile(filepath=str(source / filename), load_ui=False)
    before = inventory()
    if not before or bpy.data.libraries or bpy.data.texts:
        raise ValueError("Scene is empty or has external libraries or scripts")
    for scene in bpy.data.scenes:
        # Blender can retain bytes after the NUL when replacing a longer path.
        scene.render.filepath = " " * 1023
        scene.render.filepath = "//" + name + ".png"
    target = destination / filename
    for screen in bpy.data.screens:
        for area in screen.areas:
            for space in area.spaces:
                if space.type == "FILE_BROWSER" and space.params:
                    space.params.directory = b" " * 767
                    space.params.directory = b"//"
            if name == "facades" and area.type == "VIEW_3D":
                view = area.spaces.active
                view.clip_end = 40000
                view.region_3d.view_distance = 520
                view.region_3d.view_location = (4202, -3850, 136)
                view.shading.color_type = "VERTEX"
    bpy.ops.wm.save_as_mainfile(filepath=str(target), compress=True)
    bpy.ops.wm.open_mainfile(filepath=str(target), load_ui=False)
    if before != inventory() or bpy.utils.blend_paths(absolute=False, packed=False):
        raise ValueError("Changed object inventory or external paths: " + filename)
    print(filename, len(before), "objects verified", flush=True)
