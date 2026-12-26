"""Street surface and foliage layers for bake-city.py."""

import runpy
from math import cos, sin, tau
from pathlib import Path

import bpy
import numpy as np

architecture = runpy.run_path(str(Path(__file__).with_name("bake-architecture.py")))
surfaces = architecture["surfaces"]
SIZE = architecture["SIZE"]


def pack(tone, height, roughness):
    dx, dy = (np.roll(height, 1, axis) - np.roll(height, -1, axis) for axis in (1, 0))
    return np.stack((tone * 0.5, 0.5 + dx, 0.5 + dy, roughness), axis=2).clip(0, 1)


def cells(x, y, n, rng):
    """Periodic cellular fracture lines and per-cell inclusions."""
    x, y = x * n, y * n
    u, v = np.floor(x).astype(int), np.floor(y).astype(int)
    sites = rng.uniform(0.09, 0.91, (n, n, 3))
    first = second = np.full(x.shape, 10.0)
    value = np.zeros_like(x)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            a, b, t = sites[(v + j) % n, (u + i) % n].transpose(2, 0, 1)
            dist = np.hypot(x - u - i - a, y - v - j - b)
            value = np.where(dist < first, t, value)
            second = np.minimum(second, np.maximum(first, dist))
            first = np.minimum(first, dist)
    return second - first, value


def materials(grain):
    rng = np.random.default_rng(742)
    y, x = (np.indices((SIZE, SIZE)) + 0.5) / SIZE
    cloud, mid, grit = grain.transpose(2, 0, 1)
    # Worn tar, aggregate and intermittent hairline fractures in a 3 metre patch.
    line, _ = cells(
        x + 0.008 * mid + 0.002 * grit, y + 0.01 * cloud + 0.003 * grit, 5, rng
    )
    chip, stone = cells(x, y, 168, rng)
    crack = np.clip(1 - line * 36, 0, 1) * np.clip(0.35 - cloud * 0.9, 0, 1)
    pebble = (stone - 0.52) * np.minimum(chip * 5, 1)
    fleck = np.maximum(0, grit - 1.38)
    tone = (
        0.95
        + 0.65 * pebble
        + 0.26 * fleck
        + 0.065 * grit
        + 0.055 * mid
        + 0.04 * cloud
        - 0.52 * crack
    )
    yield pack(
        tone,
        0.18 * pebble + 0.059 * grit + 0.03 * mid - 0.22 * crack,
        0.64 + 0.084 * cloud - 0.16 * pebble + 0.18 * crack,
    )
    # Staggered, rounded granite setts and larger sawn flags, in metres.
    for flags, nx, ny in ((False, 10, 15), (True, 5, 7)):
        warp = 0.017 * mid + 0.013 * grit if not flags else 0.003 * mid + 0.002 * grit
        v = y * ny + warp
        row = np.floor(v).astype(int) % ny
        u = x * nx + row % 2 * 0.5 + warp * 0.72
        u += rng.uniform(-0.13, 0.13, ny)[row] + 0.14 * np.sin(tau * (x + row / ny))
        block = rng.uniform(-1, 1, (ny, nx))[row, np.floor(u).astype(int) % nx]
        a, b = abs(u % 1 - 0.5) * ny / nx, abs(v % 1 - 0.5)
        radius = 0.04 if flags else 0.14
        edge = radius - np.hypot(
            np.maximum(a - 0.5 * ny / nx + radius, 0), np.maximum(b - 0.5 + radius, 0)
        )
        edge -= np.maximum(0, -mid - 1.2) * (0.011 if flags else 0.039)
        face = np.clip((edge - 0.005) / (0.027 if flags else 0.088), 0, 1)
        crown = np.sqrt(np.clip(face, 0, 1)) * (1.0 - 0.27 * b * b - 0.13 * a * a)
        tint = 1 + 0.18 * block + 0.065 * mid + 0.078 * grit + 0.066 * cloud
        if flags:
            tint -= 0.38 * crack
        joint = 0.35 + 0.065 * mid + 0.047 * grit
        tone = joint + face * (tint - joint)
        yield pack(
            tone,
            crown * (0.39 if flags else 0.65)
            + 0.042 * mid
            + 0.032 * grit
            - 0.13 * crack * flags,
            0.93 - 0.34 * face + 0.07 * mid - 0.075 * block,
        )
    # Longitudinal grain shared between sawn oak, bark and chipped paint.
    w = y + 0.004 * cloud + 0.002 * mid
    fibres = np.sin(tau * 88 * w) + 0.8 * np.sin(tau * (34 * w + 0.02 * grit))
    streak = sum(np.roll(grit, k, axis=1) for k in range(21)) / 5
    groove = np.maximum(-streak - 0.6, 0)
    yield pack(
        1 + 0.094 * fibres + 0.081 * cloud + 0.064 * grit - 0.34 * groove,
        0.032 * fibres + 0.027 * grit - 0.15 * groove,
        0.54 + 0.1 * mid + 0.18 * groove,
    )
    # Short blades and clumps of turf.
    blade = np.roll(grit, 1, axis=0) * 0.55 + grit + 0.33 * np.roll(grit, -1, axis=0)
    yield pack(
        0.93 + 0.14 * cloud + 0.099 * mid + 0.158 * blade,
        0.11 * blade + 0.062 * mid,
        0.85 + 0.064 * cloud,
    )


def crown(out):
    """Render a transparent spray of folded leaves and branching stems."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    surfaces["configure_device"](scene)
    scene.cycles.samples = 20
    scene.cycles.max_bounces = 3
    scene.cycles.use_denoising = True
    scene.render.film_transparent = True
    scene.world = bpy.data.worlds.new("Skylight")
    scene.world.color = (0.55, 0.63, 0.74)
    scene.view_settings.view_transform = "AgX"
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = scene.render.resolution_y = SIZE
    bpy.ops.object.camera_add(location=(0, 0, 5))
    scene.camera = bpy.context.object
    scene.camera.data.type = "ORTHO"
    scene.camera.data.ortho_scale = 2
    bpy.ops.object.light_add(type="AREA", location=(-0.8, 1.8, 2.1))
    lamp = bpy.context.object
    lamp.rotation_euler = (-lamp.location).to_track_quat("-Z", "Y").to_euler()
    lamp.data.energy = 220
    lamp.data.size = 1.1
    rng = np.random.default_rng(876)
    vertices, faces, indices = [], [], []

    def stem(a, b, r):
        axis = b - a
        side = np.cross(axis, [0, 0, 1])
        side /= np.linalg.norm(side)
        other = np.cross(axis, side) / np.linalg.norm(axis)
        start = len(vertices)
        for p, width in ((a, r), (b, 0.39 * r)):
            for j in range(4):
                vertices.append(
                    p + width * (side * cos(j * tau / 4) + other * sin(j * tau / 4))
                )
        for j in range(4):
            k = (j + 1) % 4
            faces.append([start + j, start + k, start + k + 4, start + j + 4])
            indices.append(0)

    def leaf(p, colour):
        angle = rng.uniform(0, tau)
        size = rng.uniform(0.029, 0.058)
        tip = np.array([cos(angle), sin(angle), rng.uniform(-0.85, 0.85)]) * size
        side = np.array([-sin(angle), cos(angle), rng.uniform(-1, 1)]) * size * 0.43
        bend = np.array([0, 0, 0.21 * size])
        i = len(vertices)
        vertices.extend(
            (
                p - tip,
                p - 0.33 * tip + side,
                p + 0.36 * tip + 0.75 * side,
                p + tip,
                p + 0.36 * tip - 0.75 * side,
                p - 0.33 * tip - side,
                p + bend,
            )
        )
        for j in range(6):
            faces.append([i + j, i + (j + 1) % 6, i + 6])
            indices.append(colour)

    root = np.array([0, -0.72, -0.04])
    for i in range(13):
        angle = i * 2.4
        axis = np.array([cos(angle), sin(angle), rng.uniform(-0.5, 0.5)])
        fork = axis * rng.uniform(0.21, 0.38)
        stem(root, fork, 0.019)
        for j in range(5):
            centre = fork + axis * rng.uniform(0.03, 0.37) + rng.normal(0, 0.099, 3)
            centre[:2] = np.clip(centre[:2], -0.66, 0.66)
            stem(fork, centre, 0.008)
            colour = int(rng.integers(1, 4))
            for k in range(5):
                twig = centre + rng.normal(0, 0.079, 3)
                twig[:2] = np.clip(twig[:2], -0.78, 0.78)
                stem(centre, twig, 0.0038)
                for _ in range(17):
                    pos = twig + rng.normal(0, 0.063, 3)
                    if abs(pos[:2]).max() < 0.93:
                        leaf(pos, colour + int(rng.integers(0, 2)))
    mesh = bpy.data.meshes.new("Foliage")
    mesh.from_pydata(vertices, [], faces)
    for i, c in enumerate(
        (
            (0.083, 0.045, 0.018),
            (0.061, 0.127, 0.021),
            (0.125, 0.224, 0.032),
            (0.177, 0.285, 0.051),
            (0.27, 0.36, 0.068),
        )
    ):
        mesh.materials.append(architecture["paint"](str(i), c))
    mesh.polygons.foreach_set("material_index", np.asarray(indices, dtype=np.int32))
    bpy.context.collection.objects.link(bpy.data.objects.new("Lime", mesh))
    path = out / "foliage.png"
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.filepath = "//foliage.png"
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "foliage.blend"), compress=True)
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    pixels = np.empty((SIZE, SIZE, 4), dtype="f4")
    bpy.data.images.load(str(path)).pixels.foreach_get(pixels.ravel())
    if not 0.15 < pixels[:, :, 3].mean() < 0.85 or not np.isfinite(pixels).all():
        raise ValueError("Invalid foliage coverage")
    pixels[:, :, :3] *= pixels[:, :, 3:]
    return pixels
