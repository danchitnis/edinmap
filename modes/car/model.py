"""Forth GT, modelled in metres, nose along +Y. Run with Blender, see README."""

import json
import pathlib
import sys
from itertools import pairwise
from math import cos, exp, pi, sin, sqrt

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

if "--" not in sys.argv or sys.argv.index("--") != len(sys.argv) - 2:
    raise SystemExit("Pass -- followed by the output directory")
out = pathlib.Path(sys.argv[-1])
out.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
materials = {}
parts = []
copper, metal, alloy = "ed5210", "596472", "c5d0db"
dark, black, glass, leather = "212733", "090c13", "152338", "323746"
white, ember, ruby = "e4f6ff", "ff620f", "fa102b"
# Animation and surface IDs shared with paint.wgsl.
WHEEL, GLASS, BRAKE, PAINT, MIRROR, DRL, LENS, TRIM, MPH, RPM, REAR = range(3, 14)


def finish(o, colour, part, smooth=False):
    if colour not in materials:
        mat = bpy.data.materials.new(colour)
        mat.diffuse_color = (*[(v / 255) ** 2.2 for v in bytes.fromhex(colour)], 1)
        mat.metallic = 0.61 if colour in (metal, alloy, copper) else 0.08
        mat.roughness = (
            0.08 if colour == glass else 0.24 if mat.metallic > 0.5 else 0.46
        )
        if bpy.app.version < (5, 0, 0):
            mat.use_nodes = True
        shader = mat.node_tree.nodes.get("Principled BSDF")
        for key, value in [
            ("Base Color", mat.diffuse_color),
            ("Metallic", mat.metallic),
            ("Roughness", mat.roughness),
        ]:
            shader.inputs[key].default_value = value
        if colour in (ruby, white):
            shader.inputs["Emission Color"].default_value = mat.diffuse_color
            shader.inputs["Emission Strength"].default_value = 2
        if colour in (copper, glass):
            shader.inputs["Coat Weight"].default_value = 0.85
            shader.inputs["Coat Roughness"].default_value = 0.06
        materials[colour] = mat
    o.data.materials.append(materials[colour])
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    parts.append((o, tuple(bytes.fromhex(colour)), PAINT if colour == copper else part))
    return o


def grid(name, rows, colour, part=0, wrap=False):
    """Loft through ordered sections. Wrap joins the last meridian to the first."""
    mesh = bpy.data.meshes.new(name)
    n = len(rows[0])
    faces = []
    for i in range(0, n * (len(rows) - 1), n):
        for j in range(n if wrap else n - 1):
            a, b = i + j, i + (j + 1) % n
            faces.append((a, b, b + n, a + n))
    mesh.from_pydata([p for row in rows for p in row], [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return finish(obj, colour, part, True)


def box(name, xyz, size, colour, bevel=0.006, part=0, angle=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    obj = bpy.context.object
    obj.name = name
    for v in obj.data.vertices:
        v.co = [c * s for c, s in zip(v.co, size)]
    obj.rotation_euler.y = angle
    if bevel:
        b = obj.modifiers.new("Edge radius", "BEVEL")
        b.width, b.segments = bevel, 3
        obj.modifiers.new("Weighted highlights", "WEIGHTED_NORMAL")
    return finish(obj, colour, part, bool(bevel))


def circle(n):
    return [i * 2 * pi / n for i in range(n)]


def tube(name, path, r, colour, part=0, n=8):
    pts = list(map(Vector, path))
    axis = Vector((0, 1, 0))
    rows = []
    for i, p in enumerate(pts):
        tangent = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if abs(axis.dot(tangent)) > 0.99:
            axis = Vector((0, 0, 1))
        v = axis.cross(tangent).normalized()
        axis = tangent.cross(v).normalized()
        rows.append([p + r * (axis * cos(a) + v * sin(a)) for a in circle(n)])
    grid(name, rows, colour, part, True)


def disc(name, x, y, z, r, d, colour, part=0):
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=48, radius=r, depth=d, location=(x, y, z), rotation=(pi / 2, 0, 0)
    )
    obj = bpy.context.object
    obj.name = name
    finish(obj, colour, part)


def label(text, x, y, z, h, colour, part=TRIM):
    font = bpy.data.curves.new(text, "FONT")
    font.body = text
    font.size = h
    font.align_x = font.align_y = "CENTER"
    font.offset = 0.022 * h
    font.resolution_u = 3
    obj = bpy.data.objects.new(text, font)
    obj.location = (x, y, z)
    obj.rotation_euler.x = pi / 2
    scene.collection.objects.link(obj)
    finish(obj, colour, part)


def span(a, b, n):
    return [a + (b - a) * i / n for i in range(n + 1)]


# A single welded shell. All four panels share their boundary vertices,
# including the curved bumper returns and the rolled edges of the wheel wells.
def width(y):
    return (
        0.872
        + 0.079 * exp(-(((y + 1.23) / 0.67) ** 2))
        + 0.063 * exp(-(((y - 1.23) / 0.59) ** 2))
        - 0.113 * (abs(y) / 2) ** 10
    )


def belt(y):
    return (
        0.887
        - 0.047 * y
        - 0.064 * (y / 2) ** 6
        + 0.042 * exp(-(((y + 1.17) / 0.58) ** 2))
        + 0.052 * exp(-(((y - 1.22) / 0.55) ** 2))
    )


def sweep(u):
    return 0.158 * (1 - u * u) + 0.029 * (1 - u**8)


def surface(y, u):
    a = abs(u)
    nose = exp(-(((y - 1.56) / 0.72) ** 2))
    h = (
        belt(y)
        + 0.024 * (1 - a * a)
        + (0.046 + 0.022 * nose) * exp(-(((a - 0.816) / 0.137) ** 2))
        + nose * (0.024 * exp(-(((a - 0.44) / 0.13) ** 2)) - 0.021 * (1 - a * a))
    )
    return width(y) * u, y + (y / 2) ** 9 * sweep(u), h


def wheel_arch(y):
    delta = abs(abs(y) - 1.174)
    if delta < 0.368:
        return 0.326 + sqrt(max(0, 0.368**2 - delta**2))
    t = min(1, (delta - 0.368) / 0.023)
    return 0.326 - 0.148 * t


def flank(y, s):
    x, _, h = surface(y, 1)
    sill = wheel_arch(y)
    # Let the lower folds rise around the arch without kinking the belt.
    rise = h - 0.178
    # Keep the sections ordered even directly above the tyre.
    flare = exp(-(((abs(y) - 1.174) / 0.52) ** 4))
    scoop = exp(-(((y + 0.28) / 0.54) ** 2))
    profile = [
        (0, 0),
        (0.017, 0.029),
        (0.024, 0.071),
        (0.029, 0.143),
        (0.033, 0.225),
        (0.031, 0.28),
        (0.029, 0.305),
        (0.022, 0.331),
        (0.017, 0.38),
        (0.006 - 0.024 * scoop, 0.65),
        (-0.014 - 0.036 * scoop, 0.81),
        (-0.012, 0.86),
        (0.004, 0.942),
        (0.004, 1),
    ]
    return [
        (
            s * (x + dx + 0.032 * flare * f**2),
            y,
            h - rise * f / (1 + (sill - 0.178) * f / (h - sill)),
        )
        for dx, f in profile
    ]


def side_point(y, s, z):
    rail = flank(y, s)
    for a, b in pairwise(rail):
        if a[2] >= z >= b[2]:
            return a[0] + (b[0] - a[0]) * (a[2] - z) / (a[2] - b[2]), y, z
    return rail[0] if z > rail[0][2] else rail[-1]


def face_point(s, u, row):
    # Share all vertices on the upper seam and both vertical bumper returns.
    if row == 0:
        return surface(s * 2, u)
    x, y, z = flank(s * 2, 1)[row]
    bulge = [
        0,
        0.008,
        0.014,
        0.018,
        0.019,
        0.018,
        0.016,
        0.013,
        0.009,
        0.018,
        0.024,
        0.022,
        0.005,
        -0.013,
    ][row]
    return x * u, y + s * (sweep(u) + bulge * (1 - u**4)), z


def end(s, u, z, offset=0):
    for j in range(1, 14):
        a, b = face_point(s, u, j - 1), face_point(s, u, j)
        if z >= b[2] or j == 13:
            t = (a[2] - z) / (a[2] - b[2])
            return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + s * offset, z)


ys = sorted(
    set(
        span(-2, 2, 96)
        + [-1.56, 0.875]
        + [
            s * (1.174 + d)
            for s in (-1, 1)
            for d in [-0.391, -0.38, 0.38, 0.391]
            + [0.368 * cos(t) for t in span(0, pi, 28)]
        ]
    )
)
# Eliminate sub-millimetre spans before quantisation for the realtime mesh.
ys = [y for i, y in enumerate(ys) if i == 0 or y - ys[i - 1] > 0.0015]
us = span(-1, 1, 64)
shell = bmesh.new()


def patch(rows):
    prev = None
    for row in rows:
        verts = [shell.verts.new(point) for point in row]
        if prev:
            for a, b, c, d in zip(prev, prev[1:], verts[1:], verts):
                shell.faces.new((a, b, c, d))
        prev = verts


for lo, hi in [(-2, -1.56), (0.875, 2)]:
    patch([[surface(y, u) for u in us] for y in ys if lo <= y <= hi])
for s in (-1, 1):
    patch([[surface(y, s * u) for u in us[-5:]] for y in ys if -1.56 <= y <= 0.875])
    patch([flank(y, s) for y in ys])
    patch([[face_point(s, u, i) for u in us] for i in range(14)])
    # Turn the paint inwards, then line the cavity with black arch felt.
    edges = [flank(y, s)[-1] for y in ys]
    patch(
        [
            [(x - s * d, y, z - h) for d, h in [(0, 0), (0.006, 0.006), (0.023, 0.009)]]
            for x, y, z in edges
        ]
    )
    grid(
        "Wheel well",
        [
            [
                (x - s * 0.023, y, z - 0.009),
                (s * 0.665, y, z - 0.012),
                (s * 0.654, y, 0.174),
            ]
            for x, y, z in edges
        ],
        black,
    )
    # Belt crease, door shut lines and inset rocker.
    for t in [-1, 1]:
        tube(
            "Door reveal",
            [
                side_point(
                    t * (0.679 + 0.071 * sin(pi * q)),
                    s,
                    0.203 + (belt(t * 0.679) - 0.203) * q,
                )
                for q in span(0, 1, 24)
            ]
            + [surface(t * 0.679, s * u) for u in span(1, 0.875, 8)],
            0.0028,
            "361b13",
            0,
            5,
        )
    tube(
        "Door lower seal",
        [side_point(y, s, 0.203) for y in span(-0.679, 0.679, 40)],
        0.003,
        black,
        0,
        5,
    )
    grid(
        "Rocker blade",
        [
            [
                (s * (width(y) + d), y, z + 0.046 * (y / 0.78) ** 6)
                for d, z in [
                    (-0.04, 0.167),
                    (0.033, 0.14),
                    (0.045, 0.16),
                    (0.021, 0.187),
                    (-0.024, 0.202),
                ]
            ]
            for y in span(-0.783, 0.783, 32)
        ],
        black,
    )
    tube(
        "Sill pinstripe",
        [
            (s * (width(y) + 0.042), y, 0.164 + 0.046 * (y / 0.78) ** 6)
            for y in span(-0.78, 0.78, 32)
        ],
        0.004,
        metal,
    )
    tube(
        "Door pull",
        [side_point(y, s, 0.77) for y in span(-0.59, -0.415, 10)],
        0.012,
        black,
    )
    tube(
        "Flush handle",
        [
            (x + s * 0.009, y, z + 0.002)
            for x, y, z in [side_point(y, s, 0.77) for y in span(-0.578, -0.424, 10)]
        ],
        0.007,
        metal,
    )
    # Thin hot air outlets in the shoulder aft of the front arch.
    for z in [0.54, 0.565, 0.59]:
        tube(
            "Side gill",
            [side_point(0.537 + 0.174 * t, s, z + 0.024 * t) for t in span(0, 1, 10)],
            0.008,
            black,
            0,
            6,
        )
    tube(
        "Bonnet shut line",
        [surface(y, s * (0.69 - 0.21 * (y - 0.875))) for y in span(0.875, 2, 36)],
        0.0023,
        "552617",
        0,
        5,
    )

bmesh.ops.remove_doubles(shell, verts=list(shell.verts), dist=0.00005)
bmesh.ops.recalc_face_normals(shell, faces=list(shell.faces))
# Only the cabin aperture and underbody can have open boundaries.
for edge in shell.edges:
    if edge.is_boundary:
        v = (edge.verts[0].co + edge.verts[1].co) * 0.5
        assert (
            v.z < 0.19
            or abs(v.x) < 0.85
            and -1.61 < v.y < 0.92
            or abs(abs(v.y) - 1.174) < 0.4
            and v.z < 0.70
        ), tuple(v)
mesh = bpy.data.meshes.new("Continuous monocoque")
shell.to_mesh(mesh)
shell.free()
mesh.update()
body = bpy.data.objects.new(mesh.name, mesh)
scene.collection.objects.link(body)
finish(body, copper, 0, True)
box("Footwell", (0, 0, 0.433), (1.38, 2.56, 0.19), black, 0.05)
box("Undertray", (0, 0, 0.228), (1.36, 4.035, 0.148), black, 0.055)

# Forged open wheels. The brake caliper steers with the front knuckle
# (part 23), while the hub, rotor, rim and tyre spin about the axle.
for s in (-1, 1):
    for axle in (-1.174, 1.174):
        part = 1 if axle < 0 else 2

        def polar(dx, r, t, s=s, axle=axle):
            return (s * (0.803 + dx), axle + r * cos(t), 0.326 + r * sin(t))

        def lathe(name, profile, colour, part=part, polar=polar, n=60):
            grid(
                name,
                [[polar(d, r, t) for t in circle(n)] for d, r in profile],
                colour,
                part,
                True,
            )

        tread = [
            (-0.124, 0.243),
            (-0.128, 0.27),
            (-0.121, 0.301),
            (-0.111, 0.317),
            (-0.092, 0.325),
        ]
        for d in [-0.063, -0.021, 0.021, 0.063]:
            tread.extend(
                [
                    (d - 0.004, 0.326),
                    (d - 0.003, 0.319),
                    (d + 0.003, 0.319),
                    (d + 0.004, 0.326),
                ]
            )
        tread.extend(
            [
                (0.092, 0.325),
                (0.111, 0.317),
                (0.121, 0.301),
                (0.126, 0.282),
                (0.127, 0.269),
                (0.124, 0.249),
                (0.119, 0.242),
            ]
        )
        lathe("Low profile tyre", tread, "17181b")
        for r in [0.258, 0.29]:
            lathe(
                "Sidewall moulding",
                [(0.124, r - 0.002), (0.128, r), (0.124, r + 0.002)],
                "252527",
            )
        lathe(
            "Open barrel",
            [
                (-0.126, 0.245),
                (-0.13, 0.222),
                (-0.123, 0.218),
                (0.102, 0.218),
                (0.121, 0.229),
                (0.111, 0.249),
                (-0.126, 0.245),
            ],
            "212429",
        )
        lathe(
            "Diamond cut flange",
            [
                (0.115, 0.249),
                (0.125, 0.25),
                (0.13, 0.247),
                (0.131, 0.24),
                (0.127, 0.236),
                (0.12, 0.235),
            ],
            alloy,
        )
        lathe(
            "Inner reveal",
            [(0.12, 0.236), (0.118, 0.23), (0.11, 0.226), (0.099, 0.226)],
            metal,
        )
        lathe("Rim glint", [(0.112, 0.23), (0.114, 0.228), (0.11, 0.227)], alloy)
        # Recess the drilled annulus well behind the spokes to give real depth.
        lathe(
            "Carbon ceramic rotor",
            [
                (0.018, 0.084),
                (0.018, 0.18),
                (0.035, 0.184),
                (0.04, 0.18),
                (0.04, 0.093),
                (0.034, 0.084),
            ],
            "42454a",
        )
        lathe(
            "Bell",
            [(0.025, 0.093), (0.045, 0.092), (0.057, 0.073), (0.058, 0.036)],
            "212429",
        )
        for a in circle(20):
            for r in [0.121, 0.152, 0.172]:
                t = a + r * 2.6
                grid(
                    "Drilling",
                    [
                        [
                            polar(0.041, r + d * cos(u), t + d * sin(u) / r)
                            for u in circle(6)
                        ]
                        for d in [0.0046, 0]
                    ],
                    black,
                    part,
                    True,
                )
        angle = pi if axle > 0 else 0
        grid(
            "Four piston caliper",
            [
                [
                    polar(d, 0.15 + (r - 0.15) * k, angle + t)
                    for d, r in [
                        (0.006, 0.196),
                        (0.057, 0.201),
                        (0.064, 0.195),
                        (0.065, 0.142),
                        (0.056, 0.126),
                        (0.044, 0.126),
                        (0.044, 0.183),
                        (0.006, 0.186),
                    ]
                ]
                for t, k in [
                    (-0.443, 0.12),
                    (-0.414, 0.77),
                    (-0.35, 1),
                    (0.35, 1),
                    (0.414, 0.77),
                    (0.443, 0.12),
                ]
            ],
            "eb2411",
            23 if axle > 0 else 0,
            True,
        )
        for t in circle(5):
            for f in (-1, 1):
                # Curved Y forks with a bevel and a bright machined front facet.
                section = [
                    (0.041, 0.052, 0.024, 0.022),
                    (0.065, 0.077, 0.073, 0.018),
                    (0.097, 0.106, 0.086, 0.014),
                    (0.129, 0.126, 0.112, 0.012),
                    (0.182, 0.133, 0.193, 0.011),
                    (0.234, 0.12, 0.293, 0.014),
                ]
                grid(
                    "Forged spoke",
                    [
                        [
                            polar(d + offset, r, t + f * (a + w * b / r))
                            for b, offset in [
                                (-1, -0.032),
                                (-1, -0.004),
                                (-0.76, 0),
                                (0.61, 0),
                                (1, -0.005),
                                (1, -0.032),
                            ]
                        ]
                        for r, d, a, w in section
                    ],
                    "444b56",
                    part,
                    True,
                )
                grid(
                    "Machined spoke face",
                    [
                        [
                            polar(d + 0.0015, r, t + f * (a + w * b / r))
                            for b in [-0.76, 0.56]
                        ]
                        for r, d, a, w in section
                    ],
                    alloy,
                    part,
                )
            for r, col, d in [(0.011, black, 0.088), (0.007, alloy, 0.092)]:
                grid(
                    "Wheel nut",
                    [
                        [
                            polar(
                                d + z,
                                0.041 + r * k * cos(u),
                                t + 0.628 + r * k * sin(u) / 0.041,
                            )
                            for u in circle(6)
                        ]
                        for k, z in [(1, -0.019), (1, 0), (0, 0.001)]
                    ],
                    col,
                    part,
                    True,
                )
        lathe(
            "Forged centre",
            [
                (0.046, 0.06),
                (0.068, 0.057),
                (0.08, 0.051),
                (0.083, 0.028),
                (0.084, 0.002),
            ],
            metal,
        )
        lathe("Centre cap", [(0.082, 0.029), (0.09, 0.027), (0.09, 0)], black)
        lathe("Centre ring", [(0.088, 0.026), (0.092, 0.025), (0.092, 0.022)], alloy)


# Flush front lighting. Map every lens, bezel and diode into the bumper's
# curved coordinate system so nothing projects through the outer glass.
def band(name, s, u0, u1, z0, z1, off, c, part=0):
    grid(
        name,
        [[end(s, u, z, off) for u in span(u0, u1, 40)] for z in span(z0, z1, 4)],
        c,
        part,
    )


def trim(name, outline, depth, colour, part=0, centre=None):
    # Round the lip and fill with concentric, conformal contours.
    u0, z0 = centre or tuple(sum(p[i] for p in outline) / len(outline) for i in (0, 1))
    grid(
        name,
        [
            [end(1, u0 + (u - u0) * k, z0 + (z - z0) * k, d) for u, z in outline]
            for k, d in [
                (1, depth - 0.006),
                (0.98, depth),
                (0.83, depth + 0.001),
                (0.55, depth + 0.001),
                (0.28, depth + 0.001),
                (0, depth + 0.001),
            ]
        ],
        colour,
        part,
        True,
    )


def lens_path(name, points, d, r, c, part=0):
    tube(name, [end(1, u, z, d) for u, z in points], r, c, part, 8)


def ellipse(u, z, ru, rz, n=24):
    return [(u + ru * cos(a), z + rz * sin(a)) for a in circle(n)]


for s in (-1, 1):
    # Sweep each light up the outer fender, with a smoked rim, two inset
    # projector optics, an amber marker and a thin hooked daytime signature.
    outline = [
        (s * u, z)
        for u, z in [
            (0.373, 0.594),
            (0.387, 0.612),
            (0.462, 0.64),
            (0.578, 0.666),
            (0.745, 0.691),
            (0.88, 0.703),
            (0.942, 0.7),
            (0.954, 0.688),
            (0.931, 0.647),
            (0.859, 0.57),
            (0.816, 0.555),
            (0.718, 0.549),
            (0.55, 0.545),
            (0.444, 0.55),
            (0.399, 0.566),
        ]
    ]
    trim("Smoked lens", outline, 0.004, "111722")
    for u, z in [(0.555, 0.593), (0.724, 0.61)]:
        for ru, rz, d, c, tag in [
            (0.067, 0.042, 0.006, metal, 0),
            (0.055, 0.035, 0.008, black, 0),
            (0.044, 0.029, 0.010, "8cbbd5", 0),
            (0.031, 0.019, 0.012, white, DRL),
        ]:
            trim("Projector optic", ellipse(s * u, z, ru, rz), d, c, tag)
    lens_path(
        "Daylight blade",
        [
            (s * u, z)
            for u, z in [
                (0.412, 0.60),
                (0.473, 0.624),
                (0.59, 0.653),
                (0.75, 0.675),
                (0.875, 0.686),
                (0.921, 0.684),
                (0.893, 0.644),
                (0.839, 0.589),
            ]
        ],
        0.010,
        0.006,
        white,
        DRL,
    )
    lens_path(
        "Marker", [(s * 0.892, 0.612), (s * 0.861, 0.583)], 0.008, 0.004, ember, DRL
    )
    inlet = [
        (s * u, z)
        for u, z in [
            (0.598, 0.442),
            (0.613, 0.467),
            (0.715, 0.477),
            (0.856, 0.48),
            (0.91, 0.458),
            (0.96, 0.267),
            (0.939, 0.23),
            (0.782, 0.226),
            (0.669, 0.241),
        ]
    ]
    trim("Side intake", inlet, 0.011, black)
    for z in [0.277, 0.322, 0.367, 0.412]:
        lens_path(
            "Duct vane",
            [
                (s * u, z + 0.01 * (u - 0.6))
                for u in span(0.744 - 0.47 * (z - 0.26), 0.916 - 0.27 * (z - 0.26), 10)
            ],
            0.016,
            0.008,
            "343841",
        )
    lens_path(
        "Corner splitter",
        [
            (s * u, z)
            for u, z in [
                (0.53, 0.191),
                (0.72, 0.195),
                (0.88, 0.197),
                (0.957, 0.211),
                (0.982, 0.29),
            ]
        ],
        0.009,
        0.016,
        black,
    )
    lens_path(
        "Fender edge",
        [
            (s * u, z)
            for u, z in [
                (0.485, 0.534),
                (0.57, 0.519),
                (0.781, 0.515),
                (0.89, 0.522),
                (0.963, 0.565),
            ]
        ],
        0.002,
        0.006,
        copper,
    )

mouth = [
    (-0.59, 0.242),
    (-0.604, 0.269),
    (-0.535, 0.459),
    (-0.503, 0.496),
    (-0.426, 0.511),
    (-0.25, 0.519),
    (0, 0.521),
    (0.25, 0.519),
    (0.426, 0.511),
    (0.503, 0.496),
    (0.535, 0.459),
    (0.604, 0.269),
    (0.59, 0.242),
    (0.435, 0.225),
    (0, 0.217),
    (-0.435, 0.225),
]
trim("Grille surround", mouth, 0.008, metal)
trim(
    "Grille throat",
    [(u * 0.976, 0.37 + (z - 0.37) * 0.94) for u, z in mouth],
    0.012,
    black,
)
for j in range(7):
    z = 0.255 + 0.037 * j
    w = 0.56 - 0.012 * j
    grid(
        "Intake foil",
        [
            [end(1, u, z + dz, off) for u in span(-w, w, 28)]
            for dz, off in [
                (-0.009, 0.013),
                (0.001, 0.021),
                (0.006, 0.021),
                (0.011, 0.014),
            ]
        ],
        "373d46",
    )
for u in span(-0.42, 0.42, 12):
    lens_path(
        "Grille divider",
        [(u, z) for z in span(0.25, 0.488, 10)],
        0.017,
        0.003,
        "282e36",
    )
# White front registration with curved support and recessed black lettering.
band("Plate frame", 1, -0.345, 0.345, 0.301, 0.433, 0.027, black)
band("UK front plate", 1, -0.331, 0.331, 0.307, 0.427, 0.03, "e9edf0")
for i, c in enumerate("F07 RTH"):
    u = (i - 3) * 0.086
    x, y, z = end(1, -u, 0.367, 0.034)
    start = len(parts)
    label(c, x, y, z, 0.102, black, 0)
    parts[start][0].rotation_euler.z = pi + u * 0.41
trim(
    "Enamel crest",
    [
        (0, 0.56),
        (-0.041, 0.592),
        (-0.04, 0.614),
        (0, 0.62),
        (0.04, 0.614),
        (0.041, 0.592),
    ],
    0.006,
    metal,
)
trim(
    "Crest inset",
    [
        (0, 0.566),
        (-0.033, 0.594),
        (-0.033, 0.61),
        (0, 0.615),
        (0.033, 0.61),
        (0.033, 0.594),
    ],
    0.01,
    black,
)
lens_path(
    "Wing badge", [(-0.026, 0.602), (0, 0.586), (0.026, 0.602)], 0.015, 0.003, alloy
)
for s in (-1, 1):
    grid(
        "Splitter",
        [
            [end(s, u, z + 0.013 * abs(u) ** 4, d * (1 - u**6)) for u in us]
            for z, d in [
                (0.198, -0.002),
                (0.177, 0.031),
                (0.164, 0.037),
                (0.145, 0.035),
                (0.141, -0.14),
            ]
        ],
        black,
    )
band("Rear air channel", -1, -0.95, 0.95, 0.225, 0.412, 0.009, dark)
band("Smoked tail panel", -1, -1, 1, 0.61, 0.826, 0.009, black)
band("Light bridge", -1, -0.99, 0.99, 0.756, 0.775, 0.019, ruby, BRAKE)
band("Carbon ducktail", -1, -0.99, 0.99, 0.88, 0.906, 0.045, black)
grid(
    "Lip spoiler",
    [
        [end(-1, u, z, d) for u in span(-0.99, 0.99, 36)]
        for z, d in [(0.891, 0.047), (0.923, 0.041), (0.921, 0.002), (0.90, -0.135)]
    ],
    copper,
)
for i, c in enumerate("FORTH"):
    label(c, (i - 2) * 0.085, -2.214, 0.686, 0.064, alloy, 0)
box("UK plate", (0, -2.216, 0.502), (0.52, 0.018, 0.117), "ffb70d")
label("F07 RTH", 0, -2.23, 0.501, 0.114, black, 0)
for x in (-0.4, -0.21, 0, 0.21, 0.4):
    box("Diffuser strake", (x, -2.14, 0.232), (0.021, 0.182, 0.192), black)
for s in (-1, 1):
    for x in (0.55, 0.703):
        tip = end(-1, x / 0.79, 0.305, 0.054)[1]
        disc("Titanium outlet", x * s, tip + 0.055, 0.305, 0.066, 0.11, alloy)
        disc("Exhaust", x * s, tip - 0.003, 0.305, 0.055, 0.005, black)
    band("Tail lens", -1, s * 0.45, s * 0.987, 0.638, 0.808, 0.017, "72091c")
    band("Brake strip", -1, s * 0.46, s * 0.99, 0.748, 0.792, 0.024, ruby, BRAKE)
    tube(
        "LED return",
        [
            end(-1, s * u, h, 0.028)
            for u, h in [(0.98, 0.776), (0.90, 0.677), (0.63, 0.677)]
        ],
        0.014,
        ruby,
        BRAKE,
    )
# Canopy sections are shared by the glass, window gaskets and roof rails.
# longitudinal coordinate, crown height, half width
stations = [
    (-1.63, 0.978, 0.665),
    (-1.365, 1.104, 0.727),
    (-1.22, 1.142, 0.655),
    (-0.94, 1.243, 0.637),
    (-0.69, 1.32, 0.622),
    (-0.48, 1.355, 0.617),
    (-0.18, 1.368, 0.61),
    (0.06, 1.359, 0.612),
    (0.21, 1.329, 0.622),
    (0.39, 1.262, 0.643),
    (0.63, 1.14, 0.686),
    (0.81, 1.022, 0.755),
    (1.065, 0.818, 0.774),
]


# The glass edges and window sills share the actual coachwork vertices.
def station(k, u):
    if k in (0, 12):
        return surface(-1.56 if k == 0 else 0.875, u * 0.875)
    y, h, w = stations[k]
    return w * u, y - 0.085 * u * u, h - 0.04 * u * u


# Interpolate every panel on the same Catmull-Rom curve. Preserve each
# original station exactly at joins between different materials.
steps = 4


def crown(i, u):
    k, t = divmod(i, steps)
    if t == 0:
        return Vector(station(k, u))
    t /= steps
    a, b, c, d = [Vector(station(max(0, min(j, 12)), u)) for j in range(k - 1, k + 3)]
    return b + 0.5 * t * (
        (c - a) + t * ((2 * a - 5 * b + 4 * c - d) + t * (3 * (b - c) + d - a))
    )


for a, b, c, p in [(0, 5, glass, GLASS), (5, 8, black, LENS), (8, 12, glass, GLASS)]:
    grid(
        "Panoramic glass",
        [
            [crown(i, u) for u in span(-1, 1, 56)]
            for i in range(a * steps, b * steps + 1)
        ],
        c,
        p,
    )
for s in (-1, 1):
    rail = [crown(i, s) for i in range(12 * steps + 1)]

    def edge(k, s=s, rail=rail):
        return surface(rail[k].y, s * 0.875)

    def jamb(y, rail=rail):
        for j in range(len(rail) - 1):
            a, b = rail[j], rail[j + 1]
            if y <= b.y:
                return a.lerp(b, max(0, (y - a.y) / (b.y - a.y)))
        return rail[-1]

    lines = sorted(
        set([y for y in ys if -1.56 <= y <= 0.875] + [p.y for p in rail[1:-1]])
    )
    for a, b, c, p in [
        (-1.56, rail[4 * steps].y, copper, 0),
        (rail[4 * steps].y, 0.875, glass, GLASS),
    ]:
        grid(
            "Flying buttress" if not p else "Side window",
            [[surface(y, s * 0.875), jamb(y)] for y in lines if a <= y <= b],
            c,
            p,
        )
    # Turn the ends below the sheet metal so the tubes terminate inside.
    drop = Vector((0, 0, 0.042))
    tube("Roof rail", [rail[0] - drop, *rail, rail[-1] - drop], 0.029, copper, 0, 12)
    tube(
        "A pillar lining",
        [(x - s * 0.016, y - 0.016, z - 0.013) for x, y, z in rail[7 * steps :]],
        0.029,
        black,
    )
    tube("B pillar", [edge(4 * steps), rail[4 * steps]], 0.027, black)
    tube(
        "Window seal",
        [surface(y, s * 0.875) for y in lines if y >= rail[4 * steps].y],
        0.012,
        black,
    )
    tube(
        "Mirror arm",
        [(s * 0.803, 0.53, 0.891), (s * 0.91, 0.55, 1.006), (s * 1.005, 0.55, 1.01)],
        0.024,
        black,
    )
    box(
        "Mirror housing",
        (s * 1.007, 0.554, 1.016),
        (0.259, 0.136, 0.133),
        copper,
        0.062,
    )
    box(
        "Mirror surround", (s * 1.007, 0.49, 1.012), (0.257, 0.032, 0.129), black, 0.016
    )
    box(
        "Convex mirror",
        (s * 1.007, 0.473, 1.012),
        (0.233, 0.012, 0.109),
        glass,
        0.006,
        MIRROR,
    )
    box("Seat", (s * 0.39, -0.723, 0.842), (0.532, 0.21, 0.59), leather, 0.09)
    box("Headrest", (s * 0.39, -0.76, 1.14), (0.282, 0.146, 0.21), dark, 0.07)

# The cabin is a separate index range. Its trim is hidden behind opaque
# glazing in chase view, so only the driver's camera needs to submit it.
cabin_start = len(parts)
# Angle the interior mirror between the right-hand eye and the road behind.
mirror = Vector((0.024, 0.182, 1.248))
eye = Vector((0.39, -0.49, 1.172))
normal = (
    (eye - mirror).normalized() + Vector((0, -1, -0.034)).normalized()
).normalized()
orientation = normal.to_track_quat("-Y", "Z").to_euler()
tube("Mirror stalk", [(0, 0.226, 1.303), (0, 0.221, 1.267), mirror], 0.012, black)
box("Mirror base", (0, 0.22, 1.304), (0.076, 0.06, 0.021), black, 0.01)
box(
    "Rear-view casing", mirror - normal * 0.018, (0.276, 0.034, 0.086), black, 0.016
).rotation_euler = orientation
box(
    "Mirror rim", mirror - normal * 0.005, (0.266, 0.014, 0.076), metal, 0.007
).rotation_euler = orientation
box(
    "Rear-view mirror", mirror, (0.258, 0.009, 0.069), glass, 0.004, REAR
).rotation_euler = orientation

HIDE, SATIN, WEAVE, THREAD, LCD, RIM, ALUMINIUM, KEY, GRIP = range(14, 23)
saddle, ink, thread, graphite = "c47441", "303139", "eeb782", "4b5056"


def turned(name, x, y, z, profile, c=alloy, part=SATIN, n=56):
    """Lathe a section (radius, depth) about the fore-aft axis."""
    grid(
        name,
        [
            [(x + r * sin(t), y + d, z + r * cos(t)) for t in circle(n)]
            for r, d in profile
        ],
        c,
        part,
        True,
    )


def bezel(x, y, z, r, w, c=alloy, part=SATIN):
    turned(
        "Rolled edge",
        x,
        y,
        z,
        [
            (r, 0.007),
            (r, 0),
            (r - 0.002, -0.002),
            (r - w, -0.002),
            (r - w - 0.001, 0),
            (r - w - 0.001, 0.006),
        ],
        c,
        part,
    )


# A continuous double-curved dash runs into the door shoulders. Each material
# wraps its leading edge so the rebates catch light from the side windows.
def fascia(x, y, z):
    sweep = (x / 0.82) ** 2
    return (
        x,
        y - 0.115 * sweep,
        z + 0.032 * sweep - 0.014 * exp(-(((x + 0.32) / 0.24) ** 2)),
    )


box("Bulkhead", (0, 0.844, 0.736), (1.53, 0.14, 0.258), black, 0.025)
xs = span(-0.815, 0.815, 64)
for name, section, col, surface_id in [
    (
        "Padded scuttle",
        [
            (0.904, 0.878),
            (0.59, 0.883),
            (0.36, 0.89),
            (0.277, 0.884),
            (0.23, 0.873),
            (0.208, 0.86),
            (0.203, 0.853),
            (0.209, 0.846),
            (0.233, 0.841),
        ],
        ink,
        HIDE,
    ),
    (
        "Twill inlay",
        [
            (0.228, 0.851),
            (0.221, 0.836),
            (0.219, 0.801),
            (0.218, 0.769),
            (0.227, 0.725),
        ],
        graphite,
        WEAVE,
    ),
    (
        "Lower bolster",
        [
            (0.235, 0.733),
            (0.213, 0.729),
            (0.202, 0.72),
            (0.198, 0.698),
            (0.204, 0.66),
            (0.235, 0.609),
            (0.305, 0.575),
            (0.455, 0.546),
        ],
        saddle,
        HIDE,
    ),
    ("Knee pad", [(0.28, 0.58), (0.30, 0.526), (0.33, 0.474)], ink, HIDE),
]:
    grid(name, [[fascia(x, y, z) for x in xs] for y, z in section], col, surface_id)
# Recessed demister outlets follow the curvature of the windscreen.
for s in (-1, 1):
    slats = span(0.087, 0.646, 28)
    grid(
        "Demister",
        [
            [fascia(s * x, y, z) for x in slats]
            for y, z in [(0.646, 0.881), (0.652, 0.887), (0.714, 0.886), (0.72, 0.88)]
        ],
        black,
        HIDE,
    )
    for y in [0.659, 0.67, 0.681, 0.692, 0.703]:
        tube("Fin", [fascia(s * x, y, 0.887) for x in slats], 0.002, ink, HIDE, 5)
    for x in slats[1::4]:
        tube(
            "Bridge",
            [fascia(s * x, y, 0.888) for y in (0.65, 0.713)],
            0.002,
            graphite,
            HIDE,
            5,
        )
# Centre speaker flush with the scuttle.
for r, z, col, part in [(0.095, 0.891, graphite, HIDE), (0.09, 0.893, black, WEAVE)]:
    grid(
        "Speaker",
        [
            [
                fascia(scale * r * sin(t), 0.49 + scale * r * cos(t) * 0.83, z + dz)
                for t in circle(48)
            ]
            for scale, dz in [
                (1, -0.013),
                (0.99, -0.003),
                (0.96, 0),
                (0.53, 0.001),
                (0, 0.001),
            ]
        ],
        col,
        part,
        True,
    )
for y, z, r, col, part in [
    (0.211, 0.846, 0.0035, alloy, SATIN),
    (0.215, 0.837, 0.0016, ember, TRIM),
    (0.212, 0.733, 0.005, alloy, SATIN),
    (0.21, 0.863, 0.0014, thread, THREAD),
    (0.214, 0.866, 0.0014, thread, THREAD),
    (0.197, 0.698, 0.0015, thread, THREAD),
]:
    tube(
        "French seam" if part == THREAD else "Waist rail",
        [fascia(x, y, z) for x in xs],
        r,
        col,
        part,
    )
for s in (-1, 1):
    side = span(-0.74, 0.26, 30)

    def door(x, y, z, s=s):
        return s * (x + 0.018 * cos(y * 6)), y, z + 0.035 * sin(3 * y)

    for y, z in [(-0.036, 0.725), (-0.172, 0.64)]:
        box("Pull plinth", (s * 0.699, y, z), (0.091, 0.065, 0.05), ink, 0.021, HIDE)
    for section, col, part in [
        (
            [
                (0.832, 0.914),
                (0.777, 0.931),
                (0.744, 0.925),
                (0.721, 0.908),
                (0.717, 0.878),
                (0.726, 0.858),
            ],
            ink,
            HIDE,
        ),
        ([(0.729, 0.868), (0.737, 0.799), (0.731, 0.757)], graphite, WEAVE),
        (
            [
                (0.739, 0.766),
                (0.713, 0.75),
                (0.706, 0.703),
                (0.685, 0.68),
                (0.645, 0.673),
                (0.636, 0.65),
                (0.675, 0.609),
                (0.729, 0.596),
                (0.746, 0.466),
            ],
            saddle,
            HIDE,
        ),
    ]:
        grid(
            "Door return",
            [[door(x, y, z) for y in side] for x, z in section],
            col,
            part,
        )
    for x, z, r, col, part in [
        (0.72, 0.86, 0.004, alloy, SATIN),
        (0.724, 0.851, 0.002, ember, TRIM),
        (0.716, 0.878, 0.0016, thread, THREAD),
        (0.724, 0.761, 0.005, alloy, SATIN),
    ]:
        tube("Door welt", [door(x, y, z) for y in side], r, col, part)
    box("Latch pocket", (s * 0.732, -0.11, 0.797), (0.041, 0.22, 0.068), black, 0.02)
    tube(
        "Satin door release",
        [
            (s * 0.721, -0.012, 0.804),
            (s * 0.684, -0.053, 0.799),
            (s * 0.682, -0.086, 0.798),
            (s * 0.69, -0.18, 0.793),
        ],
        0.012,
        alloy,
        SATIN,
        12,
    )
    tube(
        "Grab handle",
        [
            (s * 0.752, 0.018, 0.744),
            (s * 0.671, -0.032, 0.74),
            (s * 0.651, -0.137, 0.678),
            (s * 0.711, -0.164, 0.641),
        ],
        0.022,
        ink,
        HIDE,
        12,
    )


# Deep turbine registers with a polished lip and individually pitched vanes.
for x in (-0.696, -0.37, -0.245, 0.696):
    y = 0.211 - 0.115 * (x / 0.82) ** 2 - 0.022
    z = fascia(x, 0, 0.782)[2]
    disc("Duct", x, y + 0.015, z, 0.059, 0.03, black)
    bezel(x, y - 0.003, z, 0.058, 0.006)
    turned(
        "Vent bell",
        x,
        y,
        z,
        [(0.052, -0.004), (0.048, -0.005), (0.044, 0.0), (0.041, 0.014)],
        metal,
    )
    for angle in circle(12):
        grid(
            "Vane",
            [
                [
                    (x + r * sin(a + b), y - d, z + r * cos(a + b))
                    for b, d in [(0.0, 0.002), (0.056, 0.006), (0.32, 0.001)]
                ]
                for r, a in [
                    (t, angle + 0.48 * t / 0.05) for t in [0.013, 0.028, 0.046]
                ]
            ],
            graphite,
            SATIN,
        )
    bezel(x, y - 0.009, z, 0.017, 0.003)
    disc("Damper", x, y - 0.008, z, 0.013, 0.006, ink)
    box("Tab", (x, y - 0.013, z), (0.02, 0.004, 0.003), alloy, 0.001, SATIN)
label("F O R T H", -0.528, 0.14, 0.777, 0.026, alloy, SATIN)


# Stitched binnacle over two recessed instruments.
def hood(t, y, d):
    return (
        0.39 + (0.215 + d) * sin(t),
        y + 0.036 * sin(t) ** 2,
        0.749 + (0.167 + d) * max(0, cos(t)) ** 0.63,
    )


arch = span(-pi / 2, pi / 2, 52)
grid(
    "Instrument hood",
    [
        [hood(t, y, d) for t in arch]
        for y, d in [
            (0.412, -0.036),
            (0.333, -0.020),
            (0.278, -0.008),
            (0.19, 0.002),
            (0.111, 0.005),
            (0.084, 0.003),
            (0.078, -0.002),
            (0.08, -0.009),
            (0.091, -0.014),
            (0.205, -0.015),
        ]
    ],
    ink,
    HIDE,
)
for y in (0.093, 0.1):
    tube("Hood stitching", [hood(t, y, 0.006) for t in arch], 0.0016, thread, THREAD)
tube("Cowl reveal", [hood(t, 0.087, -0.013) for t in arch], 0.002, metal, SATIN)
box("Cluster", (0.39, 0.215, 0.764), (0.419, 0.108, 0.195), black, 0.041)
box("Gear window", (0.39, 0.16, 0.784), (0.041, 0.006, 0.066), black, 0.003)
dial_start = len(parts)
for x, part, units, step in [(0.295, MPH, "MPH", 20), (0.485, RPM, "RPM x 1000", 1)]:
    disc("Gauge barrel", x, 0.167, 0.792, 0.079, 0.048, black)
    bezel(x, 0.122, 0.792, 0.078, 0.004)
    turned(
        "Rehaut",
        x,
        0.122,
        0.792,
        [(0.073, 0), (0.071, 0.0), (0.069, 0.008), (0.067, 0.019)],
        graphite,
    )
    disc("Dial", x, 0.144, 0.792, 0.069, 0.006, "121925", LCD)
    for j in range(41):
        t = (j - 20) * 0.115
        major = j % 5 == 0

        def at(r, x=x, t=t):
            return (x + r * sin(t), 0.137, 0.792 + r * cos(t))

        red = part == RPM and j >= 34
        box(
            "Index",
            at(0.063),
            (0.003 if major else 0.0016, 0.003, 0.012 if major or red else 0.006),
            ruby if red else white,
            0,
            TRIM,
            t,
        )
        if major:
            xx, yy, zz = at(0.048)
            label(
                str(step * j // 5),
                xx,
                yy,
                zz,
                0.017 if j >= 25 and part == MPH else 0.019,
                white,
            )
    label(units, x, 0.135, 0.764, 0.011, white)
    box("Needle", (x, 0.13, 0.817), (0.004, 0.003, 0.071), ember, 0, part)
    disc("Pin", x, 0.125, 0.792, 0.009, 0.009, alloy, SATIN)
    disc("Inset", x, 0.119, 0.792, 0.006, 0.003, black)
# Leave clearance for the rim and the paddle tips across the entire sweep.
bpy.context.view_layer.update()
cluster = (
    Matrix.Translation((0.39, 0, 0.756))
    @ Matrix.Diagonal((0.89, 1, 0.89, 1))
    @ Matrix.Translation((-0.39, 0, -0.792))
)
for obj, _, _ in parts[dial_start:]:
    obj.matrix_world = cluster @ obj.matrix_world
label("G T", 0.39, 0.15, 0.814, 0.012, white)

# Suspended centre stack. The glass panel shows live speed and engine speed.
box("Centre spine", (0.0, 0.197, 0.685), (0.317, 0.142, 0.349), ink, 0.049, HIDE)
box("Surround", (0, 0.131, 0.773), (0.301, 0.033, 0.154), metal, 0.016, SATIN)
box("Instrument glass", (0, 0.118, 0.773), (0.293, 0.02, 0.145), black, 0.01, LCD)
label("F O R T H", -0.086, 0.104, 0.821, 0.017, white)
label("G T", 0.112, 0.104, 0.821, 0.018, ember)
label("MPH", 0.06, 0.104, 0.774, 0.016, white)
label("RPM  x 1000", -0.084, 0.104, 0.747, 0.012, "b8cbdd")
for j in range(9):
    label(str(j), -0.121 + j * 0.03, 0.104, 0.712, 0.011, white if j < 7 else ruby)
for x in [-0.102, 0, 0.102]:
    z = 0.635
    disc("Knurl", x, 0.114, z, 0.043, 0.039, metal, SATIN)
    bezel(x, 0.092, z, 0.042, 0.006)
    disc("Climate glass", x, 0.094, z, 0.035, 0.008, black, LCD)
    label("AUTO" if x == 0 else "20.5", x, 0.088, z, 0.019, white)
    for j in range(21):
        a = (j - 10) * 0.212
        box(
            "Radial index",
            (x + 0.031 * sin(a), 0.088, z + 0.031 * cos(a)),
            (0.002, 0.001, 0.004),
            "82d2ff" if j < 8 else white if j < 13 else ruby,
            0,
            TRIM,
            a,
        )
for i in range(-3, 4):
    box("Toggle", (i * 0.039, 0.116, 0.561), (0.032, 0.044, 0.021), metal, 0.006, SATIN)
    box(
        "Lamp",
        (i * 0.039, 0.093, 0.561),
        (0.016, 0.003, 0.003),
        ruby if not i else white,
        0,
        TRIM,
    )

# Tilt the steering column as a unit. The same axis is used for the moving
# parts in the vertex shader. The alloy paddles stay on the column.
wheel_start = len(parts)
cx, cy, cz = 0.39, 0.045, 0.731
tube(
    "Shroud",
    [(cx, 0.045, cz), (cx, 0.10, cz - 0.035), (cx, 0.223, cz - 0.088)],
    0.041,
    black,
    32,
)
for s in (-1, 1):
    tube(
        "Column stalk",
        [
            (cx + s * 0.031, 0.12, cz),
            (cx + s * 0.111, 0.105, cz + 0.003),
            (cx + s * 0.212, 0.078, cz + 0.018),
        ],
        0.012,
        black,
    )
    tube(
        "Stalk switch",
        [(cx + s * 0.19, 0.084, cz + 0.015), (cx + s * 0.237, 0.07, cz + 0.022)],
        0.018,
        ink,
        HIDE,
    )
    tube(
        "Rotary detent",
        [(cx + s * 0.216, 0.076, cz + 0.019), (cx + s * 0.22, 0.075, cz + 0.02)],
        0.019,
        alloy,
        SATIN,
    )
    grid(
        "Gear paddle",
        [
            [
                (cx + s * (x + dx), y + d, cz + z)
                for dx, d in [
                    (-0.016, 0.009),
                    (-0.016, 0.002),
                    (-0.013, 0),
                    (0.011, 0),
                    (0.016, 0.002),
                    (0.016, 0.009),
                ]
            ]
            for x, y, z in [
                (0.139, 0.094, -0.063),
                (0.149, 0.089, -0.012),
                (0.16, 0.087, 0.032),
                (0.152, 0.083, 0.066),
                (0.145, 0.079, 0.081),
            ]
        ],
        alloy,
        SATIN,
    )
    label("+" if s == 1 else "-", cx + s * 0.152, 0.079, cz + 0.063, 0.029, black, HIDE)


def rim(t, a):
    # Elliptical grips with thumb swells and a flattened lower arc.
    swell = exp(-(((abs(t) - 1.03) / 0.24) ** 2))
    x = (0.182 + (0.019 + 0.006 * swell) * cos(a) - 0.004 * swell) * sin(t)
    y = (0.021 + 0.004 * swell) * sin(a)
    z = 0.198 * cos(t)
    z = 0.5 * (z - 0.145 + sqrt((z + 0.145) ** 2 + 0.00013))
    return cx + x, cy + y, cz + z + 0.019 * cos(a) * (cos(t) if cos(t) > -0.8 else -1)


for s in (-1, 1):
    for lo, hi, col, part, count in [
        (0, 0.037, ember, WHEEL, 2),
        (0.037, 0.83, ink, RIM, 22),
        (0.83, 2.23, "24252a", GRIP, 40),
        (2.23, pi, ink, RIM, 32),
    ]:
        grid(
            "Leather grip",
            [[rim(s * t, a) for a in circle(16)] for t in span(lo, hi, count)],
            col,
            part,
            True,
        )
    for t in [0.83, 2.23]:
        tube("Welt", [rim(s * t, a) for a in span(0, 2 * pi, 16)], 0.0015, black, RIM)
    for a in [3.94, 4.19]:
        tube(
            "Cross stitch",
            [rim(s * t, a) for t in span(0.045, pi, 80)],
            0.0013,
            thread,
            WHEEL,
            5,
        )

    # Scalloped branches, switch pods and satin thumb rollers.
    grid(
        "Spoke",
        [
            [
                (cx + s * x, y + offset, cz + z + h * factor)
                for factor, offset in [
                    (1, 0.023),
                    (1, 0.007),
                    (0.89, 0),
                    (0.71, -0.004),
                    (-0.68, -0.004),
                    (-0.91, 0),
                    (-1, 0.009),
                    (-1, 0.03),
                ]
            ]
            for x, y, z, h in [
                (0.042, 0.011, -0.008, 0.048),
                (0.08, 0.02, -0.009, 0.036),
                (0.127, 0.025, 0.001, 0.031),
                (0.146, 0.024, 0.004, 0.032),
                (0.17, 0.031, 0.011, 0.044),
            ]
        ],
        alloy,
        ALUMINIUM,
    )
    tube(
        "Lower fork",
        [
            (cx + s * x, y, cz + z)
            for x, y, z in [
                (0.055, 0.026, -0.026),
                (0.039, 0.03, -0.065),
                (0.027, 0.031, -0.116),
                (0.031, 0.039, -0.15),
            ]
        ],
        0.013,
        graphite,
        ALUMINIUM,
        12,
    )
    tube(
        "Fork edge",
        [
            (cx + s * x, y, cz + z)
            for x, y, z in [
                (0.059, 0.015, -0.031),
                (0.041, 0.017, -0.07),
                (0.03, 0.018, -0.12),
                (0.035, 0.022, -0.136),
            ]
        ],
        0.004,
        alloy,
        ALUMINIUM,
    )
    box(
        "Switch pod",
        (cx + s * 0.109, 0.019, cz - 0.005),
        (0.077, 0.027, 0.049),
        black,
        0.012,
        KEY,
        -s * 0.122,
    )
    for z in [-0.016, 0.005]:
        box(
            "Button",
            (cx + s * 0.094, 0.005, cz + z),
            (0.022, 0.009, 0.017),
            ink,
            0.004,
            KEY,
        )
        label("+" if z > 0 else "-", cx + s * 0.094, -0.001, cz + z, 0.014, white, KEY)
    box(
        "Roller",
        (cx + s * 0.125, 0.005, cz - 0.002),
        (0.022, 0.016, 0.022),
        metal,
        0.007,
        ALUMINIUM,
    )
    for i in range(-2, 3):
        box(
            "Flute",
            (cx + s * 0.125, -0.003, cz - 0.002 + i * 0.003),
            (0.02, 0.002, 0.001),
            alloy,
            0,
            ALUMINIUM,
        )

turned(
    "Boss",
    cx,
    0,
    cz,
    [(0.069, 0.056), (0.073, 0.022), (0.071, 0.009), (0.068, 0.005), (0.064, 0.005)],
    metal,
    ALUMINIUM,
)
turned(
    "Airbag",
    cx,
    0,
    cz,
    [
        (0.066, 0.012),
        (0.065, 0.003),
        (0.061, -0.004),
        (0.054, -0.008),
        (0.039, -0.009),
        (0.029, -0.008),
        (0.026, 0.0),
    ],
    ink,
    RIM,
)
bezel(cx, -0.01, cz, 0.031, 0.003, alloy, ALUMINIUM)
disc("Enamel", cx, -0.008, cz, 0.027, 0.009, black, KEY)
# Three towers of the Queensferry Crossing on the centre medallion.
for i in [-1, 0, 1]:
    x = cx + 0.012 * i
    h = 0.015 - 0.004 * abs(i)
    box("Tower", (x, -0.014, cz + 0.004), (0.002, 0.002, h + 0.006), ember, 0, KEY)
    for s in (-1, 1):
        tube(
            "Stay",
            [(x, -0.014, cz + h), (x + s * 0.008, -0.014, cz)],
            0.001,
            alloy,
            ALUMINIUM,
            4,
        )
box("Bridge", (cx, -0.014, cz), (0.044, 0.002, 0.002), alloy, 0, ALUMINIUM)
label("F O R T H", cx, -0.015, cz - 0.01, 0.009, white, KEY)
label("G T", cx, 0.036, cz - 0.146, 0.017, alloy, ALUMINIUM)
bpy.context.view_layer.update()
pivot = Matrix.Translation((cx, cy, cz))
tilt = (
    Matrix.Translation((0, -0.052, 0.009))
    @ pivot
    @ Matrix.Rotation(-0.32, 4, "X")
    @ pivot.inverted()
)
for obj, _, _ in parts[wheel_start:]:
    obj.matrix_world = tilt @ obj.matrix_world

# Export the evaluated mesh with split normals. Glass draws last for interior blending.
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
verts, indices, lookup = [], [], {}
exterior = [p for p in parts[:cabin_start] if p[2] != GLASS]
panes = [p for p in parts[:cabin_start] if p[2] == GLASS]
for i, (obj, rgb, part) in enumerate(exterior + parts[cabin_start:] + panes):
    if i == len(exterior):
        first_inside = len(indices)
    if i == len(parts) - len(panes):
        first_glass = len(indices)
    o = obj.evaluated_get(graph)
    m = o.to_mesh()
    m.calc_loop_triangles()
    rotation = o.matrix_world.to_3x3()
    for t in m.loop_triangles:
        for loop in t.loops:
            p = o.matrix_world @ m.vertices[m.loops[loop].vertex_index].co
            n = rotation @ m.corner_normals[loop].vector
            v = (
                *[round(c * 1000) for c in (p.x, p.z, -p.y)],
                *[round(c * 127) for c in (n.x, n.z, -n.y)],
                *rgb,
                part,
            )
            if v not in lookup:
                lookup[v] = len(lookup)
                verts.extend(v)
            indices.append(lookup[v])
    o.to_mesh_clear()
# Bake local contact shadows into the cabin vertex colours once. Cast into
# the visible hemisphere, including for open lofts with inward normals.
points = [Vector(verts[i : i + 3]) for i in range(0, len(verts), 10)]
tree = BVHTree.FromPolygons(
    points,
    [indices[i : i + 3] for i in range(first_inside, first_glass, 3)],
    all_triangles=True,
)
rays = [
    Vector((sqrt(1 - z * z) * cos(i * 2.4), sqrt(1 - z * z) * sin(i * 2.4), z))
    for i in range(48)
    for z in [(i + 0.5) / 24 - 1]
]
for idx in set(indices[first_inside:first_glass]):
    i = idx * 10
    if verts[i + 9] not in (HIDE, SATIN, WEAVE, RIM, GRIP, ALUMINIUM):
        continue
    v = points[idx]
    n = Vector(verts[i + 3 : i + 6]).normalized()
    if n.dot(Vector((390, 1172, 490)) - v) < 0:
        n.negate()
    shadow = 0
    for ray in rays:
        weight = ray.dot(n)
        if weight > 0:
            distance = tree.ray_cast(v + n * 1.6, ray, 98)[3]
            if distance is not None:
                shadow += weight * (1 - distance / 98)
    verts[i + 6 : i + 9] = [
        round(c * (1 - shadow * 0.055)) for c in verts[i + 6 : i + 9]
    ]
(out / "forth.json").write_text(
    json.dumps(
        {"vertices": verts, "indices": indices, "cabin": [first_inside, first_glass]},
        separators=(",", ":"),
    )
    + "\n"
)

scene.world = bpy.data.worlds.new("Studio")
scene.world.color = (0.23, 0.29, 0.41)
for xyz, power, w, h in [
    ((-3, -3, 6), 700, 5, 1.2),
    ((-4, 5, 2.45), 260, 4, 1.5),
    ((3, 2, 4), 480, 1, 5),
    ((0, -5, 2), 185, 5, 0.6),
    ((4, -2, 1.5), 150, 0.5, 4),
]:
    bpy.ops.object.light_add(type="AREA", location=xyz)
    light = bpy.context.object
    light.data.energy = power
    light.data.shape = "RECTANGLE"
    light.data.size = w
    light.data.size_y = h
    light.rotation_euler = (-light.location).to_track_quat("-Z", "Y").to_euler()
bpy.ops.object.camera_add()
cam = scene.camera = bpy.context.object
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 1440
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
for name, eye, aim, lens in [
    ("front", (4.29, 6.60, 2.02), (0, 0.33, 0.64), 54),
    ("side", (8.0, 0, 1.35), (0, 0, 0.675), 54),
    ("nose", (0, 6.36, 1.19), (0, 0, 0.65), 66),
    ("chase", (3.77, -6.85, 2.64), (0, 0, 0.69), 54),
    ("driver", (0.39, -0.49, 1.172), (0.39, 1.2, 0.77), 17),
]:
    for obj, _, _ in parts[cabin_start:]:
        obj.hide_render = name != "driver"
    for obj, _, _ in panes:
        obj.hide_render = name == "driver"
    cam.location = eye
    cam.rotation_euler = (Vector(aim) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lens
    scene.render.filepath = str(out / (name + ".png"))
    bpy.ops.render.render(write_still=True)
for obj, _, _ in parts:
    obj.hide_render = False
scene.render.filepath = "//renders/"
bpy.ops.wm.save_as_mainfile(filepath=str(out / "Forth.blend"))
