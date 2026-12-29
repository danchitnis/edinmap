"""ALBA R7. Blender 5.3 studio and game mesh. Draw in mm, +Y forward, +Z up."""

import json
import sys
from itertools import pairwise
from math import copysign, cos, pi, sin, sqrt, tau
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

if "--" not in sys.argv or sys.argv.index("--") != len(sys.argv) - 2:
    raise ValueError("Pass one output directory after --")
out = Path(sys.argv[-1])
out.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
V = Vector

# Finish index occupies the upper bits of the runtime joint field.
# Base colour, finish, metalness, roughness
carbon = ("202632", 3, 0.25, 0.31)
rubber = ("17191d", 0, 0.04, 0.67)
tread = ("26282c", 0, 0.02, 0.58)
shadow = ("080b11", 0, 0, 0.84)
black = ("121721", 1, 0.36, 0.21)
iron = ("454950", 2, 0.72, 0.36)
silver = ("b5bdca", 2, 0.87, 0.24)
chrome = ("dae2ef", 2, 0.96, 0.13)
titanium = ("96897f", 2, 0.81, 0.32)
gold = ("cd8a38", 2, 0.76, 0.23)
bronze = ("906035", 2, 0.62, 0.34)
paint = ("d8132a", 1, 0.32, 0.19)
scarlet = ("ff392b", 1, 0.18, 0.20)
pearl = ("eceded", 1, 0.19, 0.22)
bordeaux = ("6e091a", 1, 0.42, 0.23)
visor = ("1a263d", 5, 0.84, 0.10)
leather = ("22252e", 4, 0.04, 0.49)
flex = ("10141e", 6, 0.02, 0.62)
suit = ("cf1927", 4, 0.05, 0.43)
hide = ("e2e1d9", 4, 0.03, 0.48)
patch = ("faf4e8", 0, 0.02, 0.41)
amber = ("ffa522", 1, 0.18, 0.25)
red = ("fe1e07", 1, 0.1, 0.22)
glass = ("7ba1bf", 7, 0.03, 0.08)
materials = {}
objects = []
groups = {}
group = "Chassis"


def part(name, points, faces, c, j=0):
    if group not in groups:
        groups[group] = bpy.data.collections.new(group)
        scene.collection.children.link(groups[group])
    data = bpy.data.meshes.new(name)
    data.from_pydata([V(p) * 0.001 for p in points], [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    groups[group].objects.link(obj)
    obj["joint"] = j
    objects.append((data, c, j))
    if c not in materials:
        rgb, finish, metal, rough = c
        mat = bpy.data.materials.new(rgb + " / " + str(finish))
        if not mat.node_tree:
            mat.use_nodes = True
        node = mat.node_tree.nodes["Principled BSDF"]
        mat.diffuse_color = [(v / 255) ** 2.2 for v in bytes.fromhex(rgb)] + [1]
        node.inputs["Base Color"].default_value = mat.diffuse_color
        node.inputs["Metallic"].default_value = metal
        node.inputs["Roughness"].default_value = rough
        if finish in (1, 3, 5):
            node.inputs["Coat Weight"].default_value = 0.72
            node.inputs["Coat Roughness"].default_value = 0.13
        if c == glass:
            node.inputs["Alpha"].default_value = 0.2
        if c == red:
            node.inputs["Emission Color"].default_value = (1, 0.007, 0.001, 1)
            node.inputs["Emission Strength"].default_value = 2.0
        if finish in (4, 6) or c == tread:
            noise = mat.node_tree.nodes.new("ShaderNodeTexNoise")
            noise.inputs["Scale"].default_value = 160
            bump = mat.node_tree.nodes.new("ShaderNodeBump")
            bump.inputs["Distance"].default_value = 0.0005
            bump.inputs["Strength"].default_value = 0.31
            mat.node_tree.links.new(noise.outputs["Fac"], bump.inputs["Height"])
            mat.node_tree.links.new(bump.outputs["Normal"], node.inputs["Normal"])
        materials[c] = mat
    data.materials.append(materials[c])
    for f in data.polygons:
        f.use_smooth = True


def surface(name, rows, c, j=0, closed=True, caps=True, loop=False):
    n = len(rows[0])
    faces = []
    for k in range(len(rows) if loop else len(rows) - 1):
        a, b = k * n, (k + 1) % len(rows) * n
        for i in range(n if closed else n - 1):
            u = (i + 1) % n
            faces.append((a + i, a + u, b + u, b + i))
    if caps and closed and not loop:
        faces.extend(
            [list(reversed(range(n))), list(range(n * (len(rows) - 1), n * len(rows)))]
        )
    part(name, [p for row in rows for p in row], faces, c, j)


def spline(rows, steps=3):
    result = []
    for k in range(len(rows) - 1):
        a, b, c, d = (
            rows[max(0, k - 1)],
            rows[k],
            rows[k + 1],
            rows[min(k + 2, len(rows) - 1)],
        )
        for i in range(steps):
            t = i / steps
            result.append(
                tuple(
                    v
                    + 0.5
                    * t
                    * (
                        w
                        - u
                        + t * (2 * u - 5 * v + 4 * w - z + t * (3 * (v - w) + z - u))
                    )
                    for u, v, w, z in zip(a, b, c, d, strict=True)
                )
            )
    return result + [rows[-1]]


def angles(n):
    return [i * tau / n for i in range(n)]


def power(x, e):
    return copysign(abs(x) ** e, x)


def loft(name, sections, c, j=0, vertical=False, e=0.75, n=20, steps=3):
    def ring(x, y, z, w, h):
        return [
            (x + w * power(cos(t), e), y + h * power(sin(t), e), z)
            if vertical
            else (x + w * power(cos(t), e), y, z - h * power(sin(t), e))
            for t in angles(n)
        ]

    stations = spline(sections, steps)
    rows = [ring(*row) for row in stations]
    surface(name, rows, c, j)

    # Cut the racing panels from the same pattern as the leather. Keeping
    # the same rings and angular samples avoids intersecting a curved seam.
    def panel(
        label,
        start,
        end,
        left,
        right,
        colour,
        relief,
        side=1 if sections[0][0] >= 0 else -1,
    ):
        strip = []
        for k in range(start, end + 1):
            centre = V(stations[k][:3])

            def lift(i, k=k, centre=centre):
                index = (i if side == 1 else n // 2 - i) % n
                p = V(rows[k][index])
                return p + (p - centre).normalized() * relief

            line = [lift(i) for i in range(left, right + 1)]
            strip.append(line if side == 1 else line[::-1])
        surface(label, strip, colour, j, False)

    if name == "Thigh":
        panel("Thigh inset", 3, 17, -4, 2, suit, 2)
        panel("Upper piping", 3, 17, -4, -3, hide, 3)
        panel("Lower piping", 5, 17, 1, 2, flex, 3)
        for k in [6, 8, 10]:
            panel("Thigh flash", k, k + 1, -2, 0, hide, 3)
    if name == "Upper arm":
        panel("Bicep panel", 3, 12, -4, 1, leather, 2.1)
        panel("Sleeve flash", 8, 9, -4, 1, hide, 3.3)
    if name == "Sleeve":
        panel("Forearm stripe", 4, 10, -3, -1, hide, 2.7)
    if name == "Leathers":
        for side in (-1, 1):
            panel("Lateral flex", 12, 20, -3, 1, flex, 2.4, side)
            panel("Side seam", 12, 20, -4, -3, hide, 3, side)
    if name == "Glove cuff":
        panel("Cuff piping", 1, 6, -5, -4, hide, 3)


def oval(name, p, r, c, j=0, n=14):
    x, y, z = p
    w, d, h = r
    loft(
        name,
        [
            (x, y, z + h * sin(t), w * cos(t), d * cos(t))
            for t in [(i / 8 - 0.5) * 3.11 for i in range(9)]
        ],
        c,
        j,
        True,
        1,
        n,
        1,
    )


def tube(name, a, b, r, c, j=0, end=None, n=10, bevel=0):
    a, b = V(a), V(b)
    axis = (b - a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    end = end or r
    profile = [(a, r), (b, end)]
    if bevel:
        q = min(bevel, (b - a).length * 0.4, r * 0.45, end * 0.45)
        profile = [(a, r - q), (a + axis * q, r), (b - axis * q, end), (b, end - q)]
    surface(
        name,
        [[p + s * (u * cos(t) + v * sin(t)) for t in angles(n)] for p, s in profile],
        c,
        j,
    )


def path(name, knots, r, c, j=0, n=7, steps=3):
    u = V((0, 0, 0))
    points = list(map(V, spline(knots, steps)))
    rows = []
    for k, p in enumerate(points):
        axis = (
            points[min(len(points) - 1, k + 1)] - points[max(0, k - 1)]
        ).normalized()
        u = (
            axis.orthogonal().normalized()
            if k == 0
            else (u - axis * axis.dot(u)).normalized()
        )
        v = axis.cross(u)
        rows.append([p + r * (u * cos(t) + v * sin(t)) for t in angles(n)])
    surface(name, rows, c, j)


def band(name, pairs, c, j=0, steps=3):
    sections = spline([(*a, *b) for a, b in pairs], steps)
    surface(name, [[p[:3], p[3:]] for p in sections], c, j, False)


def screw(x, y, z, r=5, j=0):
    tube(
        "Stainless fastener", (x, y, z - 2), (x, y, z + 2), r, silver, j, n=10, bevel=1
    )
    tube("Hex socket", (x, y, z + 1), (x, y, z + 2.8), r * 0.46, shadow, j, n=6)


def wheels():
    for joint, y, w in [(1, -715, 103), (2, 715, 64)]:

        def rim(name, profile, color, y=y, joint=joint, n=64):
            surface(
                name,
                [
                    [(x, y + d * cos(t), 315 + d * sin(t)) for x, d in profile]
                    for t in angles(n)
                ],
                color,
                joint,
                True,
                False,
                True,
            )

        shoulder = [
            (0, 315),
            (0.24, 313.7),
            (0.49, 308),
            (0.71, 299),
            (0.84, 290),
            (0.935, 276),
            (0.993, 257),
            (1, 247),
            (0.977, 239),
            (0.86, 222),
            (0.83, 213),
        ]
        profile = [(x * w, d) for x, d in shoulder]
        rim(
            "Radial slick", profile + [(-x, d) for x, d in reversed(profile[1:])], tread
        )
        a = w * 0.87
        rim(
            "Forged rim",
            [
                (-a, 223),
                (a, 223),
                (a, 215),
                (a * 0.94, 207),
                (a * 0.72, 204),
                (-a * 0.72, 204),
                (-a * 0.94, 207),
                (-a, 215),
            ],
            black,
        )
        tube("Wheel hub", (-a, y, 315), (a, y, 315), 40, iron, joint, n=24, bevel=5)
        for s in [-1, 1]:
            x = s * a
            rim(
                "Diamond cut edge",
                [(x, 222), (x * 1.015, 221), (x * 1.015, 218), (x, 217)],
                silver,
            )
            rim("Rim tape", [(x, 217), (x * 1.01, 214), (x, 211)], scarlet)
            rim(
                "Sidewall bead",
                [(s * w * 0.965, 238), (s * w * 0.994, 242), (s * w * 0.98, 244)],
                rubber,
            )
            for i, t in enumerate(angles(7)):

                def polar(xx, d, angle, y=y):
                    return (xx, y + d * cos(angle), 315 + d * sin(angle))

                rows = []
                for d, offset, r in [
                    (28, 0, 15),
                    (54, 0.03, 13),
                    (106, 0.115, 9),
                    (181, 0.16, 7),
                    (208, 0.18, 13),
                ]:
                    tt = t + offset + s * d * 0.00053
                    rows.append(
                        [
                            polar(
                                s * (26 - d * 0.058) + r * power(cos(k), 0.56),
                                d,
                                tt - r * power(sin(k), 0.56) / d,
                            )
                            for k in angles(8)
                        ]
                    )
                surface("Swept spoke", rows, iron, joint)
            if joint == 1 and s < 0:
                continue
            x = s * (56 if joint == 2 else 109)
            d = 161 if joint == 2 else 116
            rim(
                "Floating disc",
                [(x, d), (x, d - 35), (x - 5 * s, d - 35), (x - 5 * s, d)],
                silver,
            )
            rim(
                "Disc carrier",
                [(x, d - 34), (x, d - 50), (x - 3 * s, d - 50), (x - 3 * s, d - 34)],
                iron,
            )
            for t in angles(9):
                tube(
                    "Spider",
                    (x, y + 26 * cos(t), 315 + 26 * sin(t)),
                    (x, y + (d - 39) * cos(t + 0.21), 315 + (d - 39) * sin(t + 0.21)),
                    9,
                    iron,
                    joint,
                    n=6,
                )
                for rad, a0, r, c in [
                    (d - 37, t, 6, gold),
                    (d - 14, t, 3, shadow),
                    (d - 23, t + 0.22, 3, shadow),
                    (d - 14, t + 0.44, 3, shadow),
                ]:
                    p = y + rad * cos(a0)
                    q = 315 + rad * sin(a0)
                    tube(
                        "Disc hardware",
                        (x, p, q),
                        (x + s * 1.6, p, q),
                        r,
                        c,
                        joint,
                        n=7,
                    )
    # Rear drive and roller chain
    for y, z, d in [(-715, 315, 109), (-152, 425, 44)]:
        tube(
            "Chain wheel",
            (-121, y, z),
            (-113, y, z),
            d,
            bronze,
            1 if y == -715 else 0,
            n=44,
            bevel=2,
        )
        for t in angles(8):
            p, q = y + d * 0.66 * cos(t), z + d * 0.66 * sin(t)
            tube(
                "Carrier recess",
                (-122, p, q),
                (-120, p, q),
                d * 0.19,
                shadow,
                1 if y == -715 else 0,
                n=10,
            )
    for s in [-1, 1]:
        tube("Chain", (-116, -715, 315 + 109 * s), (-116, -152, 425 + 44 * s), 6, iron)
        for i in range(37):
            t = i / 37
            y = -715 + t * 563
            z = 315 + t * 110 + s * (109 - 65 * t)
            tube("Gold roller", (-124, y, z), (-110, y, z), 4.2, gold, n=6)
    for t in angles(44)[11:34]:
        y = -715 + 111 * cos(t)
        z = 315 + 111 * sin(t)
        tube("Chain link", (-124, y, z), (-110, y, z), 6.1, iron, n=7)
        tube("Pin", (-125, y, z), (-124, y, z), 3.9, gold, n=6)


def chassis():
    loft(
        "Crankcase",
        [
            (0, -289, 459, 99, 76),
            (0, -218, 422, 155, 147),
            (0, -30, 450, 195, 207),
            (0, 220, 491, 188, 201),
            (0, 326, 566, 93, 113),
        ],
        iron,
    )
    for s in [-1, 1]:
        x = s * 152
        loft(
            "Box swingarm",
            [
                (x, -787, 316, 4, 7),
                (x, -763, 322, 19, 31),
                (x, -668, 336, 24, 42),
                (s * 144, -498, 368, 28, 57),
                (s * 131, -352, 436, 34, 81),
                (s * 131, -195, 467, 39, 65),
                (s * 122, -126, 458, 25, 46),
            ],
            carbon,
            e=0.44,
            n=12,
        )
        band(
            "Machined rib",
            [
                ((s * 172, -752, 332), (s * 172, -752, 345)),
                ((s * 178, -609, 350), (s * 178, -602, 377)),
                ((s * 169, -425, 391), (s * 169, -425, 455)),
                ((s * 169, -223, 456), (s * 169, -223, 519)),
            ],
            iron,
        )
        for r, d, c, n in [
            (32, 179, iron, 20),
            (24, 192, silver, 6),
            (15, 194, black, 16),
            (11, 196, shadow, 16),
        ]:
            tube("Spindle", (x, -715, 315), (s * d, -715, 315), r, c, n=n, bevel=2)
        for i in range(3):
            tube(
                "Chain adjuster",
                (s * 172, -767 + i * 9, 325),
                (s * 172, -767 + i * 9, 303),
                1.2,
                silver,
                n=5,
            )
        x = s * 97
        for z1, z2, r, c in [
            (287, 390, 36, iron),
            (379, 613, 23, chrome),
            (560, 932, 31, gold),
            (548, 563, 34, black),
            (832, 869, 35, carbon),
        ]:
            tube(
                "Inverted fork",
                (x, 715 - (z1 - 315) * 0.39, z1),
                (x, 715 - (z2 - 315) * 0.39, z2),
                r,
                c,
                3,
                n=16,
                bevel=3,
            )
        for r, d, c in [(20, 135, silver), (13, 137, black)]:
            tube("Front axle", (x, 715, 315), (s * d, 715, 315), r, c, 3, n=16, bevel=2)
        loft(
            "Radial caliper",
            [
                (s * 70, 528, 334, 13, 24),
                (s * 73, 547, 348, 25, 69),
                (s * 74, 589, 358, 24, 70),
                (s * 72, 608, 370, 12, 46),
            ],
            bronze,
            3,
            e=0.6,
            n=12,
        )
        for z in [324, 370, 404]:
            tube(
                "Piston",
                (s * 87, 562, z),
                (s * 102, 562, z),
                15,
                gold,
                3,
                n=12,
                bevel=2,
            )
        path(
            "Braided brake line",
            [
                (s * 98, 564, 406),
                (s * 132, 547, 552),
                (s * 127, 496, 674),
                (s * 158, 435, 861),
            ],
            3,
            rubber,
            3,
        )
        for r, d, c in [
            (103, 176, iron),
            (86, 191, bronze),
            (65, 193, carbon),
            (36, 196, iron),
        ]:
            tube(
                "Clutch cover",
                (s * 110, -88, 414),
                (s * d, -88, 414),
                r,
                c,
                n=24,
                bevel=4,
            )
        for k in [-1, 1]:
            path(
                "Frame trellis",
                [
                    (s * 76, 357, 842),
                    (s * 150, 123, 711 + k * 68),
                    (s * 176, -143, 562 + k * 74),
                    (s * 132, -273, 476),
                ],
                18,
                iron,
            )
        tube("Rearset", (s * 146, -184, 338), (s * 269, -184, 338), 12, silver, bevel=2)
        path(
            "Rear subframe",
            [
                (s * 113, -92, 609),
                (s * 117, -312, 638),
                (s * 89, -634, 763),
                (s * 85, -838, 861),
            ],
            16,
            black,
        )
        # Tapered under-tail titanium silencers with rolled tips and recessed cores.
        path(
            "Exhaust header",
            [
                (s * 76, 217, 467),
                (s * 82, 302, 298),
                (s * 101, 161, 175),
                (s * 126, -197, 208),
                (s * 173, -352, 369),
                (s * 155, -504, 595),
                (s * 93, -710, 754),
            ],
            30,
            titanium,
            n=12,
        )
        x = s * 82
        tube(
            "Silencer",
            (s * 123, -610, 692),
            (x, -926, 812),
            54,
            iron,
            end=62,
            n=24,
            bevel=8,
        )
        # Rolled metal lip with a recessed bore rather than a flat cap.
        axis = V((0, -1, 0.38)).normalized()
        end = V((x, -930, 814))
        u = V((1, 0, 0))
        v = axis.cross(u)
        rings = [
            (61, -5),
            (63, 1),
            (61, 9),
            (57, 21),
            (54, 23),
            (50, 22),
            (48, 18),
            (47, 3),
        ]
        surface(
            "Rolled titanium edge",
            [
                [end + axis * h + (u * cos(t) + v * sin(t)) * r for t in angles(36)]
                for r, h in rings
            ],
            silver,
            caps=False,
        )
        tube("Dark baffle", end + axis * 2, end + axis * 4, 49, shadow, n=32)
        tube("Exhaust core", end + axis * 4, end + axis * 6, 32, rubber, n=32)
        for a in angles(16):
            p = end + (u * cos(a) + v * sin(a)) * 39
            tube("Baffle perforations", p + axis * 4, p + axis * 6, 4, iron, n=6)
        for y in [-784, -835, -886]:
            z = 812 + (abs(y) - 926) * 0.38
            tube(
                "Silencer band",
                (x, y, z),
                (x, y - 8, z + 3),
                63,
                titanium,
                n=22,
                bevel=1,
            )
    tube("Monoshock", (0, -342, 409), (0, -388, 718), 29, iron)
    path(
        "Spring",
        [
            (44 * cos(t), -347 + 44 * sin(t) - 0.61 * t, 430 + 4.51 * t)
            for t in [i * 0.36 for i in range(156)]
        ],
        8,
        gold,
        n=7,
        steps=1,
    )
    for j, y, w in [(0, -715, 119), (3, 715, 85)]:
        rows = []
        for k in range(19):
            t = (-0.51 + k * 0.088) if not j else (-0.86 + k * 0.096)
            rows.append(
                [
                    (
                        w * sin(a),
                        y + (343 - 56 * (1 - cos(a))) * sin(t),
                        315 + (343 - 56 * (1 - cos(a))) * cos(t),
                    )
                    for a in [(l - 7) * 0.18 for l in range(15)]
                ]
            )
        surface("Wheel hugger", rows, carbon if not j else paint, j, False)


def bodywork():
    loft(
        "Pressed fuel tank",
        [
            (0, -246, 758, 63, 42),
            (0, -175, 788, 148, 92),
            (0, -85, 823, 199, 141),
            (0, 50, 852, 223, 152),
            (0, 158, 851, 203, 135),
            (0, 243, 845, 144, 92),
            (0, 304, 821, 99, 42),
        ],
        paint,
        e=0.78,
        n=32,
    )
    loft(
        "Tank spine",
        [
            (0, -189, 873, 37, 4),
            (0, -82, 961, 55, 10),
            (0, 51, 1001, 69, 8),
            (0, 155, 985, 63, 6),
            (0, 254, 926, 32, 6),
        ],
        carbon,
        n=16,
    )
    for r, z, c in [
        (58, 993, black),
        (50, 996, silver),
        (39, 998, iron),
        (23, 999, black),
    ]:
        tube("Fuel filler", (0, 137, 970), (0, 137, z), r, c, n=32, bevel=2)
    for a in angles(8):
        screw(45 * cos(a), 137 + 45 * sin(a), 997, 3)
    loft(
        "Seat base",
        [
            (0, -942, 895, 81, 13),
            (0, -779, 836, 149, 87),
            (0, -566, 759, 147, 89),
            (0, -391, 734, 146, 64),
            (0, -175, 713, 109, 73),
        ],
        carbon,
        n=24,
    )
    loft(
        "Race foam",
        [
            (0, -709, 867, 117, 46),
            (0, -602, 839, 139, 42),
            (0, -486, 801, 147, 35),
            (0, -337, 786, 139, 29),
            (0, -172, 797, 96, 31),
        ],
        rubber,
    )
    loft(
        "Tail cowl",
        [
            (0, -1028, 977, 70, 9),
            (0, -997, 966, 134, 27),
            (0, -929, 947, 165, 44),
            (0, -837, 917, 176, 56),
            (0, -727, 882, 157, 53),
            (0, -604, 835, 121, 36),
        ],
        paint,
        e=0.6,
        n=28,
    )
    loft(
        "Tail inset",
        [
            (0, -1029, 987, 41, 1),
            (0, -947, 991, 72, 5),
            (0, -850, 973, 101, 4),
            (0, -721, 930, 114, 9),
            (0, -629, 878, 88, 7),
        ],
        carbon,
        n=16,
    )
    loft(
        "Ducktail",
        [
            (0, -1043, 993, 67, 2),
            (0, -1015, 997, 128, 5),
            (0, -953, 991, 146, 4),
            (0, -896, 985, 111, 1),
        ],
        paint,
        n=16,
    )
    loft(
        "Undertray",
        [
            (0, -1010, 938, 75, 10),
            (0, -961, 923, 131, 19),
            (0, -795, 874, 150, 19),
            (0, -554, 733, 118, 21),
        ],
        black,
    )
    loft(
        "Belly",
        [
            (0, -395, 233, 68, 6),
            (0, -275, 211, 132, 38),
            (0, -66, 216, 174, 62),
            (0, 166, 241, 201, 111),
            (0, 316, 301, 183, 133),
            (0, 440, 449, 94, 32),
        ],
        carbon,
        n=20,
    )
    loft(
        "Radiator",
        [(0, 291, 540, 166, 166), (0, 335, 547, 177, 184), (0, 386, 551, 174, 172)],
        iron,
        e=0.38,
        n=12,
        steps=1,
    )
    for k in range(15):
        tube(
            "Radiator fins",
            (-157, 386, 402 + k * 19),
            (157, 386, 402 + k * 19),
            4,
            shadow,
            n=5,
        )
    loft(
        "Upper fairing",
        [
            (0, 333, 755, 227, 44),
            (0, 448, 785, 271, 110),
            (0, 565, 825, 287, 115),
            (0, 715, 859, 245, 90),
            (0, 831, 879, 159, 49),
            (0, 863, 892, 82, 16),
        ],
        paint,
        e=0.63,
        n=32,
    )
    loft(
        "Ram air duct",
        [
            (0, 753, 862, 109, 50),
            (0, 821, 861, 97, 42),
            (0, 863, 861, 73, 21),
            (0, 871, 862, 62, 12),
        ],
        shadow,
        e=0.53,
    )
    for s in [-1, 1]:

        def panels(name, coords, col, s=s):
            # Rails follow the crease and leading edge of a moulded panel.
            loft(
                name,
                [(x * s, y, z, w, h) for x, y, z, w, h in coords],
                col,
                e=0.58,
                n=16,
            )

        panels(
            "Tail blade",
            [
                (119, -1018, 979, 11, 5),
                (150, -963, 955, 15, 14),
                (176, -839, 924, 13, 22),
                (158, -728, 897, 9, 21),
                (138, -654, 855, 4, 6),
            ],
            pearl,
        )
        panels(
            "Seat side duct",
            [
                (110, -972, 915, 7, 3),
                (149, -931, 912, 22, 11),
                (156, -800, 868, 22, 27),
                (141, -701, 823, 9, 15),
                (121, -597, 751, 6, 4),
            ],
            carbon,
        )
        # Double curved LED strips, dark surround and tapered lens.
        for height, rad, col, j in [
            (0, 14, bordeaux, 0),
            (4, 5, red, 4),
            (-7, 2.7, red, 4),
        ]:
            offset = 13 if j else 0
            path(
                "Tail light",
                [
                    (s * 13, -1041 - offset, 961 + height),
                    (s * 49, -1040 - offset, 946 + height),
                    (s * 105, -1027 - offset, 947 + height),
                    (s * 147, -991 - offset, 961 + height),
                    (s * 158, -962 - offset, 966 + height),
                ],
                rad,
                col,
                j,
                n=9,
            )
        panels(
            "Lower cowling",
            [
                (94, -351, 222, 11, 4),
                (143, -241, 232, 24, 39),
                (166, -41, 260, 29, 84),
                (192, 152, 302, 34, 124),
                (190, 299, 381, 38, 186),
                (178, 422, 552, 28, 123),
                (174, 473, 633, 11, 22),
            ],
            paint,
        )
        # Bespoke italic ALBA letterforms on the belly pan.
        glyphs = [
            [[(0, 0), (11, 45), (20, 45), (32, 0)], [(5, 18), (24, 18)]],
            [[(1, 45), (1, 0), (28, 0)]],
            [
                [(0, 0), (0, 45), (21, 45), (28, 39), (28, 28), (19, 23), (0, 23)],
                [(19, 23), (30, 19), (30, 6), (21, 0), (0, 0)],
            ],
        ]
        for i, glyph in enumerate([*glyphs, glyphs[0]]):
            for stroke in glyph:
                for (u, v), (x, z) in pairwise(stroke):
                    length = sqrt((x - u) ** 2 + (z - v) ** 2)
                    pairs = []
                    for k in range(6):
                        points = []
                        for sign in (-1, 1):
                            yy = u + (x - u) * k / 5 + sign * (z - v) * 3.8 / length
                            zz = v + (z - v) * k / 5 - sign * (x - u) * 3.8 / length
                            y = 114 + s * (i * 43 + yy + 0.16 * zz - 81)
                            points.append((s * 235, y, 252 + zz + 0.145 * y))
                        pairs.append(points)
                    band("ALBA", pairs, pearl, steps=1)
        panels(
            "Belly stripe",
            [
                (148, -237, 204, 6, 2),
                (181, -81, 217, 12, 9),
                (202, 125, 224, 17, 13),
                (212, 268, 264, 12, 13),
                (218, 349, 343, 6, 3),
            ],
            pearl,
        )
        panels(
            "Side fairing",
            [
                (185, -39, 608, 6, 14),
                (194, 41, 528, 19, 116),
                (202, 165, 563, 32, 216),
                (216, 318, 607, 41, 245),
                (231, 435, 678, 45, 204),
                (252, 536, 784, 33, 124),
                (244, 644, 839, 17, 59),
                (197, 747, 868, 9, 10),
            ],
            paint,
        )
        panels(
            "Extractor",
            [
                (217, 66, 493, 6, 14),
                (234, 155, 546, 15, 78),
                (247, 279, 608, 21, 145),
                (259, 404, 704, 18, 141),
                (268, 506, 802, 11, 39),
                (267, 543, 802, 4, 6),
            ],
            shadow,
        )
        for k in range(3):
            panels(
                "Extractor fin",
                [
                    (242, 139, 487 + k * 47, 4, 3),
                    (271, 288, 532 + k * 64, 10, 11),
                    (279, 404, 617 + k * 68, 9, 14),
                    (277, 480, 741 + k * 38, 4, 4),
                ],
                carbon,
            )
        panels(
            "Tank flash",
            [
                (177, -120, 812, 5, 8),
                (213, -11, 875, 8, 28),
                (218, 93, 889, 7, 34),
                (203, 162, 867, 8, 28),
                (158, 231, 837, 5, 6),
            ],
            pearl,
        )
        panels(
            "Lightning flash",
            [
                (206, 12, 605, 4, 6),
                (236, 141, 719, 8, 25),
                (258, 275, 784, 12, 26),
                (270, 395, 843, 11, 20),
                (285, 537, 877, 4, 8),
            ],
            pearl,
        )
        for k in range(2):
            panels(
                "Aerofoil",
                [
                    (281, 396, 685 + k * 85, 23, 2),
                    (300, 463, 705 + k * 85, 64, 8),
                    (303, 572, 733 + k * 85, 66, 9),
                    (267, 682, 755 + k * 85, 40, 4),
                    (229, 722, 773 + k * 85, 12, 2),
                ],
                carbon,
            )
        panels(
            "Endplate",
            [
                (342, 465, 756, 6, 23),
                (363, 516, 771, 6, 45),
                (359, 588, 792, 5, 40),
                (316, 655, 812, 4, 11),
            ],
            paint,
        )
        panels(
            "Headlight pocket",
            [
                (257, 671, 862, 8, 5),
                (218, 761, 876, 16, 37),
                (167, 814, 875, 29, 30),
                (108, 855, 876, 22, 15),
                (84, 866, 873, 6, 4),
            ],
            black,
        )
        for k in range(2):
            path(
                "LED eyebrow",
                [
                    (s * 99, 863, 878 + k * 9),
                    (s * 153, 838, 880 + k * 12),
                    (s * 203, 804, 888 + k * 12),
                    (s * 247, 733, 902 + k * 10),
                ],
                3.6,
                pearl,
                5,
            )
        for x, y, z in [(272, 468, 801), (229, 166, 382), (193, 6, 266)]:
            tube("Fairing bolt", (s * x, y, z), (s * (x + 8), y, z), 6, silver, n=8)


def instruments():
    # TFT screen, rubber isolation, fasteners and shift lights.
    for w, h, y, c in [
        (144, 78, 533, carbon),
        (135, 72, 525, iron),
        (133, 70, 520, black),
        (123, 59, 514, rubber),
    ]:
        loft(
            "TFT enclosure",
            [
                (0, y, 1011, w - 5, h - 3),
                (0, y + 6, 1011, w, h),
                (0, y + 14, 1011, w, h),
                (0, y + 21, 1011, w - 4, h - 3),
            ],
            c,
            e=0.27,
            n=24,
            steps=1,
        )
    part(
        "TFT display",
        [(-115, 512, 963), (115, 512, 963), (115, 512, 1063), (-115, 512, 1063)],
        [(0, 1, 2, 3)],
        black,
        6,
    )
    for i in range(-7, 8):
        x = i * 12
        tube("Shift light", (x, 520, 1074), (x, 516, 1074), 3.7, black, 10, n=8)
    for s in [-1, 1]:
        x = s * 97
        for z in [956, 1064]:
            tube(
                "Bezel fastener", (s * 126, 524, z), (s * 126, 516, z), 3.6, silver, n=8
            )
        tube("Top clamp", (0, 427, 893), (s * 111, 477, 899), 28, iron, 3, n=8, bevel=5)
        tube("Yoke brace", (0, 467, 897), (s * 96, 473, 899), 14, black, 3, n=8)
        for z, r, c, n in [
            (928, 38, black, 24),
            (935, 32, gold, 24),
            (940, 24, silver, 6),
            (944, 17, black, 18),
            (949, 13, paint, 12),
            (951, 7, gold, 6),
        ]:
            tube(
                "Preload adjuster", (x, 479, z - 8), (x, 479, z), r, c, 3, n=n, bevel=1
            )
        for a in angles(8):
            screw(x + 26 * cos(a), 479 + 26 * sin(a), 935, 2, 3)
        tube("Clip-on", (s * 105, 469, 899), (s * 338, 351, 864), 14, silver, 3)
        tube("Grip", (s * 189, 429, 890), (s * 331, 356, 865), 19, rubber, 3, n=18)
        tube(
            "Bar weight",
            (s * 324, 360, 865),
            (s * 349, 348, 862),
            21,
            black,
            3,
            n=18,
            bevel=4,
        )
        tube(
            "Switchgear",
            (s * 151, 445, 894),
            (s * 201, 419, 885),
            33,
            carbon,
            3,
            n=12,
            bevel=5,
        )
        for i, c in enumerate([scarlet, black, amber]):
            tube(
                "Thumb switch",
                (s * (161 + i * 13), 414 - i * 5, 898),
                (s * (163 + i * 13), 407 - i * 5, 921),
                6,
                c,
                3,
                n=10,
            )
        for k in range(2):
            path(
                "Control cable",
                [
                    (s * 177, 445, 908 + k * 8),
                    (s * 148, 415, 924 + k * 9),
                    (s * 86, 387, 897 + k * 8),
                    (s * 24, 423, 880 + k * 11),
                ],
                3,
                rubber,
                3,
            )
        path(
            "Adjustable lever",
            [
                (s * 126, 483, 897),
                (s * 183, 480, 892),
                (s * 206, 465, 890),
                (s * 316, 414, 875),
                (s * 347, 414, 876),
            ],
            6,
            iron,
            3,
        )
        oval("Lever tip", (s * 347, 414, 876), (9, 8, 9), silver, 3)
        x = s * 153
        tube("Fluid reservoir bracket", (s * 118, 462, 906), (x, 496, 951), 6, iron, 3)
        for z, r, c, h in [
            (942, 25, iron, 9),
            (949, 22, ("c4985f", 0, 0.12, 0.31), 36),
            (953, 23, black, 4),
            (977, 23, black, 4),
            (985, 26, carbon, 9),
            (994, 19, iron, 2),
        ]:
            tube(
                "Brake reservoir",
                (x, 478, z),
                (x, 478, z + h),
                r,
                c,
                3,
                n=18,
                bevel=1.2,
            )
        screw(x, 478, 996, 4, 3)
        path(
            "Screen stay",
            [
                (s * 253, 421, 806),
                (s * 235, 477, 897),
                (s * 209, 501, 984),
                (s * 179, 566, 1080),
                (s * 151, 603, 1127),
            ],
            13,
            carbon,
        )
        for k in range(3):
            tube(
                "Screen fastener",
                (s * (223 - 19 * k), 481 + 29 * k, 938 + 69 * k),
                (s * (223 - 19 * k), 469 + 29 * k, 938 + 69 * k),
                5,
                silver,
                n=8,
            )
        # Mirror in a tapered pod with a stepped inset bezel. Positive x is rider's right.
        path(
            "Mirror spar",
            [
                (s * 207, 535, 929),
                (s * 250, 534, 982),
                (s * 314, 535, 1027),
                (s * 367, 568, 1068),
            ],
            12,
            carbon,
            n=10,
        )
        path(
            "Mirror brace",
            [
                (s * 222, 536, 899),
                (s * 269, 540, 974),
                (s * 306, 540, 1006),
                (s * 358, 554, 1049),
            ],
            6,
            iron,
        )
        oval("Ball joint", (s * 361, 564, 1063), (20, 24, 17), black)

        def lens(scale, depth, s=s):
            rows = []
            for t in angles(36):
                u = power(cos(t), 0.68)
                v = power(sin(t), 0.68)
                rows.append(
                    (
                        s * (394 + scale * (98 * u + 12 * v)),
                        544 + depth + scale * 24 * u,
                        1085 + scale * (49 * v + 14 * u - 6 * u * v),
                    )
                )
            return rows

        surface(
            "Mirror shell",
            [
                lens(1.08, 0),
                lens(1.12, 9),
                lens(1.1, 27),
                lens(0.94, 48),
                lens(0.52, 68),
                lens(0.11, 73),
            ],
            paint,
        )
        surface("Mirror seal", [lens(1.035, -7), lens(1.08, -3), lens(1.09, 6)], black)
        surface("Mirror lip", [lens(0.985, -8), lens(1, -7), lens(1.005, -5)], iron)
        part("Convex mirror", lens(0.96, -9), [tuple(range(36))], chrome, 9)
        path(
            "Mirror indicator",
            [(s * 431, 618, 1082), (s * 477, 607, 1088), (s * 501, 590, 1091)],
            3,
            amber,
        )
    for r, z, c in [
        (34, 922, black),
        (28, 928, silver),
        (23, 931, iron),
        (16, 934, black),
    ]:
        tube("Stem nut", (0, 428, z - 14), (0, 428, z), r, c, 3, n=12, bevel=2)
    tube("Ignition slot", (-8, 428, 935), (8, 428, 935), 2, silver, 3)
    path(
        "Steering damper",
        [(-107, 362, 878), (-63, 374, 882), (67, 384, 889), (99, 383, 886)],
        9,
        gold,
        3,
    )
    tube("Damper rod", (-132, 358, 876), (-69, 371, 879), 5, chrome, 3)
    for x in [-113, 90]:
        screw(x, 375, 895, 8, 3)
    # Single piece, smoked polycarbonate windscreen, drawn last.
    rows = []
    for i in range(13):
        h = i / 12
        rows.append(
            [
                (
                    (221 - 63 * h) * sin(a),
                    489 + 119 * h + (291 - 137 * h) * cos(a),
                    888 + h * (232 + 79 * cos(a)) + 32 * cos(a),
                )
                for a in [(i / 32 - 0.5) * pi for i in range(33)]
            ]
        )
    path("Rolled edge", rows[-1], 2.4, iron, n=6, steps=1)
    return rows


def fit_graphics():
    # Drape the flexible panels and transfers over their actual garment.
    def projection(targets, origin, direction):
        points = []
        polys = []
        for mesh, _, _ in objects:
            if mesh.name.split(".")[0] not in targets:
                continue
            off = len(points)
            points.extend(v.co.copy() for v in mesh.vertices)
            polys.extend(
                tuple(off + k for k in t.vertices) for t in mesh.loop_triangles
            )
        tree = BVHTree.FromPolygons(points, polys, all_triangles=True)

        def apply(p, offset):
            q = tree.ray_cast(origin(p), direction(p))[0]
            if q is not None:
                p[:] = q - direction(p) * offset

        return apply

    # Raised printed transfers follow the lower cowling's actual camber.
    for side in [-1, 1]:

        def side_origin(p, s=side):
            return V((s * 0.65, p.y, p.z))

        def inward(p, s=side):
            return V((-s, 0, 0))

        onto = projection(["Lower cowling"], side_origin, inward)
        for mesh, _, _ in objects:
            if mesh.name.startswith("ALBA") and mesh.vertices[0].co.x * side > 0:
                for vertex in mesh.vertices:
                    onto(vertex.co, 0.002)
                mesh.update()
    rear = lambda p: V((p.x, -1, p.z))
    forward = lambda p: V((0, 1, 0))
    back = projection(["Aero hump"], rear, forward)
    for mesh, c, _ in objects:
        label = mesh.name.split(".")[0]
        if label in ("Race seven", "Signature"):
            for vertex in mesh.vertices:
                back(vertex.co, 0.003 if c == patch else 0.0016)
            mesh.update()


def rider():
    # Pelvis, curved thoracic spine and trapezius in a race tuck.
    loft(
        "Leathers",
        [
            (0, -365, 804, 106, 94),
            (0, -369, 843, 156, 146),
            (0, -374, 883, 177, 155),
            (0, -359, 925, 169, 148),
            (0, -317, 969, 146, 141),
            (0, -279, 1006, 143, 143),
            (0, -221, 1051, 155, 151),
            (0, -121, 1112, 178, 169),
            (0, -34, 1158, 197, 141),
            (0, 19, 1196, 176, 116),
            (0, 49, 1229, 135, 77),
            (0, 70, 1246, 83, 41),
        ],
        leather,
        7,
        True,
        0.86,
        32,
    )
    for i in range(6):
        z = 958 + i * 8
        y = -466 + i * 7.8
        path(
            "Lumbar expansion pleat",
            [
                (-116, y + 38, z - 6),
                (-68, y + 8, z),
                (0, y - 5, z + 1),
                (68, y + 8, z),
                (116, y + 38, z - 6),
            ],
            4.6,
            flex,
            7,
        )
    loft(
        "Waist panel",
        [(0, -341, 937, 162, 157), (0, -334, 949, 158, 159), (0, -324, 959, 154, 155)],
        suit,
        7,
        True,
        0.83,
        24,
        1,
    )
    loft(
        "Shoulder yoke",
        [
            (0, -103, 1092, 175, 139),
            (0, -74, 1130, 206, 153),
            (0, -19, 1180, 225, 154),
            (0, 5, 1217, 188, 128),
            (0, 41, 1241, 126, 79),
        ],
        suit,
        7,
        True,
        0.82,
        28,
    )
    loft(
        "Aero hump",
        [
            (0, -291, 1005, 68, 113),
            (0, -277, 1042, 105, 139),
            (0, -239, 1096, 118, 139),
            (0, -176, 1160, 120, 146),
            (0, -102, 1222, 103, 154),
            (0, -64, 1255, 85, 128),
            (0, -49, 1276, 51, 91),
            (0, -53, 1281, 26, 58),
        ],
        suit,
        7,
        True,
        0.84,
        26,
    )

    # Black bordered race number on the curved hump.
    def bib(x, z, offset=0):
        y = -395 + 0.92 * (z - 1096) + 0.0031 * x * x - offset
        return (x, y, z)

    for col, margin, d in [(leather, 6, 1), (patch, 0, 5)]:
        band(
            "Race seven",
            [
                (bib(x, 1186 + margin, d), bib(x - 6, 1166 - margin, d))
                for x in range(-59 - margin, 64 + margin, 4)
            ],
            col,
            7,
            1,
        )
        band(
            "Race seven",
            [
                (
                    bib(32 - 86 * i / 18 - margin, 1169 - i * 5, d + 1),
                    bib(62 - 86 * i / 18 + margin, 1169 - i * 5, d + 1),
                )
                for i in range(19)
            ],
            col,
            7,
            1,
        )
    # Small geometric insignia below the race number.
    for i in range(3):
        x = -34 + i * 22
        band(
            "Signature",
            [(bib(x + u, 1048), bib(x + u + 11, 1061)) for u in (0, 14)],
            patch,
            7,
            1,
        )
    for s in [-1, 1]:
        # Lateral leg profile follows the folded hip, knee, calf and ankle.
        loft(
            "Thigh",
            [
                (s * 129, -481, 876, 29, 30),
                (s * 131, -413, 873, 67, 65),
                (s * 139, -305, 844, 83, 85),
                (s * 162, -198, 804, 93, 91),
                (s * 188, -95, 754, 86, 86),
                (s * 216, 3, 694, 81, 84),
                (s * 221, 61, 655, 74, 71),
                (s * 216, 112, 642, 57, 58),
                (s * 211, 141, 633, 26, 24),
            ],
            leather,
            7,
            n=22,
        )
        loft(
            "Shin",
            [
                (s * 207, -249, 366, 41, 54),
                (s * 207, -204, 431, 58, 76),
                (s * 214, -153, 477, 69, 89),
                (s * 218, -89, 528, 72, 100),
                (s * 223, -9, 576, 69, 101),
                (s * 221, 48, 632, 72, 95),
                (s * 226, 58, 670, 57, 64),
            ],
            flex,
            7,
            True,
            n=18,
        )
        oval("Knee armour", (s * 265, 37, 623), (46, 83, 74), leather, 7)
        oval("Knee puck backing", (s * 292, 53, 608), (29, 72, 57), hide, 7)
        oval("Replaceable slider", (s * 306, 57, 604), (23, 59, 47), rubber, 7)
        loft(
            "Racing boot",
            [
                (s * 217, -161, 318, 56, 124),
                (s * 216, -152, 333, 64, 142),
                (s * 215, -148, 351, 66, 143),
                (s * 214, -157, 372, 61, 130),
                (s * 211, -215, 406, 54, 70),
                (s * 211, -183, 454, 62, 83),
                (s * 215, -125, 510, 73, 98),
                (s * 217, -115, 529, 72, 90),
            ],
            leather,
            7,
            True,
            0.72,
        )
        loft(
            "Sole",
            [
                (s * 217, -149, 313, 55, 130),
                (s * 217, -151, 319, 63, 141),
                (s * 217, -151, 330, 65, 142),
            ],
            rubber,
            7,
            True,
            0.66,
            16,
            1,
        )
        loft(
            "Heel cup",
            [
                (s * 215, -248, 334, 55, 45),
                (s * 214, -251, 362, 65, 52),
                (s * 213, -239, 392, 60, 54),
                (s * 214, -224, 409, 48, 46),
            ],
            suit,
            7,
            True,
            e=0.72,
            n=16,
        )
        path(
            "Heel insert",
            [(s * 164, -289, 359), (s * 213, -305, 352), (s * 269, -281, 361)],
            5,
            hide,
            7,
        )
        loft(
            "Shin plate",
            [
                (s * 226, -213, 418, 53, 53),
                (s * 225, -159, 466, 65, 73),
                (s * 227, -92, 513, 65, 79),
            ],
            hide,
            7,
            True,
            n=16,
        )
        tube(
            "Ankle pivot",
            (s * 258, -188, 412),
            (s * 282, -188, 412),
            33,
            iron,
            7,
            n=18,
            bevel=6,
        )
        tube(
            "Ankle pivot cap",
            (s * 282, -188, 412),
            (s * 285, -188, 412),
            16,
            silver,
            7,
            n=12,
        )
        for i in range(4):
            path(
                "Boot rib",
                [
                    (s * 175, -282 + i * 8, 398 + i * 10),
                    (s * 211, -292 + i * 8, 396 + i * 10),
                    (s * 253, -272 + i * 8, 400 + i * 10),
                ],
                3.3,
                flex,
                7,
            )
        # Sculpted arm, deltoid slider, and bent forearm.
        loft(
            "Upper arm",
            [
                (s * 285, 79, 858, 35, 40),
                (s * 293, 66, 894, 61, 64),
                (s * 286, 59, 954, 67, 72),
                (s * 268, 44, 1004, 76, 81),
                (s * 244, 21, 1061, 86, 91),
                (s * 209, 6, 1121, 90, 102),
                (s * 188, -1, 1171, 78, 90),
                (s * 178, 4, 1206, 46, 58),
            ],
            suit,
            7,
            True,
            0.88,
            n=20,
        )
        loft(
            "Shoulder armour",
            [
                (s * 227, 0, 1069, 79, 89),
                (s * 221, -4, 1112, 93, 101),
                (s * 202, -9, 1154, 97, 100),
                (s * 190, -6, 1190, 86, 96),
                (s * 181, 1, 1216, 64, 62),
                (s * 173, 6, 1226, 33, 32),
            ],
            hide,
            7,
            True,
            n=20,
        )
        loft(
            "Shoulder slider",
            [
                (s * 266, -26, 1119, 42, 64),
                (s * 254, -29, 1154, 55, 71),
                (s * 233, -28, 1191, 54, 65),
                (s * 221, -24, 1208, 37, 47),
            ],
            carbon,
            7,
            True,
            n=16,
        )
        loft(
            "Sleeve",
            [
                (s * 299, 1, 906, 21, 26),
                (s * 302, 44, 904, 59, 62),
                (s * 306, 116, 893, 68, 71),
                (s * 295, 201, 888, 64, 63),
                (s * 273, 292, 893, 53, 52),
                (s * 251, 356, 896, 42, 40),
            ],
            leather,
            7,
            n=18,
        )
        oval("Elbow slider base", (s * 335, 62, 904), (46, 73, 59), suit, 7)
        oval("Elbow slider", (s * 357, 54, 909), (31, 63, 43), black, 7)
        path(
            "Elbow trim",
            [(s * 361, 2, 929), (s * 381, 39, 939), (s * 378, 101, 934)],
            4,
            hide,
            7,
        )
        # Gauntlets remain visible from the rider camera.
        loft(
            "Glove cuff",
            [
                (s * 293, 192, 888, 61, 64),
                (s * 289, 218, 890, 68, 66),
                (s * 277, 278, 891, 62, 63),
                (s * 261, 327, 898, 46, 48),
            ],
            suit,
            3,
            e=0.82,
            n=18,
        )
        loft(
            "Wrist closure",
            [
                (s * 280, 258, 895, 69, 63),
                (s * 275, 276, 894, 67, 64),
                (s * 268, 304, 895, 59, 59),
            ],
            black,
            3,
            n=16,
            steps=1,
        )
        loft(
            "Palm",
            [
                (s * 258, 302, 891, 46, 48),
                (s * 254, 338, 899, 61, 46),
                (s * 253, 369, 906, 69, 41),
                (s * 251, 399, 910, 58, 27),
                (s * 249, 415, 908, 46, 21),
            ],
            leather,
            3,
            n=20,
        )
        oval("Thumb", (s * 201, 348, 888), (27, 48, 29), leather, 3)
        for k in range(4):
            x = s * (205 + 30 * k)
            y = 423 - 13 * k
            z = 889 - 5 * k
            path(
                "Gripping finger",
                [
                    (x, 357, z + 36),
                    (x, y - 12, z + 41),
                    (x, y + 15, z + 28),
                    (x, y + 25, z + 1),
                    (x, y + 12, z - 18),
                ],
                14,
                hide if k < 2 else leather,
                3,
                n=9,
            )
            oval("Finger joint", (x, y - 2, z + 43), (13, 18, 8), suit, 3, n=10)
            oval(
                "Knuckle armour",
                (x, 359 - k * 4, 945 - k * 3),
                (17, 23, 13),
                carbon,
                3,
                n=12,
            )
    tube("Neck gaiter", (0, 37, 1160), (0, 176, 1254), 105, flex, 7, end=83, n=24)
    helmet()
    fit_graphics()


def helmet():
    # Full-face shell. Sweep graphic panels directly over the meridians.
    sections = spline(
        [
            (1128, 64, 250, 95),
            (1153, 114, 239, 151),
            (1194, 137, 223, 170),
            (1245, 147, 199, 179),
            (1298, 149, 189, 178),
            (1344, 140, 182, 164),
            (1388, 115, 179, 134),
            (1419, 74, 178, 86),
            (1432, 28, 178, 33),
            (1434, 3, 178, 4),
        ],
        3,
    )

    def point(row, a, r=0):
        z, w, y, d = row
        return ((w + r) * sin(a), y - (d + r) * cos(a), z + r * 0.6)

    surface(
        "Helmet shell",
        [[point(row, a) for a in angles(48)] for row in sections],
        pearl,
        7,
    )

    def stripe(name, c, a, b, start, end, r, steps=10):
        surface(
            name,
            [
                [point(row, a + (b - a) * k / steps, r) for k in range(steps + 1)]
                for row in sections[start:end]
            ],
            c,
            7,
            False,
        )

    stripe("Crown", carbon, -0.46, 0.46, 7, 28, 2)
    stripe("Crown centre", paint, -0.25, 0.25, 8, 28, 4)
    stripe("Nape", black, -1.6, 1.6, 4, 8, 3, 32)
    stripe("Lower trim", black, -pi, pi, 1, 4, 3, 48)
    for s in [-1, 1]:
        stripe("Side pinstripe", carbon, s * 0.44, s * 0.55, 11, 25, 3)
        stripe("Swept red graphic", paint, s * 0.51, s * 1.13, 8, 25, 2)
        stripe("Striping", black, s * 1.14, s * 1.23, 8, 23, 2)
        stripe("Rear air extractor", carbon, s * 0.32, s * 1.52, 9, 12, 5)
        for k in range(3):
            row = sections[10]
            path(
                "Extractor vane",
                [
                    point(row, s * (0.42 + k * 0.25), 8),
                    point(sections[11], s * (0.56 + k * 0.25), 9),
                ],
                3,
                iron,
                7,
            )
        tube(
            "Visor hinge",
            (s * 143, 217, 1266),
            (s * 156, 217, 1266),
            26,
            black,
            7,
            n=20,
            bevel=3,
        )
        tube(
            "Hinge screw",
            (s * 156, 217, 1266),
            (s * 159, 217, 1266),
            11,
            titanium,
            7,
            n=8,
        )
        path(
            "Top intake",
            [(s * 58, 146, 1429), (s * 71, 197, 1421), (s * 86, 245, 1402)],
            7,
            black,
            7,
        )
    stripe("Visor seal", rubber, 1.59, 2 * pi - 1.59, 6, 17, 5, 32)
    stripe("Iridium visor", visor, 1.63, 2 * pi - 1.63, 7, 16, 8, 36)
    loft(
        "Chin vent",
        [(0, 368, 1180, 21, 7), (0, 388, 1188, 44, 9), (0, 404, 1195, 33, 5)],
        carbon,
        7,
        n=14,
    )
    loft(
        "Aero spoiler",
        [
            (0, -42, 1316, 74, 3),
            (0, -29, 1321, 114, 6),
            (0, 10, 1333, 136, 13),
            (0, 72, 1347, 126, 12),
            (0, 109, 1350, 109, 7),
        ],
        black,
        7,
        n=24,
    )
    path(
        "Spoiler lip",
        [
            (-114, -25, 1322),
            (-65, -43, 1319),
            (0, -46, 1319),
            (65, -43, 1319),
            (114, -25, 1322),
        ],
        3.5,
        scarlet,
        7,
    )


def export():
    # Bake a local visibility term on the assembled bike. The short range
    # keeps wheel motion independent of the bodywork above the arches.
    pts = []
    normals = []
    indices = []
    tags = []
    solid = 0
    for mesh, c, j in objects:
        off = len(pts)
        for v in mesh.vertices:
            pts.append(v.co.copy())
            normals.append(v.normal.copy())
            tags.append((c, j))
        indices.extend(
            tuple(off + i for i in tri.vertices) for tri in mesh.loop_triangles
        )
        if j != 8:
            solid = len(indices)
    tree = BVHTree.FromPolygons(pts, indices[:solid], all_triangles=True)
    rays = []
    for i in range(24):
        z = sqrt((i + 0.5) / 24)
        r = sqrt(1 - z * z)
        rays.append(V((r * cos(i * 2.39996), r * sin(i * 2.39996), z)))
    values = []
    for p, n, (c, j) in zip(pts, normals, tags, strict=True):
        ao = 0.0
        if j not in (4, 5, 6, 8, 9, 10) and n.length_squared > 0.1:
            orientation = V((0, 0, 1)).rotation_difference(n)
            origin = p + n * 0.0025
            for ray in rays:
                dist = tree.ray_cast(origin, orientation @ ray, 0.155)[3]
                if dist is not None:
                    ao += 1.0 - dist / 0.155
        for vec, scale in [(p, 1000), (n, 127)]:
            values.extend(round(t * scale) for t in (vec.x, vec.z, -vec.y))
        values.extend(bytes.fromhex(c[0]))
        values.append(j + 16 * c[1] + 256 * round(ao))
    print(len(pts), "vertices", len(indices), "triangles")
    (out / "motorbike.json").write_text(
        json.dumps(
            {"vertices": values, "indices": [i for tri in indices for i in tri]},
            separators=(",", ":"),
        )
        + "\n"
    )


def studio():
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 28
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 1000
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Studio")
    scene.world.color = (0.18, 0.21, 0.28)
    bpy.ops.mesh.primitive_plane_add(size=2000, location=(0, 0, -0.004))
    bpy.context.object.data.materials.append(materials[iron])
    for loc, width, height, power in [
        ((-2, -3, 3), 3, 0.75, 290),
        ((2, 1, 3), 4, 1.3, 390),
        ((-1, 3, 2), 2, 0.45, 235),
        ((3, -2, 1), 1.8, 0.22, 85),
    ]:
        bpy.ops.object.light_add(type="AREA", location=loc)
        light = bpy.context.object
        light.data.energy = power
        light.data.shape = "RECTANGLE"
        light.data.size = width
        light.data.size_y = height
        light.rotation_euler = (
            (V((0, 0, 0.8)) - light.location).to_track_quat("-Z", "Y").to_euler()
        )
    bpy.ops.object.camera_add()
    cam = scene.camera = bpy.context.object
    cam.data.lens = 61
    for name, loc in [
        ("side", (3.93, -2.1, 1.56)),
        ("rear", (0.48, -5.08, 1.74)),
        ("front", (-3.3, 3.18, 1.51)),
    ]:
        cam.location = loc
        cam.rotation_euler = (
            (V((0, 0, 0.73)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        )
        scene.render.filepath = str(out / (name + ".png"))
        bpy.ops.render.render(write_still=True)
    scene.render.filepath = "//renders/"
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "Motorbike.blend"), compress=True)


group = "Running gear"
wheels()
group = "Chassis"
chassis()
group = "Aero and bodywork"
bodywork()
group = "Cockpit"
screen = instruments()
group = "Rider"
rider()
group = "Cockpit"
surface("Polycarbonate screen", screen, glass, 8, False)
export()
studio()
