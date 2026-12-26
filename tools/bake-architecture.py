"""Render rooms, joinery and weathering layers for bake-city.py."""

import random
import runpy
from math import cos, pi, sin
from pathlib import Path

import bpy
import numpy as np

surfaces = runpy.run_path(str(Path(__file__).with_name("bake-materials.py")))
rng = random.Random(452)
SIZE = 512


def paint(name, color, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = 0.31 if metal else 0.59
    return mat


def mesh(mat, points, faces, bevel=0):
    geometry = bpy.data.meshes.new(mat.name)
    geometry.from_pydata(points, [], faces)
    obj = bpy.data.objects.new(mat.name, geometry)
    bpy.context.collection.objects.link(obj)
    geometry.materials.append(mat)
    if bevel:
        edge = obj.modifiers.new("Roundover", "BEVEL")
        edge.width = bevel
        edge.segments = 3
        edge.harden_normals = True
    return obj


def box(mat, x, y, z, width, depth, height, bevel=0.005):
    points = [
        (x + i * width / 2, y + j * depth / 2, z + k * height / 2)
        for k in (-1, 1)
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    sides = [(i, (i + 1) % 4, (i + 1) % 4 + 4, i + 4) for i in range(4)]
    mesh(mat, points, sides + [(3, 2, 1, 0), (4, 5, 6, 7)], bevel)


def light(name, pos, power, color, size):
    lamp = bpy.data.lights.new(name, "POINT")
    lamp.energy = power
    lamp.color = color
    lamp.shadow_soft_size = size
    obj = bpy.data.objects.new(name, lamp)
    bpy.context.collection.objects.link(obj)
    obj.location = pos


def curtain(x, sign, width, gather, fabric):
    points, faces = [], []
    for i in range(25):
        z = i / 24
        span = width * (1 - gather * sin(pi * z**0.72))
        for j in range(97):
            t = j / 96
            u = 31.4 * t + 0.6 * sin(6 * z + t * 6)
            points.append(
                (
                    x + sign * (0.77 - t * span),
                    0.32 + 0.044 * sin(u) + 0.009 * cos(2 * u),
                    2.12 * z - 1.06,
                )
            )
            n = len(points) - 1
            if i and j:
                faces.append((n - 98, n - 97, n, n - 1))
    obj = mesh(fabric, points, faces)
    for face in obj.data.polygons:
        face.use_smooth = True


def room(x, index, wood, brass, white):
    wall = paint(
        "Plaster",
        [
            (0.35, 0.28, 0.18),
            (0.15, 0.21, 0.21),
            (0.19, 0.12, 0.09),
            (0.25, 0.32, 0.28),
        ][index],
    )
    box(wall, x, 2.2, 0, 2, 0.1, 2.4)
    for sign in [-1, 1]:
        box(wall, x + sign * 0.98, 1.1, 0, 0.05, 2.2, 2.4)
        box(white, x, 1.1, sign * 1.14, 1.95, 2.2, 0.04)
        box(wood, x, 2.04, sign * 0.91, 1.9, 0.12, 0.08)
    light("Warm bounce", (x + 0.19, 1.4, 0.52), 34, (1, 0.56, 0.26), 0.2)
    if index in (0, 3):
        # Recessed bookcase with cloth bindings and gilt spine bands.
        bindings = [
            paint("Binding", c)
            for c in [
                (0.13, 0.21, 0.14),
                (0.31, 0.08, 0.03),
                (0.46, 0.31, 0.14),
                (0.04, 0.10, 0.13),
            ]
        ]
        for i in range(4):
            z = i * 0.36 - 0.8
            box(wood, x - 0.33, 1.87, z, 1.01, 0.32, 0.038)
            for j in range(15):
                a = x - 0.79 + j * 0.062
                h = rng.uniform(0.19, 0.31)
                box(rng.choice(bindings), a, 1.83, z + h / 2 + 0.02, 0.06, 0.2, h)
                box(brass, a, 1.725, z + h - 0.03, 0.05, 0.01, 0.012)
    if index in (1, 3):
        for j in range(14 if index == 1 else 27):
            box(white, x, 0.2, 0.96 - j * 0.049, 1.6, 0.04, 0.033, 0.003)
        for sign in (-1, 1):
            box(wood, x + sign * 0.42, 0.17, 0.31, 0.009, 0.009, 1.45)
    if index != 3:
        cloth = paint(
            "Linen", [(0.63, 0.51, 0.35), (0.18, 0.25, 0.24), (0.72, 0.66, 0.54)][index]
        )
        curtain(x, -1, [0.57, 0.31, 0.86][index], [0.36, 0.13, 0.04][index], cloth)
        curtain(x, 1, [0.52, 0.36, 0.65][index], [0.28, 0.17, 0.03][index], cloth)
    if index in (0, 1):
        a = x + (0.16 if index == 0 else -0.18)
        box(brass, a, 1.26, 0.87, 0.013, 0.013, 0.58)
        bpy.ops.mesh.primitive_cone_add(
            vertices=40,
            radius1=0.18,
            radius2=0.078,
            depth=0.17,
            location=(a, 1.26, 0.56),
            end_fill_type="NOTHING",
        )
        bpy.context.object.data.materials.append(white)
        light("Pendant", (a, 1.26, 0.46), 9, (1, 0.64, 0.28), 0.056)
    if index != 2:
        a = x + [-0.27, 0.28, 0, 0.14][index]
        clay = paint("Terracotta", (0.37, 0.115, 0.053))
        box(wood, x, 0.17, -0.83, 1.7, 0.18, 0.04)
        bpy.ops.mesh.primitive_cone_add(
            vertices=32,
            radius1=0.081,
            radius2=0.112,
            depth=0.19,
            location=(a, 0.105, -0.72),
        )
        bpy.context.object.data.materials.append(clay)
        leaf = paint("Foliage", (0.056, 0.17, 0.031))
        for j in range(26):
            t = 2.4 * j
            r = rng.uniform(0.035, 0.25)
            bpy.ops.mesh.primitive_ico_sphere_add(
                subdivisions=2,
                location=(
                    a + r * 0.5 * sin(t),
                    0.1 + r * 0.5 * cos(t),
                    -0.53 - r * 0.29,
                ),
            )
            obj = bpy.context.object
            obj.scale = (0.033, 0.021, r * 0.48 + 0.08)
            obj.rotation_euler = (-r * 6, 0, -t)
            obj.data.materials.append(leaf)


def joinery(x, wood, brass, white):
    # The camera covers 2m square. Only the central 1.3m is the sash.
    for sign in (-1, 1):
        box(wood, x + sign * 0.594, 0, 0, 0.114, 0.18, 2)
        box(white, x + sign * 0.603, -0.09, 0, 0.094, 0.068, 2, 0.012)
        box(white, x + sign * 0.544, -0.034, 0, 0.046, 0.088, 2)
        box(white, x, -0.065, sign * 0.952, 1.13, 0.15, 0.1, 0.012)
        box(white, x, -0.027, sign * 0.463, 1.06, 0.037, 0.024)
    box(white, x, -0.028, 0, 0.032, 0.06, 1.84)
    box(white, x, -0.063, -0.015, 1.12, 0.1, 0.067)
    box(white, x, -0.115, 0.012, 1.12, 0.03, 0.022)
    box(brass, x, -0.11, 0.047, 0.089, 0.041, 0.044)
    box(brass, x + 0.038, -0.13, 0.073, 0.111, 0.028, 0.018)


def door(x, wood, brass):
    enamel = paint("Paint", (0.047, 0.124, 0.105))
    box(wood, x, 0.04, 0, 1.2, 0.1, 2)
    box(enamel, x, -0.025, 0, 1.05, 0.08, 2)
    for sign in (-1, 1):
        for z, h in [(-0.51, 0.61), (0.36, 0.72), (0.84, 0.14)]:
            for k, mat in enumerate([wood, enamel, wood, enamel]):
                box(
                    mat,
                    x + sign * 0.225,
                    -0.067 - k * 0.012,
                    z,
                    0.377 - k * 0.037,
                    0.025,
                    h - k * 0.031,
                    0.011,
                )
    box(brass, x, -0.1, -0.12, 0.326, 0.052, 0.085)
    box(wood, x, -0.13, -0.12, 0.27, 0.019, 0.034)
    box(brass, x, -0.096, 0.34, 0.079, 0.067, 0.158)
    bpy.ops.mesh.primitive_torus_add(
        major_radius=0.054,
        minor_radius=0.012,
        location=(x, -0.15, 0.30),
        rotation=(pi / 2, 0, 0),
    )
    bpy.context.object.data.materials.append(brass)
    bpy.ops.mesh.primitive_uv_sphere_add(
        radius=0.047, location=(x + 0.422, -0.124, -0.038)
    )
    bpy.context.object.data.materials.append(brass)


def street_joinery(wood, brass, white):
    # Three more matched pairs. Open panes retain alpha for the room pass.
    dark = paint("Anthracite aluminium", (0.049, 0.071, 0.084), 0.42)
    cream = paint("Painted timber", (0.88, 0.85, 0.74))
    blue = paint("Midnight blue", (0.025, 0.056, 0.124))
    red = paint("Oxide red", (0.30, 0.044, 0.028))
    glass = paint("Obscure glass", (0.16, 0.26, 0.32))
    oak = paint("Honey oak", (0.32, 0.155, 0.061))
    for x, frame in [(12, cream), (16, white), (20, dark)]:
        for side in (-1, 1):
            box(frame, x + side * 0.6, 0, 0, 0.1, 0.15, 2)
            box(frame, x, 0, side * 0.955, 1.1, 0.15, 0.09)
    # Six over six, putty bars and a projecting meeting rail.
    for side in (-1, 1):
        box(cream, 12 + side * 0.183, 0, 0, 0.029, 0.052, 1.82)
        box(cream, 12, 0, side * 0.47, 1.1, 0.052, 0.029)
    box(cream, 12, -0.038, 0, 1.1, 0.11, 0.081)
    box(brass, 12, -0.108, 0.032, 0.14, 0.034, 0.034)
    # Unequal casements with a top light, then a dark picture window.
    box(white, 16.187, 0, 0, 0.085, 0.14, 1.82)
    box(white, 15.82, 0, 0.51, 0.74, 0.13, 0.082)
    box(brass, 16.256, -0.09, -0.05, 0.024, 0.05, 0.15)
    box(dark, 19.74, 0, 0, 0.063, 0.14, 1.82)
    box(dark, 19.595, 0, 0.35, 0.29, 0.14, 0.056)
    for x, paintwork in [(14, blue), (18, red), (22, oak)]:
        box(wood, x, 0.03, 0, 1.13, 0.12, 2)
        box(paintwork, x, -0.046, 0, 0.972, 0.075, 2)
        for side in (-1, 1):
            box(paintwork, x + side * 0.45, -0.09, 0, 0.075, 0.048, 2)
        box(brass, x + 0.381, -0.132, 0, 0.068, 0.07, 0.19)
        box(brass, x + 0.316, -0.18, 0.035, 0.163, 0.036, 0.029)
    for side in (-1, 1):
        for z in (-0.48, 0.48):
            box(wood, 14 + side * 0.207, -0.09, z, 0.37, 0.022, 0.814)
            box(blue, 14 + side * 0.207, -0.107, z, 0.31, 0.035, 0.752, 0.016)
    box(brass, 14, -0.137, 0.022, 0.3, 0.044, 0.072)
    for row in range(3):
        box(glass, 18, -0.093, 0.23 + row * 0.251, 0.66, 0.035, 0.198)
        box(red, 18, -0.12, 0.23 + row * 0.251, 0.041, 0.05, 0.2)
        box(wood, 18, -0.093, -0.29 - row * 0.24, 0.72, 0.023, 0.028)
    box(dark, 22, -0.091, 0, 0.774, 0.027, 1.83)
    for i in range(9):
        box(oak, 21.66 + i * 0.085, -0.118, 0, 0.078, 0.044, 1.84)
    box(glass, 21.79, -0.152, 0.28, 0.128, 0.04, 1.16)
    # Plain one-over-one sashes on Marchmont Road and Hartington Place.
    # Alnwickhill Terrace has broad white casements with split top lights.
    for x in (24, 28):
        for side in (-1, 1):
            box(white, x + side * 0.604, 0, 0, 0.092, 0.161, 2)
            box(white, x, 0, side * 0.954, 1.124, 0.153, 0.092)
    box(white, 24, -0.045, -0.03, 1.13, 0.107, 0.073)
    box(white, 24, -0.11, 0.009, 1.13, 0.033, 0.026)
    box(white, 28, -0.024, 0.418, 1.14, 0.13, 0.092)
    box(white, 28, -0.021, 0.675, 0.062, 0.12, 0.46)
    for x, colour in [(26, dark), (30, white)]:
        box(wood, x, 0.03, 0, 1.12, 0.15, 2)
        box(colour, x, -0.064, 0, 0.968, 0.06, 1.99)
        for side in (-1, 1):
            box(colour, x + 0.458 * side, -0.089, 0, 0.055, 0.06, 2)
        box(brass, x, -0.125, -0.09, 0.34, 0.044, 0.065)
        box(brass, x + 0.36, -0.132, 0.02, 0.053, 0.06, 0.171)
        for side in (-1, 1):
            box(wood, x + 0.206 * side, -0.099, -0.553, 0.35, 0.019, 0.70)
            box(colour, x + 0.206 * side, -0.116, -0.553, 0.309, 0.034, 0.652)
    box(glass, 26, -0.099, 0.5, 0.689, 0.019, 0.773)
    box(dark, 26, -0.12, 0.5, 0.052, 0.04, 0.773)
    for side in (-1, 1):
        box(glass, 30 + 0.136 * side, -0.103, 0.518, 0.094, 0.028, 0.67)


def architecture(out):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    surfaces["configure_device"](scene)
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.film_transparent = True
    scene.world = bpy.data.worlds.new("Sky fill")
    scene.world.color = (0.27, 0.34, 0.45)
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = SIZE * 16
    scene.render.resolution_y = SIZE
    bpy.ops.object.camera_add(location=(15, -6, 0), rotation=(pi / 2, 0, 0))
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 32
    wood = paint("Walnut", (0.062, 0.031, 0.019))
    brass = paint("Brass", (0.75, 0.38, 0.09), 0.74)
    white = paint("Ivory", (0.79, 0.74, 0.62))
    for i in range(16):
        light(
            "Skylight",
            (i * 2 - 0.35, -1.65, 1.8),
            135 if i < 4 else 300,
            (0.96, 0.98, 1),
            0.68,
        )
    for i in range(4):
        room(2 * i, i, wood, brass, white)
    joinery(8, wood, brass, white)
    door(10, wood, brass)
    street_joinery(wood, brass, white)
    path = out / "joinery.png"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = "//joinery.png"
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "joinery.blend"), compress=True)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(path))
    pixels = np.empty(16 * SIZE * SIZE * 4, dtype="f4")
    image.pixels.foreach_get(pixels)
    tiles = np.split(pixels.reshape(SIZE, 16 * SIZE, 4), 16, axis=1)
    for tile in tiles:
        if not np.isfinite(tile).all() or tile[:, :, :3].std() < 0.02:
            raise ValueError("Invalid architectural bake")
        # Blender's PNG pixel buffer holds display values with straight alpha.
        # Filter the isolated frame in premultiplied form.
        tile[:, :, :3] *= tile[:, :, 3:]
        yield tile


def architecture_pack(out):
    out.mkdir(exist_ok=True, parents=True)
    print("Blender", bpy.app.version_string, flush=True)
    grain = surfaces["bake_grain"](SIZE)
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "mineral.blend"), compress=True)
    data = bytearray(b"EMT5")
    for layer in range(4):
        surfaces["append_mips"](data, surfaces["material"](grain, layer))
    openings = list(architecture(out))
    # Keep the whole editable study. Only export the frames with matches in
    # the joinery survey and the locally supported glazed door relief.
    for tile in openings[:4] + openings[14:16]:
        surfaces["append_mips"](data, tile)
    # Low-frequency cloud cover, local detail, grain and rain streaks.
    a, b, c = grain.transpose(2, 0, 1)
    streaks = sum(np.roll(b, k, axis=0) for k in range(28)) / 28
    weather = np.stack((a, b, c, streaks / streaks.std()), axis=2)
    surfaces["append_mips"](data, (0.5 + 0.16 * weather).clip(0, 1))
    return data, grain, openings[6:14:2]
