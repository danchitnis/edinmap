"""Build the Edinburgh EMT5 city materials and embedded section meshes.

In Blender: --background --factory-startup --python-exit-code 1
--python tools/bake-city.py -- OUTPUT_DIR
"""

import runpy
import struct
import sys
from math import tau
from pathlib import Path

import bpy
import numpy as np

street = runpy.run_path(str(Path(__file__).with_name("bake-streets.py")))
pack = street["pack"]
append = street["surfaces"]["append_mips"]


def countryside(grain):
    """Periodic Cycles mineral samples, in the order used by scene.wgsl."""
    rng = np.random.default_rng(6193)
    n = len(grain)
    y, x = (np.indices((n, n)) + 0.5) / n
    cloud, mid, grit = grain.transpose(2, 0, 1)
    # 17. Roughcast and lime render. Chips break through close to the base.
    edge, seed = street["cells"](x, y, 142, rng)
    pits = np.clip(-grit - 1.25, 0, 1)
    plaster = 0.084 * grit + 0.09 * mid - 0.18 * pits + 0.12 * (seed - 0.5)
    yield pack(1 + plaster, 0.54 * plaster, 0.84 + 0.085 * mid)
    # 18. Standing seams, with folded edges and small fasteners.
    rib = np.abs((x * 8 + 0.5) % 1 - 0.5)
    fold = np.clip(1 - rib * 23, 0, 1)
    rivet = np.hypot(rib - 0.084, abs(y * 8 % 1 - 0.5)) < 0.043
    oil = 0.049 * mid + 0.015 * grit + 0.05 * cloud
    yield pack(
        1 + oil - 0.29 * fold - 0.16 * rivet,
        0.34 * fold + 0.15 * rivet + 0.08 * oil,
        0.44 + oil,
    )
    # 19. Fine gravel, sand and compacted mineral soil.
    fleck = (seed - 0.5) * np.clip(edge * 6, 0, 1)
    soil = 0.09 * mid + 0.056 * cloud + 0.092 * grit + 0.46 * fleck
    yield pack(1 + soil, 0.44 * soil, 0.83 - 0.12 * cloud)
    # 20. Tufted grass with wind-combed blades and patches of dry thatch.
    blades = np.roll(grit, 1, 0) + grit + np.roll(grit, -1, 0)
    tuft = 0.16 * mid + 0.075 * cloud + 0.068 * blades + 0.063 * grit
    yield pack(1 + tuft, 0.42 * tuft, 0.94 + 0.026 * mid)
    # 21. Weathered exposed rock.
    crack, mineral = street["cells"](x + 0.035 * mid, y + 0.023 * cloud, 7, rng)
    joint = np.exp(-23 * crack)
    stone = 0.12 * mid + 0.06 * grit + 0.16 * cloud + 0.26 * (mineral - 0.5)
    yield pack(
        1 + stone - 0.51 * joint, 0.36 * stone - 0.29 * joint, 0.71 + 0.093 * mid
    )
    # 22. Two wind directions in the Forth. Integer harmonics close each edge.
    wave = np.zeros_like(x)
    for i in range(32):
        u, v = rng.integers(-18, 19), rng.integers(5, 55)
        wave += np.sin(tau * (u * x + v * y + rng.random()) + 0.32 * mid) / (
            1 + 0.035 * v
        )
    wave /= wave.std()
    yield pack(1 + 0.061 * wave, 0.096 * wave, 0.19 + 0.038 * mid)
    # 23. Angular granite ballast, distinct from road aggregate.
    boundary, chip = street["cells"](x + 0.002 * grit, y + 0.002 * mid, 50, rng)
    gap = np.exp(-12 * boundary)
    yield pack(
        1.1 + 0.55 * (chip - 0.5) - 0.59 * gap + 0.09 * grit,
        0.26 * chip - 0.23 * gap,
        0.8 + 0.06 * mid,
    )


def sections():
    """Blender section library, extruded in metres along the façade.

    A symmetric section straddles the wall plane. This also works on
    courtyard rings and on walls whose winding changes at an open close.
    """
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stone, light, shade, zinc, iron = 0xA79782, 0xC7B9A4, 0x786E62, 0x677076, 0x363E41
    # Each row describes the elevation, projection and face colour.
    profiles = {
        "Sandstone cornice": [
            (-0.34, 0.046, shade),
            (-0.30, 0.085, stone),
            (-0.18, 0.085, light),
            (-0.12, 0.17, shade),
            (-0.09, 0.17, light),
            (-0.056, 0.225, stone),
            (0, 0.225, stone),
        ],
        "Eaves and gutter": [
            (-0.23, 0.064, shade),
            (-0.12, 0.064, iron),
            (-0.105, 0.106, zinc),
            (-0.058, 0.15, iron),
            (0, 0.151, iron),
        ],
        "Metal coping": [
            (-0.21, 0.062, iron),
            (-0.118, 0.064, zinc),
            (-0.1, 0.118, zinc),
            (-0.012, 0.118, iron),
            (0, 0.104, iron),
        ],
        "String course": [
            (-0.16, 0.037, shade),
            (-0.11, 0.069, stone),
            (-0.062, 0.11, light),
            (0, 0.11, stone),
        ],
        "Sill": [
            (-0.14, 0.063, shade),
            (-0.103, 0.125, stone),
            (-0.028, 0.14, light),
            (0, 0.072, stone),
        ],
        "Rainwater pipe": [
            (0, 0.049, iron),
            (0.053, 0.054, zinc),
            (0.064, 0.068, iron),
            (0.077, 0.052, iron),
            (0.84, 0.052, zinc),
            (0.854, 0.068, iron),
            (0.868, 0.052, iron),
            (1, 0.052, iron),
        ],
    }
    result = bytearray(b"KIT1")
    for slot, (name, profile) in enumerate(profiles.items()):
        vertices, faces, colours = [], [], []
        for j, (height, radius, colour) in enumerate(profile):
            if name == "Rainwater pipe":
                ring = [
                    (0.061 * np.cos(tau * i / 8), 0.102 * np.sin(tau * i / 8), height)
                    for i in range(8)
                ]
                ring = [(a * radius / 0.052, b * radius / 0.052, h) for a, b, h in ring]
            else:
                ring = [
                    (-0.5, -radius, height),
                    (0.5, -radius, height),
                    (0.5, radius, height),
                    (-0.5, radius, height),
                ]
            n = len(ring)
            vertices.extend(ring)
            if j:
                for i in range(n):
                    a = (j - 1) * n + i
                    b = (j - 1) * n + (i + 1) % n
                    faces.append((a, b, b + n, a + n))
                    colours.append(profile[j - 1][2])
        faces.extend(
            [tuple(reversed(range(n))), tuple(range(len(vertices) - n, len(vertices)))]
        )
        colours.extend([profile[0][2], profile[-1][2]])
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(vertices, [], faces)
        if mesh.validate():
            raise ValueError(name)
        palette = list(dict.fromkeys(colours))
        for c in palette:
            mat = bpy.data.materials.new(f"{c:06x}")
            mat.diffuse_color = (
                *[((c >> shift & 255) / 255) ** 2.2 for shift in (16, 8, 0)],
                1,
            )
            mesh.materials.append(mat)
        for poly, c in zip(mesh.polygons, colours, strict=True):
            poly.material_index = palette.index(c)
        obj = bpy.data.objects.new(name, mesh)
        obj.location = (slot * 1.45, 0, 0)
        bpy.context.collection.objects.link(obj)
        mesh.update()
        mesh.calc_loop_triangles()
        result.extend(struct.pack("<I", len(mesh.loop_triangles) * 72))
        for tri in mesh.loop_triangles:
            for v in tri.vertices:
                x, y, z = mesh.vertices[v].co
                result.extend(
                    struct.pack("<3fI2f", x, z, -y, palette[tri.material_index], 0, 0)
                )
    return result


def main(out):
    data, grain, openings = street["architecture"]["architecture_pack"](out)
    for tile in street["materials"](grain):
        append(data, tile)
    append(data, street["crown"](out))
    for tile in countryside(grain):
        if not np.isfinite(tile).all() or tile[:, :, 0].std() < 0.015:
            raise ValueError("Invalid city material")
        append(data, tile)
    for tile in openings:
        append(data, tile)
    assert len(data) == 4 + 28 * 1398100
    data.extend(sections())
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "sections.blend"), compress=True)
    (out / "materials.bin").write_bytes(data)
    print(
        "Edinburgh EMT5 · 28 materials and 6 sections ·", len(data), "bytes", flush=True
    )


if __name__ == "__main__":
    main(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
