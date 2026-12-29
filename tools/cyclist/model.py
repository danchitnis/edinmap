"""Blender background authoring script. Coordinates in metres, +Y forward."""

import json
import sys
from itertools import pairwise
from math import atan2, cos, pi, sin, sqrt
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

if "--" not in sys.argv or sys.argv.index("--") != len(sys.argv) - 2:
    raise ValueError("Pass one output directory after --")
out = Path(sys.argv[-1])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}
black, rubber, silver, white = "182234", "141922", "98adbb", "f3f4ed"
teal, navy, coral, skin = "10b9b6", "193452", "ff582d", "c48260"
vertices, indices = [], []
parts = {}


def mesh(name, points, faces, colour, bone):
    data = bpy.data.meshes.new(name)
    data.from_pydata(points, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    scene.collection.objects.link(obj)
    rgb = list(bytes.fromhex(colour))
    if colour not in materials:
        mat = bpy.data.materials.new(colour)
        mat.diffuse_color = [pow(v / 255, 2.2) for v in rgb] + [1]
        mat.use_nodes = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = mat.diffuse_color
        bsdf.inputs["Roughness"].default_value = 0.63 if colour != silver else 0.25
        materials[colour] = mat
    data.materials.append(materials[colour])
    obj["joint"] = bone
    parts.setdefault(bone, []).append(obj)
    for face in data.polygons:
        face.use_smooth = True
    first = len(vertices) // 10
    for v in data.vertices:
        for xyz, scale in [(v.co, 1000), (v.normal, 127)]:
            vertices.extend(round(t * scale) for t in (xyz.x, xyz.z, -xyz.y))
        vertices.extend(rgb + [bone])
    for t in data.loop_triangles:
        indices.extend(first + i for i in t.vertices)


def loft(name, rings, color, part=0, n=16):
    # Oval cross-sections (height, forward displacement, width, depth, x).
    points = [
        (x + a * cos(i * 2 * pi / n), y + b * sin(i * 2 * pi / n), z)
        for z, y, a, b, x in rings
        for i in range(n)
    ]
    faces = [
        (k + i, k + (i + 1) % n, k + n + (i + 1) % n, k + n + i)
        for k in range(0, len(points) - n, n)
        for i in range(n)
    ]
    mesh(
        name,
        points,
        faces + [list(reversed(range(n))), list(range(len(points) - n, len(points)))],
        color,
        part,
    )


def oval(name, pos, radii, color, part=0):
    x, y, z = pos
    a, b, c = radii
    loft(
        name,
        [
            (z + c * sin(t), y, a * cos(t), b * cos(t), x)
            for t in [(i / 10 - 0.5) * 3.13 for i in range(11)]
        ],
        color,
        part,
    )


def tube(name, p, q, r, color, part=0, end=None, n=10):
    p, q = Vector(p), Vector(q)
    axis = (q - p).normalized()
    a = axis.orthogonal().normalized()
    b = axis.cross(a)
    points = [
        c + s * (a * cos(i * 2 * pi / n) + b * sin(i * 2 * pi / n))
        for c, s in [(p, r), (q, end or r)]
        for i in range(n)
    ]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    mesh(
        name,
        points,
        faces + [list(reversed(range(n))), list(range(n, 2 * n))],
        color,
        part,
    )


def hoop(x, y, z, r, width, color, bone):
    points = []
    for i in range(72):
        for j in range(8):
            t = i * pi / 36
            u = j * pi / 4
            d = r + width * cos(u)
            points.append((x + width * sin(u), y + d * cos(t), z + d * sin(t)))
    mesh(
        "Rim",
        points,
        [
            (
                8 * i + j,
                8 * ((i + 1) % 72) + j,
                8 * ((i + 1) % 72) + (j + 1) % 8,
                8 * i + (j + 1) % 8,
            )
            for i in range(72)
            for j in range(8)
        ],
        color,
        bone,
    )


for wheel, y in [(1, -0.425), (2, 0.585)]:
    for r, w, c in [
        (0.326, 0.015, rubber),
        (0.31, 0.006, "bea279"),
        (0.291, 0.019, black),
        (0.273, 0.004, silver),
    ]:
        hoop(0, y, 0.341, r, w, c, wheel)
    tube("Hub", (-0.07, y, 0.341), (0.07, y, 0.341), 0.021, silver, wheel)
    for i in range(24):
        t = pi * i / 12
        tube(
            "Spoke",
            (0.033 * (-1) ** i, y, 0.341),
            (0, y + 0.28 * cos(t), 0.341 + 0.28 * sin(t)),
            0.0016,
            silver,
            wheel,
            n=5,
        )


# Sweep elliptical sections along the centreline of a limb or frame member.
# Catmull-Rom interpolation preserves the silhouette at each measured station.
def spline(rows, sub=3):
    vals = [Vector(v) for v in rows]
    for idx in range(len(rows) - 1):
        a, b, c, d = (
            vals[min(len(rows) - 1, max(0, j))] for j in range(idx - 1, idx + 3)
        )
        for j in range(sub):
            t = j / sub
            yield b + 0.5 * t * (
                c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * b - a - 3 * c + d))
            )
    yield vals[-1]


def sweep(name, rows, c, part=0, n=18, sub=3, axis=(1, 0, 0)):
    stations = list(spline(rows, sub))
    points = []
    for i, row in enumerate(stations):
        t = Vector(
            (stations[min(len(stations) - 1, i + 1)] - stations[max(0, i - 1)])[:3]
        ).normalized()
        u = t.cross(Vector(axis)).normalized()
        v = u.cross(t)
        for j in range(n):
            a = j * 2 * pi / n
            points.append(Vector(row[:3]) + row[3] * cos(a) * v + row[4] * sin(a) * u)
    faces = [
        (i + j, i + (j + 1) % n, i + n + (j + 1) % n, i + n + j)
        for i in range(0, len(points) - n, n)
        for j in range(n)
    ]
    mesh(
        name,
        points,
        faces + [list(reversed(range(n))), list(range(len(points) - n, len(points)))],
        c,
        part,
    )


def cable(name, path, r, c, part=0):
    pts = list(spline(path))
    for a, b in pairwise(pts):
        tube(name, a, b, r, c, part, n=6)


# A dropped-stay race frame, aero down tube and recessed bottle bosses.
ink = "102639"
ice = "b6f3dc"
sweep(
    "Seat tube",
    [
        (0, 0, 0.285, 0.035, 0.031),
        (0, -0.061, 0.482, 0.019, 0.027),
        (0, -0.14, 0.74, 0.018, 0.03),
        (0, -0.154, 0.799, 0.017, 0.024),
    ],
    teal,
)
sweep(
    "Seatpost",
    [(0, -0.152, 0.786, 0.014, 0.022), (0, -0.192, 0.929, 0.012, 0.018)],
    ink,
)
sweep(
    "Downtube",
    [
        (0, 0, 0.286, 0.038, 0.035),
        (0, 0.064, 0.336, 0.027, 0.04),
        (0, 0.31, 0.556, 0.022, 0.044),
        (0, 0.449, 0.704, 0.026, 0.041),
        (0, 0.456, 0.756, 0.024, 0.033),
    ],
    teal,
)
sweep(
    "Top tube",
    [
        (0, -0.15, 0.769, 0.017, 0.012),
        (0, -0.094, 0.775, 0.017, 0.017),
        (0, 0.315, 0.806, 0.019, 0.021),
        (0, 0.432, 0.81, 0.026, 0.023),
    ],
    teal,
)
sweep(
    "Head tube",
    [
        (0, 0.472, 0.675, 0.026, 0.029),
        (0, 0.457, 0.733, 0.023, 0.035),
        (0, 0.422, 0.846, 0.026, 0.027),
    ],
    ink,
)
tube("Stem", (0, 0.424, 0.84), (0, 0.412, 0.892), 0.018, black)
tube("Stem", (0, 0.412, 0.892), (0, 0.546, 0.918), 0.018, black)
tube("Aero bar", (-0.205, 0.546, 0.918), (0.205, 0.546, 0.918), 0.015, black)
sweep(
    "Saddle",
    [
        (0, -0.303, 0.944, 0.038, 0.008),
        (0, -0.267, 0.946, 0.077, 0.015),
        (0, -0.205, 0.938, 0.067, 0.016),
        (0, -0.123, 0.936, 0.031, 0.014),
        (0, -0.05, 0.934, 0.018, 0.011),
    ],
    rubber,
)
oval("Light", (0, -0.218, 0.889), (0.021, 0.013, 0.035), black)
for j in range(3):
    oval("LED", (0, -0.231, 0.874 + j * 0.014), (0.015, 0.005, 0.005), "ff2731")
for s in [-1, 1]:
    x = s * 0.06
    cable(
        "Saddle rails",
        [
            (s * 0.034, -0.262, 0.939),
            (s * 0.022, -0.216, 0.915),
            (s * 0.022, -0.127, 0.918),
            (s * 0.012, -0.1, 0.936),
        ],
        0.003,
        silver,
    )
    sweep(
        "Wishbone",
        [
            (x, -0.425, 0.341, 0.012, 0.016),
            (s * 0.051, -0.36, 0.423, 0.008, 0.014),
            (s * 0.033, -0.212, 0.612, 0.008, 0.012),
            (0, -0.113, 0.696, 0.014, 0.014),
        ],
        ink,
    )
    sweep(
        "Chain stay",
        [
            (x, -0.425, 0.341, 0.012, 0.015),
            (s * 0.049, -0.283, 0.313, 0.01, 0.014),
            (s * 0.035, -0.082, 0.289, 0.013, 0.026),
            (s * 0.02, 0, 0.285, 0.018, 0.034),
        ],
        teal,
    )
    sweep(
        "Blade",
        [
            (s * 0.053, 0.585, 0.341, 0.009, 0.012),
            (s * 0.043, 0.556, 0.435, 0.008, 0.018),
            (s * 0.034, 0.488, 0.645, 0.011, 0.028),
            (s * 0.022, 0.471, 0.683, 0.015, 0.027),
            (0, 0.46, 0.706, 0.02, 0.024),
        ],
        teal,
    )
    x = s * 0.205
    sweep(
        "Drops",
        [
            (s * 0.154, 0.546, 0.918, 0.015, 0.015),
            (s * 0.199, 0.555, 0.918, 0.016, 0.016),
            (x, 0.61, 0.916, 0.016, 0.016),
            (x, 0.648, 0.882, 0.017, 0.017),
            (x, 0.645, 0.836, 0.017, 0.017),
            (x, 0.613, 0.802, 0.016, 0.016),
            (x, 0.52, 0.776, 0.016, 0.016),
        ],
        rubber,
    )
    sweep(
        "Brake hood",
        [
            (x, 0.572, 0.92, 0.018, 0.018),
            (x, 0.617, 0.933, 0.022, 0.021),
            (x, 0.639, 0.961, 0.018, 0.017),
            (x, 0.641, 0.972, 0.012, 0.012),
        ],
        black,
    )
    cable(
        "Lever", [(x, 0.653, 0.938), (x, 0.66, 0.894), (x, 0.67, 0.846)], 0.007, silver
    )
    cable(
        "Hose",
        [
            (x, 0.612, 0.9),
            (s * 0.153, 0.54, 0.844),
            (s * 0.055, 0.43, 0.834),
            (0, 0.452, 0.762),
        ],
        0.002,
        black,
    )
    for j in range(8):
        tube(
            "Tape",
            (x, 0.525 + j * 0.009, 0.777 + j * 0.0024),
            (x, 0.526 + j * 0.009, 0.777 + j * 0.0024),
            0.0168,
            "354054",
        )
    tube("Bottom bracket", (0, 0, 0.285), (s * 0.082, 0, 0.285), 0.025, black, 3)
    sweep(
        "Forged crank",
        [
            (s * 0.067, 0, 0.285, 0.012, 0.023),
            (s * 0.081, 0, 0.285 + s * 0.054, 0.009, 0.016),
            (s * 0.089, 0, 0.285 + s * 0.17, 0.009, 0.013),
        ],
        black,
        3,
    )
    for h in [0.341, 0.285]:
        y = -0.425 if h == 0.341 else 0
        tube(
            "Axle",
            (s * 0.06, y, h),
            (s * 0.078, y, h),
            0.011,
            silver,
            3 if h == 0.285 else 0,
        )
    for j in range(5):
        tube(
            "Decal",
            (s * 0.025, 0.24 + j * 0.019, 0.502 + j * 0.017),
            (s * 0.025, 0.249 + j * 0.019, 0.477 + j * 0.017),
            0.005,
            ice,
        )
# Discs and swept rotor arms, sprockets, jockey wheels and chain links.
for k, y in enumerate([-0.425, 0.585]):
    for r in [0.063, 0.069, 0.075]:
        hoop(-0.039, y, 0.341, r, 0.003, silver, k + 1)
    for i in range(6):
        a = i * pi / 3
        tube(
            "Rotor arm",
            (-0.039, y + 0.022 * cos(a), 0.341 + 0.022 * sin(a)),
            (-0.039, y + 0.063 * cos(a + 0.48), 0.341 + 0.063 * sin(a + 0.48)),
            0.004,
            silver,
            k + 1,
        )
    oval(
        "Caliper",
        (-0.043, y + (0.054 if k == 0 else -0.034), 0.395),
        (0.018, 0.026, 0.024),
        black,
    )


def cog(x, y, z, teeth, r, bone):
    hoop(x, y, z, r, 0.003, silver, bone)
    for i in range(teeth):
        t = 2 * pi * i / teeth
        tube(
            "Tooth",
            (x, y + r * cos(t), z + r * sin(t)),
            (x, y + (r + 0.005) * cos(t), z + (r + 0.005) * sin(t)),
            0.0025,
            "c6c7c2",
            bone,
            n=5,
        )
    for i in range(5):
        t = 2 * pi * i / 5
        tube(
            "Spline",
            (x, y, z),
            (x, y + r * cos(t), z + r * sin(t)),
            0.005,
            "758595",
            bone,
            n=6,
        )


for i in range(12):
    cog(0.021 + i * 0.0035, -0.425, 0.341, 34 - 2 * i, 0.068 - i * 0.004, 0)
for i in [34, 50]:
    cog(0.04 + 0.0003 * i, 0, 0.285, i, 0.002 * i, 3)
sweep(
    "Rear derailleur",
    [
        (0.065, -0.43, 0.342, 0.012, 0.016),
        (0.084, -0.458, 0.279, 0.019, 0.029),
        (0.068, -0.438, 0.247, 0.013, 0.021),
    ],
    black,
)
for y, z in [(-0.435, 0.242), (-0.39, 0.153)]:
    cog(0.052, y, z, 12, 0.024, 0)
    tube("Bolt", (0.047, y, z), (0.08, y, z), 0.007, silver)
tube("Cage", (0.069, -0.435, 0.242), (0.069, -0.39, 0.153), 0.011, black)
for a, b in [
    ((-0.425, 0.376), (0, 0.387)),
    ((0, 0.183), (-0.39, 0.127)),
    ((-0.414, 0.149), (-0.46, 0.245)),
    ((-0.416, 0.259), (-0.46, 0.34)),
]:
    length = (Vector(a) - Vector(b)).length
    count = max(1, round(length / 0.0127))
    for j in range(count):
        p = Vector(a).lerp(Vector(b), j / count)
        q = Vector(a).lerp(Vector(b), (j + 1) / count)
        tube(
            "Chain plate",
            (0.052, *p),
            (0.052, *q),
            0.0035,
            silver if j % 2 else "5d626b",
            n=6,
        )
sweep(
    "Bidon",
    [
        (0, 0.046, 0.425, 0.031, 0.03),
        (0, 0.084, 0.533, 0.036, 0.036),
        (0, 0.094, 0.56, 0.029, 0.029),
        (0, 0.1, 0.58, 0.035, 0.035),
        (0, 0.105, 0.601, 0.019, 0.02),
    ],
    white,
)
tube("Bottle cap", (0, 0.105, 0.596), (0, 0.11, 0.611), 0.026, black)


# Contoured bib and jersey sections follow the bend of the rider's back.
def torso(name, rows, color):
    loft(name, [(z, y, w, d, 0) for z, y, w, d in spline(rows)], color, n=40)


torso(
    "Bib shorts",
    [
        (0.947, -0.21, 0.097, 0.07),
        (0.97, -0.187, 0.148, 0.114),
        (1.018, -0.164, 0.171, 0.14),
        (1.064, -0.14, 0.17, 0.15),
        (1.09, -0.088, 0.145, 0.12),
        (1.128, -0.041, 0.119, 0.094),
    ],
    "152039",
)
# A forward cut jersey with raglan sleeves. Rear pocket panel follows lumbar curve.
torso(
    "Race jersey",
    [
        (1.072, -0.132, 0.163, 0.147),
        (1.108, -0.091, 0.159, 0.163),
        (1.164, 0.011, 0.149, 0.186),
        (1.209, 0.072, 0.156, 0.196),
        (1.273, 0.148, 0.176, 0.204),
        (1.322, 0.185, 0.183, 0.176),
        (1.355, 0.196, 0.17, 0.132),
        (1.39, 0.217, 0.142, 0.094),
        (1.406, 0.232, 0.092, 0.063),
        (1.416, 0.241, 0.051, 0.045),
    ],
    "ea4826",
)
torso(
    "Waist gripper", [(1.071, -0.131, 0.165, 0.15), (1.09, -0.116, 0.164, 0.155)], navy
)


def panel(name, coords, c):
    # Map a strip of jersey graphics onto the back of the garment.
    pts = []
    for z, y, w, d in coords:
        for j in range(25):
            t = (j - 12) * 0.082
            pts.append((w * sin(t), y - d * cos(t), z))
    mesh(
        name,
        pts,
        [(i, i + 1, i + 26, i + 25) for i in range(len(pts) - 25) if i % 25 != 24],
        c,
        0,
    )


panel(
    "Yoke",
    [
        (1.273, 0.148, 0.178, 0.208),
        (1.322, 0.185, 0.185, 0.18),
        (1.355, 0.196, 0.172, 0.136),
        (1.39, 0.217, 0.144, 0.098),
    ],
    navy,
)
panel(
    "Reflective stripe",
    [(1.274, 0.148, 0.18, 0.211), (1.282, 0.155, 0.181, 0.209)],
    white,
)
for j in [-1, 0, 1]:
    pts = []
    for z, y, w, d in [
        (1.096, -0.109, 0.169, 0.174),
        (1.136, -0.046, 0.163, 0.196),
        (1.19, 0.052, 0.155, 0.222),
    ]:
        for k in range(13):
            t = j * 0.68 + (k - 6) * 0.054
            pts.append((w * sin(t), y - (d + 0.006 * sin(k * pi / 12)) * cos(t), z))
    mesh(
        "Cargo pocket",
        pts,
        [(i, i + 1, i + 14, i + 13) for i in range(26) if i % 13 != 12],
        "bc3222",
        0,
    )
    cable("Pocket binding", pts[26::3], 0.003, navy)
for k in range(3):
    cable(
        "Reflective chevron",
        [
            (-0.041, -0.026 + k * 0.012, 1.296 + k * 0.012),
            (0, -0.017 + k * 0.012, 1.308 + k * 0.012),
            (0.041, -0.026 + k * 0.012, 1.296 + k * 0.012),
        ],
        0.003,
        white,
    )
# Head with chin, cheekbones, nose, ears, wraparound lens and vented helmet.
sweep(
    "Neck",
    [
        (0, 0.236, 1.343, 0.077, 0.077),
        (0, 0.285, 1.408, 0.06, 0.068),
        (0, 0.349, 1.466, 0.065, 0.069),
    ],
    skin,
)
sweep(
    "High collar",
    [(0, 0.233, 1.355, 0.082, 0.083), (0, 0.269, 1.396, 0.076, 0.073)],
    navy,
)
torso(
    "Face",
    [
        (1.383, 0.454, 0.025, 0.025),
        (1.396, 0.425, 0.044, 0.061),
        (1.43, 0.389, 0.066, 0.092),
        (1.485, 0.382, 0.082, 0.108),
        (1.54, 0.379, 0.081, 0.106),
        (1.575, 0.369, 0.066, 0.087),
        (1.602, 0.368, 0.032, 0.057),
    ],
    skin,
)
oval("Nose", (0, 0.489, 1.45), (0.016, 0.022, 0.021), skin)
oval("Hair", (0, 0.338, 1.512), (0.084, 0.081, 0.077), "38251f")
oval("Shield", (0, 0.463, 1.489), (0.093, 0.045, 0.033), "174867")
oval("Helmet liner", (0, 0.359, 1.565), (0.106, 0.149, 0.064), black)
for j in range(-3, 4):
    x = j * 0.03
    dz = -0.0047 * j * j
    sweep(
        "Shell rib",
        [
            (x * 0.7, 0.197 + 0.006 * j * j, 1.557 + dz, 0.009, 0.009),
            (x, 0.273, 1.605 + dz, 0.013, 0.023),
            (x, 0.392, 1.62 + dz, 0.014, 0.022),
            (x * 0.98, 0.475, 1.595 + dz, 0.014, 0.022),
            (x * 0.88, 0.503, 1.556 + dz, 0.013, 0.012),
        ],
        white if j else teal,
    )
for s in [-1, 1]:
    oval("Ear", (s * 0.082, 0.36, 1.47), (0.013, 0.02, 0.034), skin)
    cable(
        "Glasses",
        ((s * 0.088, 0.46, 1.49), (s * 0.093, 0.41, 1.494), (s * 0.09, 0.348, 1.502)),
        0.006,
        teal,
    )
    cable(
        "Strap",
        [
            (s * 0.084, 0.304, 1.535),
            (s * 0.085, 0.33, 1.455),
            (s * 0.047, 0.416, 1.395),
            (s * 0.079, 0.401, 1.519),
        ],
        0.006,
        black,
    )
    # Taper through deltoid, triceps, elbow, forearm and wrist.
    sweep(
        "Raglan",
        [
            (s * 0.109, 0.197, 1.32, 0.046, 0.049),
            (s * 0.156, 0.216, 1.307, 0.071, 0.085),
            (s * 0.192, 0.248, 1.263, 0.066, 0.069),
            (s * 0.209, 0.278, 1.206, 0.055, 0.062),
            (s * 0.219, 0.299, 1.156, 0.049, 0.054),
        ],
        navy,
    )
    sweep(
        "Sleeve edge",
        [(s * 0.214, 0.29, 1.18, 0.053, 0.059), (s * 0.22, 0.301, 1.153, 0.05, 0.056)],
        teal,
    )
    sweep(
        "Arm",
        [
            (s * 0.217, 0.296, 1.169, 0.048, 0.052),
            (s * 0.226, 0.313, 1.121, 0.044, 0.047),
            (s * 0.235, 0.335, 1.077, 0.039, 0.04),
            (s * 0.236, 0.36, 1.053, 0.04, 0.044),
            (s * 0.233, 0.408, 1.034, 0.039, 0.046),
            (s * 0.224, 0.467, 1.011, 0.034, 0.037),
            (s * 0.208, 0.545, 0.971, 0.025, 0.027),
            (s * 0.205, 0.58, 0.954, 0.026, 0.024),
        ],
        skin,
    )
    sweep(
        "Mitt",
        [
            (s * 0.206, 0.555, 0.965, 0.027, 0.027),
            (s * 0.205, 0.594, 0.95, 0.039, 0.031),
            (s * 0.205, 0.624, 0.933, 0.035, 0.027),
            (s * 0.205, 0.634, 0.911, 0.025, 0.017),
        ],
        black,
    )
    for j in range(4):
        x = s * (0.184 + j * 0.013)
        cable(
            "Finger",
            [(x, 0.632, 0.931), (x, 0.645, 0.908), (x, 0.622, 0.891)],
            0.007,
            skin,
        )
    # One continuous leg across the knee joint. The same angular interpolation
    # is applied in the realtime vertex shader and Blender shape keys.
    bone = 4 if s > 0 else 7

    def leg(name, rows, c, s=s, bone=bone):
        loft(name, [(h, y, w, d, s * x) for h, y, w, d, x in spline(rows)], c, bone, 24)

    leg(
        "Lycra",
        [
            (0.678, 0.001, 0.058, 0.061, 0.099),
            (0.727, 0.005, 0.066, 0.076, 0.099),
            (0.837, 0.009, 0.079, 0.095, 0.096),
            (0.928, 0.004, 0.088, 0.105, 0.091),
            (1.0, 0.002, 0.077, 0.08, 0.086),
            (1.046, 0.006, 0.047, 0.048, 0.081),
        ],
        "152039",
    )
    leg(
        "Gripper",
        [(0.671, 0, 0.059, 0.062, 0.099), (0.682, 0, 0.061, 0.065, 0.099)],
        teal,
    )
    leg(
        "Leg",
        [
            (0.156, 0, 0.028, 0.034, 0.102),
            (0.235, -0.006, 0.032, 0.037, 0.103),
            (0.34, -0.023, 0.04, 0.053, 0.108),
            (0.417, -0.024, 0.055, 0.07, 0.11),
            (0.475, -0.016, 0.052, 0.066, 0.109),
            (0.536, -0.006, 0.042, 0.048, 0.104),
            (0.567, 0.007, 0.047, 0.051, 0.099),
            (0.60, 0.008, 0.049, 0.054, 0.099),
            (0.636, 0.004, 0.052, 0.056, 0.1),
            (0.685, 0.002, 0.058, 0.061, 0.099),
        ],
        skin,
    )
    leg(
        "Sock",
        [
            (0.123, 0, 0.033, 0.037, 0.101),
            (0.189, -0.004, 0.032, 0.039, 0.102),
            (0.26, -0.011, 0.036, 0.043, 0.104),
            (0.317, -0.02, 0.042, 0.054, 0.107),
        ],
        white,
    )
    leg(
        "Sock trim",
        [(0.295, -0.018, 0.042, 0.052, 0.106), (0.31, -0.02, 0.043, 0.054, 0.107)],
        teal,
    )
    x = s * 0.101
    sweep(
        "Shoe",
        [
            (x, -0.056, 0.123, 0.02, 0.031),
            (x, -0.032, 0.128, 0.036, 0.051),
            (x, 0.032, 0.124, 0.039, 0.043),
            (x, 0.108, 0.118, 0.051, 0.033),
            (x, 0.173, 0.11, 0.039, 0.024),
            (x, 0.195, 0.107, 0.012, 0.014),
        ],
        white,
        bone + 2,
    )
    oval("Sole", (x, 0.068, 0.093), (0.048, 0.129, 0.014), black, bone + 2)
    tube(
        "Pedal",
        (s * 0.066, 0.09, 0.075),
        (s * 0.145, 0.09, 0.075),
        0.013,
        silver,
        bone + 2,
    )
    for j in range(2):
        oval(
            "Dial",
            (x + s * 0.034, 0.046 + j * 0.037, 0.149),
            (0.01, 0.01, 0.009),
            navy,
            bone + 2,
        )


# Keyframe the same bone transforms for inspection in Blender.
def turn(x):
    return Matrix.Rotation(x, 4, "X")


def move(y, z):
    return Matrix.Translation((0, y, z))


for frame in range(1, 34):
    t = (frame - 1) * pi / 16
    transforms = {3: move(0, 0.285) @ turn(-t) @ move(0, -0.285)}
    for s, i in [(1, 4), (-1, 7)]:
        y = s * 0.17 * sin(t) - 0.09
        h = 0.36 + s * 0.17 * cos(t)
        d = Vector((y + 0.18, h - 1.03))
        k = d * 0.5 + Vector((-d.y, d.x)).normalized() * sqrt(
            0.44**2 - d.length_squared / 4
        )
        thigh = atan2(k.x, -k.y)
        calf = atan2(d.x - k.x, k.y - d.y)
        for obj in parts[i]:
            if frame == 1:
                obj.shape_key_add(name="Rest")
            pose = obj.shape_key_add(name=f"Pedal {frame:02d}")
            for v in pose.data:
                x, off, z = v.co
                w = max(0, min(1, (z - 0.52) / 0.14))
                a = calf + (thigh - calf) * w * w * (3 - 2 * w)
                b = thigh if z > 0.59 else calf
                v.co = (
                    x,
                    k.x - 0.18 + off * cos(a) - sin(b) * (z - 0.59),
                    k.y + 1.03 + off * sin(a) + cos(b) * (z - 0.59),
                )
            for delta in [-1, 0, 1]:
                pose.value = 1 if delta == 0 else 0
                pose.keyframe_insert(data_path="value", frame=frame + delta)
        transforms[i + 2] = move(y, h - 0.15)
    for i, m in transforms.items():
        for obj in parts[i]:
            obj.matrix_world = m
            for field in ["rotation_euler", "location"]:
                obj.keyframe_insert(data_path=field, frame=frame)
scene.frame_end = 32
scene.frame_set(6)
(out / "cyclist.json").write_text(
    json.dumps({"vertices": vertices, "indices": indices}, separators=(",", ":")) + "\n"
)
scene.render.engine = "CYCLES"
scene.cycles.samples = 12
scene.render.resolution_x = 640
scene.render.resolution_y = 640
scene.render.resolution_percentage = 100
scene.world = bpy.data.worlds.new("Sky")
scene.world.use_nodes = True
scene.world.node_tree.nodes.get("Background").inputs[0].default_value = (
    0.36,
    0.42,
    0.51,
    1,
)
bpy.ops.object.light_add(type="AREA", location=(-2, -3, 4))
light = bpy.context.object
light.data.energy = 360
light.data.size = 3
light.rotation_euler = (
    (Vector((0, 0, 1)) - light.location).to_track_quat("-Z", "Y").to_euler()
)
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
cam.data.lens = 60
for name, loc in [("side", (3.6, 0, 1.2)), ("rear", (0.35, -3.5, 1.65))]:
    cam.location = loc
    cam.rotation_euler = (
        (Vector((0, 0.05, 0.86)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    )
    scene.render.filepath = str(out / (name + ".png"))
    bpy.ops.render.render(write_still=True)
scene.render.filepath = "//renders/"
bpy.ops.wm.save_as_mainfile(filepath=str(out / "Cyclist.blend"), compress=True)
print("Exported", len(vertices) // 10, "vertices", len(indices) // 3, "triangles")
