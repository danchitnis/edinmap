"""Blender background build. Run with --python tools/bake-landmarks.py -- OUTPUT.

Detail meshes sit over the corresponding mapped buildings in the Edinburgh
edition. Author in survey metres (east, height, south), store Blender objects
in Z-up local space, then export Blender's triangulated meshes for Metal.
"""

import json
import struct
import sys
from math import cos, pi, sin, tau
from pathlib import Path

import bpy
from mathutils import Vector

REVISION = "b411a9e21e45b0da7572de178371bb5bc63810fd48be386bc1ffe506c09d2763"
out = Path(sys.argv[sys.argv.index("--") + 1]).resolve()
out.mkdir(exist_ok=True, parents=True)
bpy.ops.wm.read_factory_settings(use_empty=True)

ash, sandstone, trim, shade = 0xB2A18A, 0xFB98866F, 0xCFBEA0, 0x796D60
glass, slate, iron, copper, gold, ivory = (
    0xF1395061,
    0x454B56,
    0xEF2C3538,
    0x597671,
    0xEEC59338,
    0xE6DCC0,
)
palette = {}
sites = []
sides = (-1, 1)


def material(color):
    if color not in palette:
        m = bpy.data.materials.new(name=f"{color:08x}")
        m.diffuse_color = (*[((color >> i & 255) / 255) ** 2.2 for i in (16, 8, 0)], 1)
        m.metallic = 0.75 if color in (iron, gold, copper) else 0
        m.roughness = 0.24 if color in (glass, gold) else 0.72
        palette[color] = m
    return palette[color]


class Site:
    def __init__(self, name, cell, x, y, z, angle=0):
        sites.append(self)
        self.name, self.cell, self.origin = name, cell, (x, y, z)
        self.vertices, self.faces, self.colors = [], [], []
        self.frame(0, 0, 0, angle)

    def frame(self, x, y, z, angle=0):
        self.offset = (x, y, z)
        self.c, self.s = cos(angle), sin(angle)

    def point(self, u, h, d):
        x, y, z = self.offset
        return (x + u * self.c - d * self.s, -z - u * self.s - d * self.c, y + h)

    def prism(self, a, b, color):
        n = len(a)
        i = len(self.vertices)
        self.vertices.extend(self.point(*p) for p in (*a, *b))
        self.faces.extend(
            [tuple(range(i + n - 1, i - 1, -1)), tuple(range(i + n, i + 2 * n))]
        )
        for j in range(n):
            k = i + (j + 1) % n
            self.faces.append((i + j, k, k + n, i + j + n))
        self.colors.extend([color] * (n + 2))

    def box(self, x, y, z, w, h, d, color):
        def corners(t):
            return [
                (x + i * w / 2, t, z + j * d / 2)
                for i, j in [(-1, 1), (1, 1), (1, -1), (-1, -1)]
            ]

        self.prism(corners(y), corners(y + h), color)

    def shaft(self, x, y, z, r, t, h, color, n=12):
        def ring(a, b):
            return [
                (x + a * cos(i * tau / n), b, z - a * sin(i * tau / n))
                for i in range(n)
            ]

        self.prism(ring(r, y), ring(t, y + h), color)

    def bar(self, a, b, r, color):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized() * r
        v = axis.cross(u)

        def end(p):
            return [p - u - v, p + u - v, p + u + v, p - u + v]

        self.prism(end(a), end(b), color)

    def arch(self, x, h, z, r, w, fill=None, n=12):
        def arc(t, d, i):
            angle = i * pi / n
            return (x + t * cos(angle), h + t * sin(angle), z + d)

        if fill:
            self.prism(*[[arc(r, d, i) for i in range(n + 1)] for d in (0, 0.07)], fill)
        for i in range(n):
            t = r + w * (1.35 if abs(i + 0.5 - n / 2) < 1 else 1)
            self.prism(
                *[
                    [arc(r, d, i), arc(t, d, i), arc(t, d, i + 1), arc(r, d, i + 1)]
                    for d in (-0.1, 0.19)
                ],
                trim if i % 3 else ash,
            )

    def window(self, x, y, z, w, h):
        r = w / 2
        self.box(x, y, z, w, h, 0.16, glass)
        self.arch(x, y + h, z, r, 0.21, glass, 8)
        for s in sides:
            self.box(x + s * (r + 0.1), y, z, 0.21, h, 0.4, ash)
        self.box(x, y - 0.18, z, w + 0.75, 0.22, 0.55, trim)
        self.box(x, y, z + 0.12, 0.105, h + r, 0.1, trim)
        for t in [0.45, 1]:
            self.box(x, y + t * h, z + 0.12, w, 0.1, 0.11, trim)

    def entry(self, y, z, r, h):
        # Panelled double doors, fanlight, radial bars and paired brass pulls.
        self.box(0, y, z, r * 2, h, 0.23, 0x46362D)
        for sign in sides:
            for j in range(3):
                self.box(
                    sign * r * 0.5,
                    y + h * (j + 0.09) / 3,
                    z + 0.128,
                    0.78 * r,
                    h * 0.27,
                    0.05,
                    0x654735,
                )
                self.box(
                    sign * r * 0.5,
                    y + h * (j + 0.14) / 3,
                    z + 0.164,
                    0.65 * r,
                    h * 0.23,
                    0.04,
                    0x533C2E,
                )
            self.box(sign * 0.16, y + h * 0.41, z + 0.24, 0.057, 0.58, 0.09, gold)
            self.box(sign * (r + 0.13), y, z, 0.31, h, 0.48, ash)
        self.box(0, y + h - 0.08, z, r * 2 + 0.54, 0.16, 0.45, trim)
        self.arch(0, y + h, z, r, 0.39, glass, 17)
        for i in range(1, 8):
            a = i * pi / 8
            self.bar(
                (0, y + h, z + 0.12),
                (r * cos(a), y + h + r * sin(a), z + 0.12),
                0.037,
                shade,
            )

    def cornice(self, x, h, z, w):
        for a, b, d, c in [
            (0, 0.2, 0.4, trim),
            (0.2, 0.52, 0.25, ash),
            (0.72, 0.13, 0.52, shade),
            (0.85, 0.22, 0.75, trim),
        ]:
            self.box(x, h + a, z, w + d, b, d, c)
        count = int(w / 0.55)
        for i in range(count):
            self.box(
                x + (i + 0.5 - count / 2) * w / count,
                h + 0.54,
                z + 0.22,
                0.21,
                0.25,
                0.28,
                trim,
            )

    def column(self, x, y, z, h, r, ionic=False):
        self.shaft(x, y, z, r * 1.28, r * 1.28, 0.32, ash)
        self.shaft(x, y + 0.32, z, r * 1.16, r, 0.24, trim)

        # Fluted shaft with alternating recessed arrises.
        def profile(a, b):
            return [
                (
                    x + a * cos(i * pi / 16) * (1 if i % 2 else 1.105),
                    b,
                    z - a * sin(i * pi / 16) * (1 if i % 2 else 1.105),
                )
                for i in range(32)
            ]

        self.prism(profile(r, y + 0.55), profile(0.82 * r, y + h - 0.68), ash)
        self.shaft(x, y + h - 0.71, z, r * 0.87, r * 1.25, 0.47, trim)
        self.box(x, y + h - 0.24, z, r * 2.6, 0.25, r * 2.6, ash)
        if ionic:
            for s in sides:
                for radius, depth, color in [
                    (0.39, 0.89, shade),
                    (0.3, 0.96, trim),
                    (0.13, 1.02, shade),
                ]:

                    def scroll(d, s=s, radius=radius):
                        return [
                            (
                                x + r * (s + radius * cos(i * pi / 5)),
                                y + h - 0.47 + r * radius * sin(i * pi / 5),
                                z + r * d,
                            )
                            for i in range(10)
                        ]

                    self.prism(scroll(0), scroll(depth), color)

    def dial(self, y, z, r):
        for scale, depth, color in [
            (1.13, 0.06, trim),
            (1.05, 0.1, iron),
            (0.97, 0.14, ivory),
        ]:

            def face(d, scale=scale):
                return [
                    (
                        r * scale * cos(i * pi / 20),
                        y + r * scale * sin(i * pi / 20),
                        z + d,
                    )
                    for i in range(40)
                ]

            self.prism(face(-0.17), face(depth), color)
        for i in range(12):

            def tip(t, i=i):
                return (r * t * sin(i * pi / 6), y + r * t * cos(i * pi / 6), z + 0.18)

            self.bar(tip(0.71), tip(0.92), r * (0.038 if i % 3 else 0.057), iron)
            if i in (2, 10):
                self.bar(tip(-0.12), tip(0.8 if i == 2 else 0.58), r * 0.045, iron)

    def dome(self, r, color, count=16):
        for y, scale, h in [(-0.6, 1.04, 0.29), (-0.31, 1.02, 0.36)]:
            self.shaft(0, y, 0, r * scale, r * scale, h, ash if y < -0.4 else color, 32)
        for i in range(count):
            a = i * tau / count

            def p(j, a=a):
                t = j * pi / 20
                d = (r + 0.06) * cos(t)
                return (d * cos(a), r * sin(t), d * sin(a))

            for j in range(10):
                self.bar(p(j), p(j + 1), 0.047 + r * 0.006, color)
        self.shaft(0, r - 0.19, 0, r * 0.16, r * 0.145, 0.4, color, 16)

    def export(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.faces)
        if mesh.validate():
            raise ValueError(f"Invalid geometry in {self.name}")
        colors = list(dict.fromkeys(self.colors))
        for c in colors:
            mesh.materials.append(material(c))
        for poly, color in zip(mesh.polygons, self.colors, strict=True):
            poly.material_index = colors.index(color)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        x, y, z = self.origin
        obj.location = (x, -z, y)
        obj["cell"] = self.cell
        mesh.update()
        mesh.calc_loop_triangles()
        result = bytearray()
        for tri in mesh.loop_triangles:
            for idx in tri.vertices:
                u, v, h = mesh.vertices[idx].co
                result.extend(
                    struct.pack(
                        "<3fI2f", x + u, y + h, z - v, colors[tri.material_index], 0, 0
                    )
                )
        return result


def infirmary():
    m = Site("Edinburgh Futures Institute", 464, 3097, 79.8, -545, 2.956)
    # Lauriston Place, behind the projecting ward wings.
    m.box(0, -2, -4, 41, 25, 9, sandstone)
    for y in (1, 6, 11, 16, 22):
        m.box(0, y, 0.6, 41, 0.32, 0.7, ash)
    for s in sides:
        for j in range(4):
            x = s * (8 + j * 3.45)
            for y in (1.8, 6.6, 11.6, 16.5):
                m.window(x, y, 0.66, 1.84, 3)
            m.box(x + s * 1.59, 0, 0.71, 0.45, 22.9, 0.8, ash)
        m.cornice(s * 13, 22, 0.75, 14)
    m.box(0, -1, 1, 11, 34, 11, sandstone)
    # The courtyard drops away behind the wall on Lauriston Place. Carry
    # both flights down to the survey datum, with a landing at mid-height.
    for i in range(44):
        d = 6.49 + i * 0.36 + (2.1 if i else 0) + (1.8 if i >= 22 else 0)
        depth = 2.46 if i == 0 else 2.16 if i == 21 else 0.36
        top = 6.97 - i * 0.17
        m.box(0, -1, d + depth / 2, 8.7, top + 1, depth, ash if i % 3 else 0xAC9981)
        for s in sides:
            m.box(s * 4.6, -1, d + depth / 2, 0.54, top + 1.44, depth, sandstone)
            m.box(s * 4.6, top + 0.44, d + depth / 2, 0.64, 0.14, depth, trim)
    for d, top in [(6.54, 6.97), (16.22, 3.4), (17.97, 3.23), (25.31, -0.17)]:
        for s in sides:
            m.box(s * 4.6, top - 0.3, d, 0.81, 1.59, 0.81, ash)
            m.box(s * 4.6, top + 1.26, d, 0.94, 0.16, 0.94, trim)
    m.entry(6.95, 6.62, 2.19, 3.71)
    for s in sides:
        m.column(s * 2.93, 6.96, 6.8, 5.99, 0.33)
        m.box(s * 3.52, 7, 6.74, 0.29, 6.14, 0.48, ash)
    for y in (13, 19.5, 24, 32):
        m.cornice(0, y, 6.6, 10.9)
    for y in (14.6, 20.9):
        for x in (-2.4, 0, 2.4):
            m.window(x, y, 6.6, 1.73, 3.2 if y < 20 else 1.85)
    for i in range(4):
        m.frame(-sin(2.956), 0, cos(2.956), 2.956 + i * pi / 2)
        m.dial(28.65, 5.6, 2.85)
    m.frame(0, 0, 0, 2.956)
    for s in sides:
        x = s * 5.2
        m.shaft(x, -1, 6, 1.58, 1.58, 30, sandstone, 16)
        for h in (1, 7, 14, 20, 26, 28.8):
            m.shaft(x, h, 6, 1.72, 1.81, 0.37, trim, 16)
        for h in (3, 10, 16, 22):
            m.window(x, h, 7.56, 0.74, 2.24)
        m.shaft(x, 29, 6, 2, 0.09, 7, slate, 16)
        m.shaft(x, 35.8, 6, 0.14, 0.04, 1.5, gold)
    m.shaft(0, 33, 1, 7.7, 3, 7, slate, 8)
    m.shaft(0, 40, 1, 3, 2.6, 2.2, ash, 8)
    m.shaft(0, 42.2, 1, 3.25, 0.14, 8, slate, 8)
    m.shaft(0, 50, 1, 0.17, 0.05, 2, gold)
    for x, z in [
        (3023, -562),
        (3033, -564),
        (3059.5, -568),
        (3069.4, -570),
        (3117, -579),
        (3126, -581),
        (3152.5, -585.5),
        (3162.3, -587.5),
    ]:
        m.frame(x - 3097, 0, z + 545, 2.956)
        m.shaft(0, -1, 0, 2.56, 2.56, 24.3, sandstone, 16)
        for h in (2, 7, 12, 17):
            m.window(0, h, 2.56, 1.29, 3)
        m.shaft(0, 22.9, 0, 2.58, 2.82, 0.55, trim, 16)
        m.shaft(0, 23.45, 0, 2.9, 0.07, 7.1, slate, 16)
        m.shaft(0, 30.5, 0, 0.13, 0.045, 1.42, gold, 8)


def surgeons():
    m = Site("Surgeons' Hall", 425, 3564.75, 81.7, -752.6, 1.081)
    m.box(0, -1, 0.12, 14, 15.87, 0.49, sandstone)
    for x in (-4.98, -2.49, 0, 2.49, 4.98):
        m.box(x, 1.18, 0.4, 1.68, 5.45, 0.15, iron if not x else glass)
        m.window(x, 7.6, 0.43, 1.5, 3.64)
    m.entry(1.49, 0.58, 1.24, 4.39)
    for i in range(9):
        m.box(
            0, 1.32 - i * 0.18, 1.8 + i * 0.18, 15.9 + 0.22 * i, 0.2, 4 + 0.36 * i, ash
        )
    for i in range(6):
        m.column((i - 2.5) * 2.49, 1.51, 2.69, 10.95, 0.61, True)
    m.box(0, 12.46, 1.66, 14.64, 1.64, 3.5, sandstone)
    m.cornice(0, 13.06, 3.49, 14.8)
    m.prism(*[[(-7.7, 14.1, d), (7.7, 14.1, d), (0, 16.9, d)] for d in (-3, 3.62)], ash)
    for s in sides:
        for y, r, c in [(14.17, 0.22, trim), (13.81, 0.09, shade)]:
            m.bar((s * 7.8, y, 3.72), (0, y + 2.82, 3.72), r, c)
        for i in range(15):
            m.box(s * 8.97, -1.2, 1 + i * 0.48, 0.08, 2.49, 0.08, iron)
        m.box(s * 8.97, 1.24, 4.36, 0.11, 0.09, 6.86, iron)


def college():
    m = Site("Old College", 425, 3497, 80, -856)
    m.frame(0, 23.2, 0)
    m.dome(9, 0x47706A, 24)
    # Gilded torchbearer above the dome.
    m.shaft(0, 10.7, 0, 0.62, 0.54, 0.36, shade)
    for s in sides:
        m.bar((0.32 * s, 11, 0.12 * s), (0, 12.24, 0), 0.11, gold)
    m.shaft(0, 12.1, 0, 0.27, 0.4, 1, gold)
    m.shaft(0, 13.08, 0, 0.24, 0.16, 0.45, gold)
    m.bar((0, 13, 0), (0.4, 14, 0.37), 0.1, gold)
    m.bar((0, 13, 0), (0.14, 12.4, -0.72), 0.1, gold)
    m.shaft(0.4, 13.95, 0.37, 0.12, 0.29, 0.55, gold)
    m.frame(12, 0, -3, 1.32 - pi)
    m.box(0, -2, -3, 23, 24.35, 1.4, sandstone)
    m.box(0, -1, -2.23, 4.8, 8, 0.21, iron)
    m.arch(0, 7, -2.18, 2.4, 0.43, iron, 16)
    for i in range(-10, 11):
        x = i * 0.22
        m.box(x, -1, -2.05, 0.06, 7.4, 0.06, shade)
        m.shaft(x, 6.4, -2.05, 0.096, 0.005, 0.4, gold, 6)
    for y in (0.4, 2.8, 6.1):
        m.box(0, y, -2.06, 4.8, 0.12, 0.1, shade)
    for x in [-7.4, -3.7, 3.7, 7.4]:
        for y in (1.1, 6.2, 11.5):
            m.window(x, y, -2.2, 1.85, 3.14)
    for i in range(6):
        m.column((i - 2.5) * 3.7, -0.2, 0, 16.19, 0.95, True)
    m.cornice(0, 16.37, 1.72, 22.5)
    m.box(0, 17.29, -0.8, 22.9, 0.41, 5.6, trim)
    for i in range(33):
        m.shaft((i - 16) * 0.68, 17.68, 1.52, 0.2, 0.14, 1.24, ash, 6)
    m.box(0, 18.88, 1.52, 22.82, 0.28, 0.65, trim)
    m.cornice(0, 21.52, -2.25, 23)


def mcewan():
    m = Site("McEwan Hall", 465, 3305, 85, -614)
    m.frame(0, 25.4, 0)
    m.dome(16, 0x475960, 24)
    m.shaft(0, 16.1, 0, 2.2, 2.2, 3.3, copper, 16)
    m.shaft(0, 19.4, 0, 2.68, 0.18, 2.29, slate, 16)
    m.shaft(0, 21.6, 0, 0.15, 0.03, 1.48, gold)
    for i in range(-5, 6):
        m.frame(0, 0, 0, -pi / 2 + i * pi / 12)
        m.box(0, -1.7, 21, 6, 30.33, 3.26, sandstone)
        for h in (1, 6.8, 12, 23.05, 27.45):
            if h != 1 or abs(i) > 1:
                m.box(0, h, 22.74, 6.15, 0.36, 0.57, ash)
        m.box(2.91, 0.33, 22.78, 0.73, 27.69, 0.83, ash)
        m.cornice(0, 27.66, 22.89, 6)
        for x in (-1.05, 1.05):
            m.window(x, 8.02, 22.71, 1.5, 2.65)
            m.window(x, 24.25, 22.71, 1.33, 1.51)
        m.window(0, 13.65, 22.71, 3.49, 6.49)
        for s in sides:
            m.box(s * 0.88, 13.66, 22.86, 0.13, 7.91, 0.16, trim)
            m.column(s * 2.25, 12.28, 22.76, 10.8, 0.25)
        if abs(i) <= 1:
            m.entry(-0.33, 22.78, 1.66, 4.12)
        else:
            m.window(0, 1.45, 22.74, 2.09, 3.36)
    for x, z in [(18.2, 12.38), (17.6, -13.39)]:
        m.frame(x, 0, z, -pi / 2)
        m.shaft(0, -2, 0, 3.89, 3.89, 31.23, sandstone, 16)
        for h in (1, 6.8, 12, 23, 27.5, 29):
            m.shaft(0, h, 0, 4.08, 4.16, 0.36, ash, 16)
        for i in range(-2, 3):
            m.frame(x, 0, z, -pi / 2 + i * pi / 4)
            for h in (2, 8, 14, 19, 24):
                m.window(0, h, 3.86, 1.44, 2.7)
        m.shaft(0, 29.35, 0, 4.35, 2.66, 3.01, slate, 16)
        m.shaft(0, 32.36, 0, 2.66, 0.17, 2.6, copper, 16)
        m.shaft(0, 34.85, 0, 0.18, 0.04, 1.6, gold, 8)


def classical():
    for gallery in (True, False):
        m = (
            Site("Scottish National Gallery", 424, 2935.75, 66.5, -1239.9)
            if gallery
            else Site("Royal Scottish Academy", 384, 2895.35, 65, -1329.35)
        )
        for end in (0, 1):
            m.frame(0, 0, 0, -0.283 + end * pi)
            d = 39.5 if gallery else (33 if end else 30.15)
            w, h = (7.87, 8.51) if gallery else (19.56, 8.65)
            for x in [-9.13, 9.13] if gallery else [0]:
                m.cornice(x, h + 0.15, d + 1.05, w)
                for s in sides:
                    # Stepped acroteria at each corner and raking mouldings.
                    u = x + s * w / 2
                    m.bar(
                        (u, h + 1.48, d + 1.26),
                        (x, h + 1.48 + w * 0.134, d + 1.26),
                        0.074,
                        trim,
                    )
                    m.box(u, h + 1.35, d + 0.81, 0.63, 0.32, 0.91, ash)
                    m.shaft(u, h + 1.67, d + 0.81, 0.24, 0.05, 0.66, trim, 8)
                for i in range(4 if gallery else 8):
                    u = x + (w - 1.72) * (i / (3 if gallery else 7) - 0.5)
                    for y in (0.56, h - 0.8):
                        m.shaft(u, y, d, 0.57, 0.56, 0.15, trim, 12)
            if not end:
                continue
            for i in range(-2, 3):
                m.box(i * 4, 10.7 if gallery else 11.5, 0, 3.62, 1.52, 32, slate)
                for j in range(-6, 7):
                    m.box(
                        i * 4,
                        12.21 if gallery else 13.01,
                        2.41 * j,
                        3.48,
                        0.12,
                        2.22,
                        glass,
                    )

    m = Site("National Monument", 386, 3804, 104.4, -1655, 1.31)
    for i in range(8):
        m.column((i - 3.5) * 4.15, -1.94, 0, 14.93, 1.01)
    for s in sides:
        m.cornice(0, 13.53, 1.83 * s, 33.47)
    m.box(0, 14.18, 0, 34, 0.46, 4.3, trim)
    m = Site("Dugald Stewart Monument", 385, 3641, 95.9, -1632.5)
    for i in range(9):
        m.column(2.5 * sin(i * 0.698), 1.99, 2.5 * cos(i * 0.698), 7.6, 0.366)
    for h, r in [(1.75, 3.78), (9.54, 3.92), (10.68, 3.12)]:
        m.shaft(0, h, 0, r, r, 0.29, ash, 24)
    m.frame(0, 11, 0)
    m.dome(2.5, trim, 12)
    m.shaft(0, 2.79, 0, 0.37, 0.12, 0.89, ash)
    m = Site("City Observatory", 385, 3701, 112.2, -1683)
    m.dome(4.6, iron)
    for s in sides:
        for i in range(16):

            def p(k, s=s):
                return (0.58 * s, 4.63 * sin(k * pi / 16), 4.63 * cos(k * pi / 16))

            m.bar(p(i), p(i + 1), 0.16, 0x81858A)
    m = Site("Usher Hall", 423, 2346, 88.7, -846)
    m.dome(16, 0x444852, 24)
    m.shaft(0, 16, 0, 2.4, 1.8, 3.28, slate, 16)
    m.shaft(0, 19.27, 0, 2.45, 0.22, 1.47, copper, 16)
    m.shaft(0, 20.67, 0, 0.19, 0.06, 1.96, gold, 8)


def gothic():
    m = Site("St Giles", 425, 3230, 87.2, -1079)
    for i in range(8):
        m.frame(0, 0, 0, i * pi / 4)
        for j in range(1, 14, 2):
            r = 8 * cos(j * pi / 30)
            m.shaft(0, 30.6 + j, r, 0.34, 0.025, 2, ash, 6)
        m.shaft(0, 30, 8, 0.62, 0.1, 4, shade, 8)
    for i in range(4):
        m.frame(0, 0, 0, -0.15 + i * pi / 2)
        m.cornice(0, 30, 6.55, 13.3)
        for x in (-3, 0, 3):
            m.window(x, 22, 6.61, 1.91, 5.58)
            for j in range(12):
                m.box(x, 22 + j * 0.43, 6.84, 1.84, 0.17, 0.27, shade)
    m.shaft(0, 48.55, 0, 0.105, 0.07, 1.94, gold)
    m.box(0, 49.8, 0, 1.51, 0.15, 0.15, gold)
    m = Site("Scott Monument", 384, 3085.85, 67.1, -1402.2)
    for i in range(8):
        m.frame(0, 0, 0, -0.251 + i * pi / 4)
        for y, r in [(27.35, 3.58), (38.34, 2.89), (44.26, 2.19), (50.68, 1.53)]:
            m.shaft(r + 0.36, y, 0, 0.38, 0.32, 1.44, 0x5C514A, 8)
            m.shaft(r + 0.36, y + 1.43, 0, 0.48, 0.024, 2.42, shade, 8)
            for j in range(3):
                t = 0.55 - 0.09 * j
                m.shaft(
                    r + 0.36, y + 1.42 + j * 0.48, 0, t, t - 0.11, 0.19, 0x655948, 8
                )
    for name, cell, x, y, z, h, r in [
        ("St Mary's Cathedral", 422, 1643, 78.3, -1007, 73, 6),
        ("The Hub", 424, 2982, 105.8, -1010, 62, 5),
    ]:
        m = Site(name, cell, x, y, z)
        for u, b, v, height, radius in [(0, 0, 0, h, r)] + (
            [(-25 + 5 * s, -3, 10 + 10 * s, 48, 4.4) for s in sides]
            if cell == 422
            else []
        ):
            for i in range(4):
                m.frame(u, b, v, i * pi / 2)
                for j in (0.23, 0.38):
                    m.box(0, height * j, radius * 0.83, radius * 1.8, 0.47, 0.55, shade)
                for s in sides:
                    a = s * 0.31 * radius
                    t = height * 0.25
                    m.box(a, t, radius * 0.85, 1.69, height * 0.085, 0.29, iron)
                    for q in sides:
                        m.bar(
                            (a + q * 0.91, t, radius * 0.88),
                            (a + q * 0.91, height * 0.335, radius * 0.88),
                            0.12,
                            ash,
                        )
                        m.bar(
                            (a + q * 0.91, height * 0.335, radius * 0.88),
                            (a, height * 0.37, radius * 0.88),
                            0.12,
                            ash,
                        )
                m.shaft(
                    radius * 0.72,
                    height * 0.39,
                    radius * 0.72,
                    0.22 * radius,
                    0.17 * radius,
                    2.25,
                    shade,
                    8,
                )
            for i in range(8):
                m.frame(u, b, v, i * pi / 4)
                m.bar((radius, height * 0.45, 0), (0.05, height, 0), 0.126, shade)
            m.shaft(0, height - 0.35, 0, 0.13, 0.06, 2.42, gold, 8)
            m.box(0, height + 1.28, 0, 1.52, 0.15, 0.15, gold)


def royal():
    m = Site("Edinburgh Castle", 424, 2710, 130.6, -937, -pi / 2 - 0.105)
    for u in (-16.8, 17.9):
        m.shaft(u, 19.25, 0.25, 0.11, 0.08, 1.75, gold, 8)
        m.box(u, 20.61, 0.25, 0.89, 0.14, 0.11, gold)
        m.window(u, 12, 2.11, 0.89, 1.64)
    for d in (-16, -5.3):
        for u in (14, 2, -12):
            for s in sides:
                m.shaft(u + s * 0.42, 17.66, d, 0.32, 0.27, 1.19, shade, 8)
                m.shaft(u + s * 0.42, 18.72, d, 0.37, 0.35, 0.18, ash, 8)
    for u in (-11, 0, 11):
        for s in (-0.48, 0, 0.48):
            m.box(u + s, 3.37, 1.49 - abs(s) * 0.31, 0.062, 2, 0.12, trim)
        m.box(u, 4.69, 1.46, 1.49, 0.087, 0.16, trim)
    m = Site("Castle Gatehouse", 424, 2744.93, 111.2, -984.51, -1.64)
    m.arch(0, 3, 0.26, 1.98, 0.48, n=19)
    for s in sides:
        m.box(s * 2.21, 0, 0.21, 0.46, 3, 0.33, ash)
        m.box(s * 3.07, 2.83, 0.32, 0.25, 0.25, 0.93, iron)
        m.shaft(s * 3.07, 3.06, 0.69, 0.21, 0.37, 0.83, ivory, 6)
        m.shaft(s * 3.07, 3.89, 0.69, 0.49, 0.05, 0.39, iron, 6)
        m.bar((s * 0.92, 11.46, 0.52), (0, 10.14, 0.52), 0.23, 0xA1814C)
    m.box(0, 11.47, 0.52, 2.08, 0.36, 0.28, 0xA1814C)
    m = Site("Palace of Holyroodhouse", 387, 4388.9, 36, -1415, pi / 2 - 0.274)
    m.entry(0.02, 3.98, 2.17, 4.6)
    m.cornice(0, 7.05, 4.16, 8.91)
    m.window(0, 8.52, 3.91, 2.1, 2.49)
    for x in (-4.2, 4.2):
        m.shaft(x, 4.3, 3.52, 0.53, 0.53, 9.1, sandstone)
        m.shaft(x, 13.4, 3.52, 0.75, 0.08, 1.95, slate)
        m.shaft(x, 15.32, 3.52, 0.11, 0.02, 0.67, gold)
    for s in sides:
        m.column(s * 2.95, 0.06, 3.81, 7.29, 0.45)
        for q in sides:
            u = 24 * s + q * 5.45
            for y in (2, 7, 12.6, 18):
                m.window(u, y, 13.68, 0.81, 1.67)
            m.shaft(u, 28.35, 11, 0.26, 0.23, 0.36, gold, 8)
    m = Site("Scottish Parliament", 386, 4273.6, 36.8, -1362, -pi / 2 - 0.263)
    for i in range(-21, 22):
        m.box(i * 1.2, 0, 0.54, 0.09, 6, 0.13, iron)
        if i % 4:
            m.bar((i * 1.2, 6.02, 0.62), (i * 1.2 + 0.43, 7.36, 9.82), 0.091, 0xB48756)
    for i in range(1, 6):
        m.box(0, i, 0.55, 51, 0.073, 0.14, iron)


def skyline():
    m = Site("Balmoral", 385, 3294, 60.3, -1465)
    for i in range(4):
        m.frame(0, 0, 0, -0.24 + i * pi / 2)
        m.dial(38, 5.22, 3.3)
        m.cornice(0, 42.33, 5.13, 10.2)
        m.box(4.63, 31, 5.11, 0.88, 11.4, 0.58, ash)
        m.shaft(4.63, 43.3, 4.8, 0.61, 0.06, 3.2, copper, 8)
    for x, y, z, r in [
        (0, 51, 0, 3.2),
        (46, 30, -13, 4.8),
        (11, 30, 41, 4.8),
        (55, 30, 31, 4.8),
    ]:
        m.frame(x, y, z)
        m.dome(r, 0x3C5552, 12)
    m = Site("Nelson Monument", 386, 3756, 108.1, -1613)
    for y in (6, 14, 23, 26.7):
        r = 4.63 - 0.04 * y
        m.shaft(0, y, 0, r, r + 0.11, 0.46, ash, 16)
    for i in range(16):
        m.frame(0, 0, 0, i * pi / 8)
        m.box(0, 28.72, 4.02, 0.96, 0.92, 0.61, ash)
        if i % 4 == 0:
            for h in (9, 16, 24):
                m.window(0, h, 4.52 - 0.04 * h, 0.62, 1.54)
    m.shaft(0, 33.56, 0, 0.55, 1, 0.73, iron, 16)
    m.shaft(0, 34.29, 0, 1, 0.45, 0.84, iron, 16)
    m = Site("Waverley Station", 385, 3370, 62.3, -1374)
    for i in range(-4, 5):
        m.frame(3.3 * i, 0, 13 * i, -0.245)
        m.box(0, 1.8, 0, 220, 0.39, 1.11, iron)
        for s in sides:
            m.box(0, 0.64, 5.81 * s, 220, 0.27, 0.25, iron)
            for j in range(-16, 17):
                m.bar((j * 6.5, 0.69, s * 5.9), (j * 6.5, 1.91, 0), 0.126, 0x526164)
            m.prism(
                *[
                    [
                        (-110, 0.71, s * 5.85),
                        (110, 0.71, s * 5.85),
                        (110, 1.86, 0),
                        (-110, 1.86, 0),
                    ]
                    if not d
                    else [
                        (-110, 0.75, s * 5.85),
                        (110, 0.75, s * 5.85),
                        (110, 1.9, 0),
                        (-110, 1.9, 0),
                    ]
                    for d in range(2)
                ],
                0xF1768993,
            )
    m = Site("Murrayfield Stadium", 460, 61, 70.3, -321)
    for i in range(48):
        a = i * pi / 24
        m.frame(102 * cos(a), 0, 85 * sin(a), a)
        m.bar((-10, 2, 0), (7, 5, 0), 0.23, ivory)
        m.bar((7, 5, 0), (10, 1.9, 0), 0.26, ivory)
        for j in range(4):
            m.bar((j * 4 - 8, 2, 0), (j * 4 - 6, 2.68 + j * 0.71, 0), 0.105, slate)
        if i % 6 == 0:
            m.shaft(7, 4.79, 0, 0.39, 0.24, 7, iron, 8)
            m.box(7, 11.39, 0, 1.3, 2.4, 9, slate)
            for j in range(8):
                m.box(6.29, 11.6, j - 3.5, 0.21, 1.97, 0.8, ivory)


infirmary()
surgeons()
college()
mcewan()
classical()
gothic()
royal()
skyline()
assert len({site.name for site in sites}) == len(sites) == 22
manifest = []
with (out / "landmarks.bin").open("wb") as f:
    f.write(b"ELM1" + REVISION.encode() + struct.pack("<I", len(sites)))
    for site in sites:
        data = site.export()
        f.write(struct.pack("<II", site.cell, len(data) // 24))
        f.write(data)
        manifest.append(
            {
                "name": site.name,
                "cell": site.cell,
                "origin": site.origin,
                "triangles": len(data) // 72,
            }
        )
(out / "landmarks.json").write_text(json.dumps(manifest, indent=2) + "\n")
bpy.ops.wm.save_as_mainfile(filepath=str(out / "landmarks.blend"), compress=True)
print(
    "Edinburgh landmarks",
    len(sites),
    sum(row["triangles"] for row in manifest),
    "triangles",
)
