"""Cycles mineral grain, surface channels and mip filtering for bake-city.py."""

import sys

import bpy
import numpy as np


def configure_device(scene):
    prefs = bpy.context.preferences.addons["cycles"].preferences
    if sys.platform == "darwin":
        prefs.compute_device_type = "METAL"
        for device in prefs.get_devices_for_type("METAL"):
            device.use = device.type == "METAL"
            if device.use:
                scene.cycles.device = "GPU"
                print("Cycles Metal:", device.name, flush=True)


def append_mips(data, tile):
    while True:
        data.extend(np.rint(tile * 255).astype("u1").tobytes())
        if len(tile) == 1:
            break
        n = len(tile) // 2
        tile = tile.reshape(n, 2, n, 2, 4).mean(axis=(1, 3))


def bake_grain(size):
    """Sample Blender fractal noise on a torus so both texture axes repeat."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 1
    scene.render.bake.margin = 0
    configure_device(scene)
    bpy.ops.mesh.primitive_plane_add()
    mat = bpy.data.materials.new("Weathered mineral")
    bpy.context.object.data.materials.append(mat)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    link = mat.node_tree.links.new

    def node(kind):
        return nodes.new("ShaderNode" + kind)

    def math(op, value, factor=1):
        n = node("Math")
        n.operation = op
        link(value, n.inputs[0])
        n.inputs[1].default_value = factor
        return n.outputs[0]

    uv = node("SeparateXYZ")
    link(node("TexCoord").outputs["UV"], uv.inputs[0])
    coords = []
    for axis in (uv.outputs[0], uv.outputs[1]):
        angle = math("MULTIPLY", axis, 2 * np.pi)
        coords.extend([math("SINE", angle), math("COSINE", angle)])
    xyz = node("CombineXYZ")
    for src, dst in zip(coords[:3], xyz.inputs):
        link(src, dst)
    rgb = node("CombineColor")
    for channel, scale in enumerate((1.7, 8.0, 38.0)):
        noise = node("TexNoise")
        noise.noise_dimensions = "4D"
        noise.inputs["Scale"].default_value = scale
        noise.inputs["Detail"].default_value = 5
        noise.inputs["Roughness"].default_value = 0.63
        link(xyz.outputs[0], noise.inputs["Vector"])
        link(coords[3], noise.inputs["W"])
        link(noise.outputs["Fac"], rgb.inputs[channel])
    emit = node("Emission")
    link(rgb.outputs[0], emit.inputs["Color"])
    link(emit.outputs[0], node("OutputMaterial").inputs["Surface"])
    image = bpy.data.images.new("Mineral", size, size, float_buffer=True, is_data=True)
    target = node("TexImage")
    target.image = image
    nodes.active = target
    bpy.ops.object.bake(type="EMIT")
    pixels = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    grain = pixels.reshape(size, size, 4)[:, :, :3]
    if not np.isfinite(grain).all() or grain.std(axis=(0, 1)).min() < 0.015:
        raise ValueError("Empty or invalid Cycles bake")
    return (grain - grain.mean(axis=(0, 1))) / grain.std(axis=(0, 1))


def material(grain, layer):
    # Unit counts per tile, joint width, relief depth and surface roughness.
    nx, ny, gap, depth, rough = [
        (6, 10, 0.021, 0.30, 0.80),  # sandstone
        (12, 16, 0.020, 0.34, 0.55),  # slate
        (12, 24, 0.038, 0.23, 0.84),  # brick
        (6, 8, 0.016, 0.26, 0.74),  # paving
    ][layer]
    size = len(grain)
    y, x = (np.indices((size, size)) + 0.5) / size
    cloud, vein, grit = np.roll(grain, layer * 67, axis=1).transpose(2, 0, 1)
    rng = np.random.default_rng(721 + layer)
    wear = (0.007 * vein + 0.004 * grit) * (0.35 if layer == 1 else 1)
    v = y * ny + wear
    row = np.floor(v).astype(int) % ny
    u = x * nx + row % 2 * 0.5 + wear
    if layer == 0:
        # Different lengths of stone in each course, including at the wrap.
        u += rng.uniform(-0.18, 0.18, ny)[row] + 0.16 * np.sin(
            2 * np.pi * (x + row / ny)
        )
    col = np.floor(u).astype(int) % nx
    block = rng.uniform(-1, 1, (ny, nx))[row, col]
    edge = np.minimum((0.5 - abs(u % 1 - 0.5)) * ny / nx, 0.5 - abs(v % 1 - 0.5))
    face = np.clip((edge - gap * 0.3) / (gap * 1.6), 0, 1)
    face = face**2 * (3 - 2 * face)
    stain = 0.051 * cloud + 0.043 * vein + 0.046 * grit
    relief = depth * face + 0.043 * vein + 0.022 * grit
    tone = 1 + stain + 0.135 * block
    if layer == 1:
        relief = face * (0.10 + 0.25 * (v % 1)) + 0.013 * vein
        tone = 0.93 + 0.14 * (v % 1) + 0.11 * block + stain * 0.56
    joint = 1.12 if layer == 2 else 0.59
    tone = joint + face * (tone - joint)
    slopes = [(np.roll(relief, 1, a) - np.roll(relief, -1, a)) for a in (1, 0)]
    return np.stack(
        (
            tone * 0.5,
            0.5 + slopes[0],
            0.5 + slopes[1],
            rough + 0.06 * vein + 0.08 * (1 - face),
        ),
        axis=2,
    ).clip(0, 1)
