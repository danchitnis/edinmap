"""King's Buildings. Grid metres, absolute elevations. Local u runs to the
viewer's right, v out of the facade. Sources and assumptions in docs/sites.md.
"""

import itertools
from functools import lru_cache
from math import ceil, cos, hypot, pi, sin, tau

import bpy
from quarter import GLASS, SILVER, Piece

ASH, TRIM, SHADE, CAP = 0xA08F7B, 0xC3AF93, 0x736655, 0x605B52
DARK, FRAME, SLATE, OAK = 0x25313A, 0xE1E5DC, 0x4E5862, 0x714732
PAVER, JOINT = 0xB6B4AB, 0x817D75
SIDES = (-1, 1)


class Elevation:
    def __init__(self, piece, a, b):
        self.mesh = piece
        self.x, self.z = a
        self.w = hypot(b[0] - self.x, b[1] - self.z)
        self.c = (b[0] - self.x) / self.w
        self.s = (b[1] - self.z) / self.w

    def p(self, u, v, y):
        return (self.x + self.c * u - self.s * v, self.z + self.s * u + self.c * v, y)

    def poly(self, color, *points):
        self.mesh.face(color, *(self.p(*p) for p in points))

    def panel(self, x, v, y, w, h, col):
        a, b = x - w / 2, x + w / 2
        self.poly(col, (a, v, y), (b, v, y), (b, v, y + h), (a, v, y + h))

    def block(self, x, v, y, w, d, h, col):
        a, b = x - w / 2, x + w / 2
        l, r = v - d / 2, v + d / 2
        self.panel(x, r, y, w, h, col)
        self.panel(x, l, y, w, h, col)
        for k in (a, b):
            self.poly(col, (k, l, y), (k, r, y), (k, r, y + h), (k, l, y + h))
        for t in (y, y + h):
            self.poly(col, (a, l, t), (a, r, t), (b, r, t), (b, l, t))

    def beam(self, a, b, r=0.025, col=SILVER):
        self.mesh.beam(self.p(*a), self.p(*b), r, col)

    def ellipse(self, x, v, y, w, h, col, n=20):
        self.poly(
            col,
            *[
                (x + w * cos(t * tau / n), v, y + h * sin(t * tau / n))
                for t in range(n)
            ],
        )

    def glazing(self, x, v, y, w, h, n=4, top=0.72, frame=FRAME):
        self.panel(x, v, y, w + 0.14, h + 0.14, DARK)
        self.panel(x, v + 0.025, y + 0.07, w, h, GLASS)
        for i in range(n + 1):
            self.panel(
                x - w / 2 + i * w / n, v + 0.06, y + 0.05, 0.074, h + 0.04, frame
            )
        for k in (0, top, 1):
            self.panel(x, v + 0.06, y + 0.04 + k * h, w + 0.06, 0.075, frame)
        self.block(x, v + 0.02, y - 0.07, w + 0.29, 0.37, 0.12, SHADE)


@lru_cache(None)
def glyph(ch):
    # Tessellate the built-in outline font, then remove all temporary data.
    curve = bpy.data.curves.new("Letter", "FONT")
    curve.body = ch
    curve.resolution_u = 3
    curve.fill_mode = "FRONT"
    obj = bpy.data.objects.new("Type", curve)
    bpy.context.scene.collection.objects.link(obj)
    source = obj.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = source.to_mesh()
    mesh.calc_loop_triangles()
    tris = [
        tuple(tuple(mesh.vertices[i].co[:2]) for i in t.vertices)
        for t in mesh.loop_triangles
    ]
    source.to_mesh_clear()
    bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.curves.remove(curve)
    return tris


def lettering(f, text, x, v, y, width, h, col, radius=0):
    # Positive radius is the upper inscription. Reverse the baseline below.
    pitch = width / len(text)
    for i, ch in enumerate(text):
        if ch == " ":
            continue
        off = pitch * (i + 0.5 - len(text) / 2)
        a = off / radius if radius else 0
        cx = x + (radius * sin(a) if radius else off)
        cy = y + radius * cos(a)

        def point(px, py, cx=cx, cy=cy, a=a):
            u = (px - 0.36) * pitch * 1.22
            k = (py - 0.35) * h / 0.7
            return cx + u * cos(a) + k * sin(a), v, cy + k * cos(a) - u * sin(a)

        for tri in glyph(ch):
            f.poly(col, *(point(*p) for p in tri))


def shield(f, x, v, y, r, roundel=False):
    if roundel:
        for d, size, col in [
            (0, 1.08, JOINT),
            (0.018, 1.04, 0xDDD0B9),
            (0.036, 1, 0x9E917D),
        ]:
            f.ellipse(x, v + d, y, size * r, size * r, col, 48)
        v += 0.05
        for text, rad in [("THE UNIVERSITY", 1.29), ("OF EDINBURGH", -1.29)]:
            lettering(f, text, x, v, y, 3.42 * r, 0.201 * r, 0xFFFAE9, rad * r)

    def relief(d, col, *pts):
        f.poly(col, *[(x + u * r, v + d, y + k * r) for u, k in pts])

    outline = [
        (-0.67, 0.75),
        (0.67, 0.75),
        (0.67, -0.54),
        (0.57, -0.7),
        (0.22, -0.76),
        (0, -0.92),
        (-0.22, -0.76),
        (-0.57, -0.7),
        (-0.67, -0.54),
    ]
    relief(0.01, SHADE, *outline)
    relief(0.04, 0xD5C3A6, *[(u * 0.93, k * 0.93) for u, k in outline])
    for s in SIDES:
        relief(0.06, ASH, (0.6 * s, 0.38), (0.6 * s, -0.38), (0.25 * s, 0))
        relief(0.06, ASH, (-0.38, 0.66 * s), (0.38, 0.66 * s), (0, 0.27 * s))
        relief(
            0.09,
            0xFFF2D7,
            (0, -0.19),
            (0.21 * s, -0.15),
            (0.21 * s, 0.23),
            (0.06 * s, 0.23),
            (0, 0.18),
        )
    f.panel(x, v + 0.11, y - 0.19 * r, 0.032 * r, 0.4 * r, SHADE)
    relief(
        0.095, TRIM, (-0.17, 0.64), (0.17, 0.64), (0.09, 0.43), (0, 0.32), (-0.09, 0.43)
    )
    relief(
        0.095,
        0xF1E0BF,
        (-0.2, -0.62),
        (0.2, -0.62),
        (0.15, -0.4),
        (0.2, -0.4),
        (0.2, -0.32),
        (-0.2, -0.32),
        (-0.2, -0.4),
        (-0.15, -0.4),
    )
    f.panel(x, v + 0.12, y - 0.62 * r, 0.09 * r, 0.13 * r, SHADE)


def arch(f, r, y, v, rise):
    # Segmental or semicircular arch with deep intrados and radial joints.
    for i in range(17):
        a, b = pi * i / 17, pi * (i + 1) / 17

        def pt(t, k=0, d=v):
            return ((r + k) * cos(t), d, y + (rise + k) * sin(t))

        f.poly(SHADE, pt(a), pt(b), pt(b, 0, 0), pt(a, 0, 0))
        f.poly(ASH, pt(a), pt(b), pt(b, 0.46), pt(a, 0.46))
        f.poly(
            0xBBA98E if i % 3 else TRIM,
            pt(a + 0.006, 0, v + 0.025),
            pt(b - 0.006, 0, v + 0.025),
            pt(b - 0.006, 0.43, v + 0.025),
            pt(a + 0.006, 0.43, v + 0.025),
        )
        f.poly(ASH, pt(a, 0.46), pt(b, 0.46), pt(b, 0.46, 0), pt(a, 0.46, 0))
    f.block(0, v, y + rise - 0.12, 0.43, 0.48, 0.68, TRIM)
    f.block(0, v + 0.05, y + rise + 0.36, 0.58, 0.56, 0.16, SHADE)


def doors(f, y, w, h):
    f.block(0, 0.08, y, w + 0.38, 0.23, h + 0.15, SHADE)
    f.panel(0, 0.21, y, w + 0.12, h, DARK)
    for s in SIDES:
        x = s * w * 0.25
        f.block(x, 0.22, y, w * 0.5 - 0.035, 0.08, h - 0.07, OAK)
        f.panel(x, 0.28, y + 0.65 * h, w * 0.34, h * 0.27, DARK)
        f.panel(x, 0.28, y + 0.15, w * 0.35, h * 0.55, 0x603D2F)
        for i in range(-2, 3):
            f.beam(
                (x, 0.3, y + 0.65 * h),
                (x + i * w * 0.08, 0.3, y + 0.91 * h),
                0.012,
                TRIM,
            )
        f.ellipse(x, 0.31, y + h * 0.46, 0.063, 0.066, 0xCCB181, 12)
    f.block(0, 0.17, y + h + 0.09, w + 0.55, 0.46, 0.14, CAP)


def pier(f, x, y, top, w=0.62, v=0.24):
    f.block(x, v / 2, y, w, v + 0.12, top - y, ASH)
    for k, h, d, col in [
        (y, 0.2, 0.22, CAP),
        (y + 0.2, 0.14, 0.1, TRIM),
        (top - 0.32, 0.14, 0.08, TRIM),
        (top - 0.17, 0.17, 0.22, TRIM),
    ]:
        f.block(x, v / 2, k, w + d, v + 0.12 + d, h, col)


def wing(f, n, ash, reliefs=False):
    y = 74.4 if ash else 69.5
    top = y + (10.58 if ash else 9.42)
    w = f.w
    f.block(w / 2, 0, top, w, 0.82, 0.22, TRIM)
    f.block(w / 2, 0, top + 0.22, w, 1.03, 0.32, CAP)
    f.block(w / 2, 0, y + 0.81, w, 0.49, 0.27, SHADE)
    if n < 1:
        return
    pitch = (w - 1) / n
    for j in range(n):
        x = 0.5 + (j + 0.5) * pitch
        width = pitch - 0.89
        f.panel(x, 0.04, y + 1.22, pitch - 0.28, top - y - 1.45, 0xC7B597)
        f.glazing(x, 0.08, y + 1.35, width, 3.65 if ash else 2.98)
        f.glazing(x, 0.08, top - 3.68, width, 3.03 if ash else 2.88)
        if reliefs:
            # Raised oval spandrels and much smaller carved lintel bosses.
            h = y + 6.01
            f.ellipse(x, 0.11, h, 0.53, 0.37, SHADE)
            f.ellipse(x, 0.14, h, 0.48, 0.32, ASH)
            f.ellipse(x, 0.17, h, 0.32, 0.178, TRIM)
            side = (-1) ** j
            f.ellipse(x + 0.28 * side, 0.19, h + 0.1, 0.124, 0.132, TRIM)
            for dx in [-0.19, 0.15]:
                f.beam(
                    (x + dx, 0.19, h),
                    (x + dx - 0.05 * side, 0.19, h - 0.21),
                    0.035,
                    TRIM,
                )
            f.ellipse(x, 0.11, top - 0.33, 0.22, 0.2, SHADE)
            f.ellipse(x, 0.14, top - 0.33, 0.14, 0.13, ASH)
    for i in range(n + 1):
        pier(f, 0.5 + i * pitch, y + 0.82, top, 0.94 if i in (0, n) else 0.57)


def shell(mesh, ring, top, col):
    mesh.face(SLATE, *[(x, z, top) for x, z in ring])
    for a, b in zip(ring, ring[1:] + ring[:1]):
        f = Elevation(mesh, a, b)
        f.panel(f.w / 2, 0, 57, f.w, top - 57, col)


def ashworth(create, ring):
    main = Piece("Ashworth • zoology wings", 4, create)
    shell(main, ring, 85.97, ASH)
    for i, a in enumerate(ring):
        if i in (14, 15):
            continue
        f = Elevation(main, a, ring[(i + 1) % len(ring)])
        n = {19: 3, 17: 7, 13: 3, 11: 3}.get(i, round(f.w / 4.7))
        wing(f, n, True, i in (19, 17, 13, 11))
    main.finish()
    portal = Piece("Ashworth • 1928 entrance and carved arch", 4, create)
    f = Elevation(portal, ring[15], ring[16])
    # Splayed entrance, centred on the mapped front door.
    for s in SIDES:
        f.block(4.91 * s, 0.18, 73.9, 6.58, 0.9, 11.35, ASH)
        for i in range(24):
            f.block(
                s * 7.34,
                0.61,
                74.6 + i * 0.436,
                1.38,
                0.46,
                0.411,
                SHADE if i % 4 == 0 else 0x90816E,
            )
        for x in (2.48, 6.32):
            pier(f, s * x, 75.02, 85.14, 0.77, 1.4)
        for h, k in [(75.88, 3.55), (81.12, 3.13)]:
            f.glazing(4.42 * s, 0.67, h, 1.93, k, 2)
        f.block(1.87 * s, 0.62, 75.34, 0.38, 1.05, 7.31, 0xA6967E)
        lettering(f, "19" if s < 0 else "28", s * 0.82, 0.21, 80.03, 0.54, 0.335, SHADE)
    for y, w, h, v, col in [
        (85.1, 16.43, 0.3, 1.72, TRIM),
        (85.4, 16.68, 0.37, 1.96, CAP),
        (85.77, 16.28, 0.96, 1.14, 0x7A6D5E),
        (86.73, 6.2, 0.25, 1.12, CAP),
        (86.98, 4.6, 0.44, 1.12, CAP),
    ]:
        f.block(0, 0.55, y, w, v, h, col)
    f.block(0, 0.27, 82.5, 3.9, 0.82, 2.68, ASH)
    arch(f, 1.69, 82.59, 1.19, 1.72)
    f.glazing(0, 0.71, 81.06, 1.62, 2.56, 2)
    f.block(0, 0.09, 79.04, 2.54, 0.18, 1.96, ASH)
    shield(f, 0, 0.21, 79.86, 0.61)
    lettering(f, "ZOOLOGY", 0, 0.225, 78.78, 2.12, 0.293, 0x544C43)
    doors(f, 75.46, 1.57, 2.82)
    f.ellipse(-2.78, 0.98, 78.04, 0.188, 0.188, DARK)
    portal.finish()
    f.mesh = Piece("Ashworth • fan steps and twin curved ramps", 4, create)
    stairs(f)
    f.mesh.finish()


def stairs(f):
    for i in range(7):
        r = 4.65 - i * 0.322
        h = 74.71 + i * 0.125
        points = [(r * cos(a * pi / 32), r * sin(a * pi / 32), h) for a in range(33)]
        f.poly(PAVER if i % 2 else 0xCCC5B6, *points)
        for a, b in itertools.pairwise(points):
            f.poly(
                JOINT,
                a,
                b,
                (*b[:2], h - (0.137 if i else 1)),
                (*a[:2], h - (0.137 if i else 1)),
            )
    for s in (-1, 0, 1):
        a, b = (s * 1.74, 1.45, 76.37), (s * 2.98, 3.65, 75.57)
        f.beam(a, b, 0.036)
        for p in (a, b):
            f.beam(p, (*p[:2], p[2] - 1))
    # Curve from the side of the landing towards the lower plaza.
    for s in SIDES:

        def at(i, r, h=0, s=s):
            t = i / 24
            a = t * 1.51
            return s * (2.13 + r * sin(a)), 5.90 - r * cos(a), 75.46 - 0.9 * t + h

        f.block(2.28 * s, 1.02, 74, 1.37, 1.84, 1.46, PAVER)
        for i in range(24):
            f.poly(PAVER, at(i, 3.56), at(i + 1, 3.56), at(i + 1, 5.46), at(i, 5.46))
            for r in [3.56, 5.46]:
                f.poly(
                    0xA5A199,
                    at(i, r, 0.13),
                    at(i + 1, r, 0.13),
                    at(i + 1, r, -1.07),
                    at(i, r, -1.07),
                )
                f.beam(at(i, r, 0.12), at(i + 1, r, 0.12), 0.07, PAVER)
                f.beam(at(i, r, 1), at(i + 1, r, 1), 0.033)
                if i % 3 == 0:
                    f.beam(at(i, r), at(i, r, 1))
        for r in [3.56, 5.46]:
            f.beam(at(24, r), at(24, r, 1))


def gate(create, walls):
    for index, (x, z, u, v, top) in enumerate(walls):
        piece = Piece(
            [
                "East seal and street stairs",
                "King’s Buildings • inscribed ramp wall",
                "West seal",
            ][index],
            4,
            create,
        )
        f = Elevation(piece, (x, z), (u, v))
        w = f.w
        f.block(w / 2, 0, 71, w, 0.47, top - 71, 0xB7AE9F)
        f.block(w / 2, 0, top - 0.02, w + 0.17, 0.66, 0.14, 0x877E70)
        for j in range(ceil(w / 1.32)):
            width = w / ceil(w / 1.32)
            for k in range(4):
                f.panel(
                    width * (j + 0.5),
                    0.25,
                    top - 0.6 * (k + 1),
                    width - 0.018,
                    0.583,
                    [0xB7B0A1, 0xC1B9AB, 0xBCB4A8][(j + k) % 3],
                )
        if index == 1:
            # The inscription occupies the right end as seen from Mayfield Road.
            lettering(
                f,
                "THE UNIVERSITY of EDINBURGH",
                w - 5.84,
                0.298,
                top - 0.6,
                7.37,
                0.285,
                0xFFF6E5,
            )
            lettering(
                f,
                "THE KING'S BUILDINGS",
                w - 5.84,
                0.298,
                top - 1.06,
                7.37,
                0.345,
                0x645A4E,
            )
            shield(f, w - 1.16, 0.29, top - 0.84, 0.49, True)
        else:
            shield(
                f, w * 0.32 if not index else w * 0.33, 0.29, top - 1.13, 0.635, True
            )
        if index == 0:
            # Left cheek of the flight. Six risers down towards the crossing.
            for j in range(6):
                f.block(
                    w - 1.05 - j * 0.378,
                    2.565,
                    71,
                    0.379,
                    4.66,
                    2.46 - j * 0.145,
                    PAVER,
                )
            f.block(w - 0.4, 2.565, 71, 0.94, 4.66, 2.46, PAVER)
            for b in [0.34, 4.79]:
                f.beam((w - 0.65, b, 74.38), (w - 3.46, b, 73.46), 0.042)
                for a, y in [(0.68, 74.36), (3.42, 73.47)]:
                    f.beam((w - a, b, y), (w - a, b, y - 1.12))
        piece.finish()
    post = Piece("KB • cylindrical light columns", 4, create)
    for x, z, y in [
        (4342, 1764, 73.4),
        (4338.2, 1761, 73.6),
        (4332, 1757.3, 73.9),
        (4325.4, 1752, 74.0),
        (4318.2, 1754.5, 74.1),
    ]:
        for k in range(12):

            def pt(j, h, x=x, z=z, y=y):
                return (
                    x + 0.119 * sin(tau * j / 12),
                    z + 0.119 * cos(tau * j / 12),
                    y + h,
                )

            for a, b, col in [
                (-1, 3.8, 0x938E83),
                (3.8, 5.44, 0xE8F4FF),
                (5.44, 5.5, CAP),
            ]:
                post.face(col, pt(k, a), pt(k + 1, a), pt(k + 1, b), pt(k, b))
    post.finish()


def sanderson(create, ring):
    body = Piece("Sanderson • rear workshops", 9, create)
    shell(body, ring, 75.81, 0x988976)
    for i in range(7):
        f = Elevation(body, ring[i], ring[i + 1])
        if f.w < 4:
            continue
        n = round(f.w / 4.03)
        for j in range(n):
            x = (j + 0.5) * f.w / n
            for h in (70.05, 73.0):
                f.glazing(x, 0.07, h, f.w / n - 0.98, 2.02, 3)
        f.block(f.w / 2, 0, 75.68, f.w, 0.63, 0.21, SLATE)
    # Survey crest at 4343,1897. The tower is built into the yard corner.
    f = Elevation(body, (4343.18, 1896.86), (4344.03, 1896.34))
    f.block(0, 0, 69.6, 5.03, 5.91, 22.46, 0x97846D)
    for y in (75.9, 87.33, 91.62):
        f.block(0, 0, y, 5.3, 6.17, 0.39, CAP)
    for y in (78.2, 84, 87.9):
        f.panel(0, 3, y, 0.29, 1.28, DARK)
        f.panel(-1.2, 3, y, 0.29, 1.28, DARK)
    body.finish()
    front = Piece("Sanderson • Mayfield Road ranges", 9, create)
    # Three projecting ranges with a common slate ridge. No roof spans the yard.
    f = Elevation(front, (4383.38, 1874.36), (4371.08, 1854.26))
    for a, b, v, n in [
        (-31.86, -12.08, -2.29, 4),
        (-12.1, 11.46, 0, 5),
        (11.43, 29.85, -2.16, 4),
    ]:
        mid = (a + b) / 2
        f.block(mid, v - 5.13, 69.1, b - a, 10.26, 10.39, ASH)
        for edge in (v, v - 10.26):
            f.block(mid, edge, 79.32, b - a, 0.73, 0.27, TRIM)
        e = 79.55
        l, r = (a + 4.38, v - 5.13, 82.93), (b - 4.38, v - 5.13, 82.93)
        for edge in (v, v - 10.26):
            f.poly(SLATE, (a, edge, e), (b, edge, e), r, l)
        for u, t in [(a, l), (b, r)]:
            f.poly(SLATE, (u, v, e), (u, v - 10.26, e), t)
        f.beam(l, r, 0.106, 0x777B7B)
        if v:
            side = Elevation(front, f.p(a, v, 0)[:2], f.p(b, v, 0)[:2])
            wing(side, n, False)
        else:
            for s in SIDES:
                side = Elevation(
                    front,
                    f.p(s * 7.75 - 3.77, v, 0)[:2],
                    f.p(s * 7.75 + 3.77, v, 0)[:2],
                )
                wing(side, 2, False)
    front.finish()
    f.mesh = Piece("Sanderson • recessed arch, shield and doors", 9, create)
    f.block(0, 0.13, 69.35, 8.12, 0.38, 10.42, ASH)
    f.block(0, 0.08, 79.45, 7.76, 1.67, 2.38, 0x90806C)
    f.block(0, 0.12, 81.79, 6.74, 1.63, 0.62, ASH)
    f.block(0, 0.12, 82.37, 4.33, 1.6, 0.35, SHADE)
    for s in SIDES:
        pier(f, 3.01 * s, 69.52, 79.86, 1.85, 1.79)
        f.block(3.02 * s, 0.98, 79.85, 1.67, 1.6, 0.42, SHADE)
        for k in range(15):
            f.panel(s * 3.01, 1.873, 70 + 0.608 * k, 1.78, 0.02, SHADE)
        f.block(s * 2.04, 0.68, 70, 0.29, 1.27, 8.04, ASH)
    arch(f, 2.13, 78.52, 1.62, 1.08)
    f.glazing(0, 0.37, 75.61, 2.06, 2.93)
    for h, w in [(75.38, 4.2), (74.22, 4.39), (73.98, 4.72)]:
        f.block(0, 0.67, h, w, 1.21, 0.18, TRIM)
    shield(f, 0, 1.03, 81.32, 0.94)
    # Stop 16 of the campus tour shows solid boarded doors and two globe lamps.
    f.block(0, 0.86, 70, 4.15, 1.07, 4.14, ASH)
    f.block(0, 1.28, 74.22, 4.08, 0.79, 1.28, ASH)
    f.block(0, 1.49, 75.33, 4.34, 0.73, 0.19, CAP)
    for x in [-1.8, -0.65, 0.65, 1.8]:
        f.block(x, 1.47, 73.78, 0.26, 0.61, 0.43, TRIM)
    f.panel(0, 1.41, 70.22, 2.66, 3.08, DARK)
    for j in range(16):
        f.panel((j - 7.5) * 0.156, 1.44, 70.22, 0.148, 2.97, OAK if j % 3 else 0x613F2E)
    for s in SIDES:
        f.ellipse(s * 0.19, 1.46, 71.39, 0.065, 0.083, DARK)
        f.block(s * 1.41, 1.5, 70.23, 0.18, 0.29, 3.18, TRIM)
        f.block(s * 2.28, 1.87, 71.46, 0.58, 0.44, 1.54, SHADE)
        f.glazing(s * 2.28, 2.115, 71.66, 0.33, 0.94, 1, 0.78, DARK)
        f.block(s * 2.28, 2.4, 69.16, 1.08, 1.76, 1.12, ASH)
        f.beam((s * 2.28, 2.99, 70.17), (s * 2.28, 2.99, 73.99), 0.066, DARK)
        for k in range(6):

            def globe(j, t, k=k, s=s):
                a = pi * (k + t + 0.08) / 6.16
                return (
                    s * 2.28 + 0.28 * sin(a) * cos(j * tau / 12),
                    2.99 + 0.28 * sin(a) * sin(j * tau / 12),
                    74.08 + 0.28 * cos(a),
                )

            for j in range(12):
                f.poly(
                    0xEADDBF if k < 4 else DARK,
                    globe(j, 0),
                    globe(j + 1, 0),
                    globe(j + 1, 1),
                    globe(j, 1),
                )
    f.block(0, 1.43, 73.29, 3.06, 0.46, 0.18, TRIM)
    lettering(f, "ENGINEERING", 0, 1.425, 73.65, 2.43, 0.195, SHADE)
    f.block(0, 1.61, 69, 3.62, 1.54, 1.22, PAVER)
    for j in range(7):
        f.block(
            0, 2.51 + 0.355 * j, 68, 3.45 + 0.22 * j, 0.356, 2.08 - 0.149 * j, PAVER
        )
    f.beam((0, 2.17, 71.14), (0, 4.83, 70.05), 0.036)
    for v, h in [(2.17, 71.14), (4.83, 70.05)]:
        f.beam((0, v, h), (0, v, h - 1.16))
    f.mesh.finish()


def library(create, ring):
    wood, steel, cream = 0x916653, 0x37393B, 0xDFD5BD
    base = Piece("Murray Library • cedar cladding and plant", 19, create)
    # Wrap the main volume around the two-storey, south-west reading terrace.
    west, south = ring[1]
    plan = [ring[0], (west, 1900), (4168.6, 1900), (4168.6, south + 0.15), *ring[2:]]
    shell(base, plan, 92.91, cream)
    for i, a in enumerate(plan):
        f = Elevation(base, a, plan[(i + 1) % len(plan)])
        w = f.w
        f.block(w / 2, 0, 92.81, w, 0.64, 0.21, steel)
        if i in (1, 2):
            curtain(f, 76.2, 92.4)
            continue
        if i in (0, 3):
            f.block(w / 2, 0.03, 80.04, w, 0.28, 12.92, wood)
            for k in range(67):
                f.panel(
                    w / 2,
                    0.19,
                    80.07 + 0.19 * k,
                    w,
                    0.17,
                    [0x926954, 0xA7785E, 0x885D4B, 0x99705B][k % 4],
                )
            for j in range(6):
                f.panel(w * (j + 0.5) / 6, 0.211, 80.04, 0.031, 12.9, 0x543E34)
            if i == 0:
                for h in (77.43, 81.42, 85.34, 89.34):
                    f.glazing(w * 0.64, 0.226, h, 4.32, 0.74, 4, 0.95, steel)
                f.glazing(0.97, 0.226, 80.29, 1.28, 12.46, 1, 0.59, steel)
            else:
                curtain(f, 76.11, 79.54)
                for x in (2.61, w - 1):
                    f.glazing(
                        x, 0.23, 80.04, 2.34 if x < 3 else 1.33, 12.61, 2, 0.53, steel
                    )
                    for h in (82.95, 86.8, 90.51):
                        f.panel(x, 0.32, h, 2.4 if x < 3 else 1.4, 0.17, steel)
                f.block(10.27, 0.32, 79.14, 6.37, 0.42, 1.0, cream)
                lettering(f, "MURRAY LIBRARY", 10.26, 0.57, 79.64, 4.87, 0.28, steel)
                for x in [10.65, 12.03]:
                    f.glazing(x, 0.23, 76.26, 1.31, 2.68, 1, 0.87, steel)
        elif w > 3:
            for h in (77.4, 81.3, 85.2, 89.1):
                f.glazing(
                    w / 2, 0.05, h, w - 1.2, 2.12, max(1, round(w / 1.36)), 0.76, steel
                )
    f = Elevation(base, (west, south), (west + 1, south))
    f.block(12.16, -11.78, 92.89, 27.17, 26.42, 0.23, steel)
    f.block(11.85, -21.01, 93, 12.03, 13.38, 3.15, cream)
    f.block(15.41, -14.49, 93, 8.51, 5.2, 3.71, 0xABA9A2)
    f.block(12.17, -21.01, 96.16, 12.74, 13.63, 0.24, steel)
    f.block(4.86, -4.22, 91.38, 10.04, 9.18, 1.56, wood)
    for i in range(9):
        f.panel(4.86, 0.402, 91.38 + 0.17 * i, 10, 0.027, 0x533D31)
    for k in range(23):
        f.block(k * 1.11, 1, 92.57, 0.13, 1.63, 0.34, steel)
        f.block(-0.71, -k * 1.06, 92.57, 1.66, 0.13, 0.34, steel)
    base.finish()
    corner = Piece("Murray Library • south-west glass and brise soleil", 19, create)
    f.mesh = corner
    f.block(4.9, -4.21, 83.9, 10.09, 9.05, 0.33, steel)
    for x, v in [(0.17, -0.22), (5.31, -0.22), (0.17, -6.65)]:
        f.beam((x, v, 76), (x, v, 91.4), 0.151, 0x76706B)
    for a, b in [((west, 1900), (west, south)), ((west, south), (4168.6, south))]:
        g = Elevation(corner, a, b)
        curtain(g, 76, 84.1)
        for i in range(19):
            g.block(g.w / 2, 0.54, 79.22 + 0.325 * i, g.w + 0.97, 0.32, 0.099, steel)
        for x in (0.14, g.w / 2, g.w - 0.13):
            g.block(x, 0.53, 79.07, 0.095, 0.15, 6.07, steel)
        g.block(g.w / 2, 0.52, 85.06, g.w + 0.93, 0.12, 0.1, SILVER)
    for i in range(28):
        f.block(11.46, 0.6, 80.21 + i * 0.44, 3.16, 0.3, 0.1, steel)
    corner.finish()
    stack = Piece("Murray • energy centre flues", 19, create)
    # Separate stack on the energy-centre roof. The pipes taper inwards.
    for i in range(8):
        a = i * tau / 8

        def point(y, r, k, a=a):
            return (
                4184.46 + r * cos(a) + 0.367 * cos(k * tau / 10),
                1872.43 + r * sin(a) + 0.367 * sin(k * tau / 10),
                y,
            )

        for bottom, top, r, t, col in [
            (82, 102, 1.34, 1.34, 0xD1D0C7),
            (102, 106, 1.34, 1.01, SILVER),
            (106, 110, 1.01, 1.01, SILVER),
            (110, 112.73, 1.01, 1.01, 0x23272A),
        ]:
            for j in range(10):
                stack.face(
                    col,
                    point(bottom, r, j),
                    point(bottom, r, j + 1),
                    point(top, t, j + 1),
                    point(top, t, j),
                )
        stack.face(DARK, *(point(112.73, 1.01, k) for k in range(10)))
    stack.finish()


def curtain(f, start, end):
    n = ceil(f.w / 1.47)
    for i in range(n):
        x = f.w * (i + 0.5) / n
        f.panel(x, 0.09, start, f.w / n, end - start, GLASS)
        f.block(x - f.w / n / 2, 0.16, start, 0.094, 0.16, end - start, DARK)
        for y in range(ceil(start), int(end), 2):
            f.panel(x, 0.17, y, f.w / n, 0.114, DARK)
    for y in (79.34, 83.41, 87.62):
        if start < y < end:
            f.block(f.w / 2, 0.14, y, f.w, 0.18, 0.52, 0x4D4541)


def build(create, footprints, walls):
    for part, fn in [
        ("2", smc),
        ("4", ashworth),
        ("9", sanderson),
        ("19", library),
        ("50", nucleus),
    ]:
        coords = footprints[part]
        fn(create, [(x / 10, z / 10) for x, z in zip(coords[::2], coords[1::2])])
    gate(create, walls)


def smc(create, ring):
    """Stepped laboratory and mono-pitch cleanroom roofs, Phase 5 grid."""
    panel, band, trim = 0xDFE1DE, 0xA3A9A9, 0xF2F0E8
    black = 0x171B20
    low = Piece("SMC • cleanroom and overhanging eaves", 2, create)

    # The eaves run down from west to east. Separate the tower at the
    # sharp height discontinuity just north of the mapped return.
    def envelope(piece, outline, height, overhang):
        pitch = [(x, z, height(x, z)) for x, z in outline]
        piece.face(0x868D8E, *pitch)
        for a, b in zip(pitch, pitch[1:] + pitch[:1]):
            f = Elevation(piece, a[:2], b[:2])
            w = f.w
            f.poly(panel, (0, 0, 80), (w, 0, 80), (w, 0, b[2]), (0, 0, a[2]))
            f.poly(
                band,
                (0, 0.016, a[2] - 1.35),
                (w, 0.016, b[2] - 1.35),
                (w, 0.016, b[2]),
                (0, 0.016, a[2]),
            )
            f.poly(
                0xBAB6AC,
                (0, 0, a[2]),
                (w, 0, b[2]),
                (w, overhang, b[2]),
                (0, overhang, a[2]),
            )
            f.poly(
                SLATE,
                (0, overhang, a[2]),
                (w, overhang, b[2]),
                (w, overhang, b[2] + 0.17),
                (0, overhang, a[2] + 0.17),
            )
            f.block(w * 0.5, 0, 81, w, 0.19, 1.83, 0x9C9E99)
            for j in range(ceil(w / 4)):
                u = j * w / ceil(w / 4)
                h = a[2] + (b[2] - a[2]) * u / w
                f.panel(u, 0.034, 82.83, 0.032, h - 82.83, band)
                f.block(u, 0.23, h - 0.16, 0.29, 0.32, 0.155, DARK)
                f.panel(u, 0.406, h - 0.14, 0.205, 0.085, trim)
            for j in range(int(min(a[2], b[2]) - 83)):
                f.panel(w / 2, 0.025, 83 + j, w, 0.018, 0xB7BEBD)

    outline = [ring[0], (3976.9, 1983.5), (4003.6, 1983.5), *ring[9:]]
    envelope(low, outline, lambda x, z: 88.16 + (4003.8 - x) * 0.118, 1.01)
    f = Elevation(low, (4003.6, 1983.5), ring[9])
    for x in (4.56, 12.51, 20.52, 28.65):
        for j in range(4):
            u = x + (j - 1.5) * 1.062
            f.block(u, 0.05, 83.52, 1.01, 0.12, 2.05, trim)
            f.glazing(u, 0.128, 83.58, 0.819, 1.777, 1, 0.275, trim)
    f.block(f.w / 2, -12.9, 89.61, 31.6, 2.74, 0.7, band)
    f.block(23.88, -20.7, 90.42, 8.34, 3.5, 0.92, trim)
    f.block(24.3, -22, 91.32, 4.66, 2.57, 2.46, band)
    for x in (7.3, 8.02, 13.39, 14.11, 25.08, 25.8):
        f.block(x, -13.2, 90.28, 0.48, 0.48, 0.69, SILVER)
        f.block(x, -13.2, 90.92, 0.56, 0.55, 0.13, SLATE)
    low.finish()
    f.mesh = Piece("SMC • entrance plaque and platform", 2, create)
    x = f.w - 2.16
    f.block(x, 0.13, 84.03, 1.87, 0.21, 1.59, black)
    f.panel(x, 0.259, 84.68, 1.21, 0.8, trim)
    f.panel(x, 0.28, 84.73, 1.10, 0.697, black)
    lettering(f, "SMC", x, 0.316, 85.08, 1.06, 0.438, 0xFCFAEF)
    for i, text in enumerate(("SCOTTISH", "MICROELECTRONICS", "CENTRE")):
        lettering(
            f, text, x, 0.287, 84.55 - i * 0.18, 1.48 if i == 1 else 0.99, 0.106, trim
        )
    end = Elevation(f.mesh, ring[9], ring[10])
    end.block(1.49, 0.06, 82.91, 1.48, 0.25, 2.53, band)
    end.panel(1.49, 0.21, 83.09, 1.17, 2.18, 0x73808B)
    end.block(1.17, 0.93, 81.27, 2.97, 1.89, 1.69, band)
    for h in (83.26, 83.57, 83.92):
        end.beam((-0.32, 0.09, h), (-0.32, 1.88, h))
        end.beam((-0.32, 1.88, h), (2.45, 1.88, h))
    for u in (-0.32, 1.07, 2.45):
        end.beam((u, 1.88, 82.88), (u, 1.88, 83.92))
    f.mesh.finish()
    lab = Piece("SMC • four-storey block and glazed stairwell", 2, create)
    tower = [(3976.9, 1983.5), *ring[1:8], (4008.7, 1983.5)]
    envelope(lab, tower, lambda x, z: 97.66 + (1998.5 - z) * 0.14, 0.74)
    for i in (2, 3, 4, 8):
        f = Elevation(lab, tower[i], tower[(i + 1) % len(tower)])
        n = 3 if f.w > 20 else 1
        for j in range(n):
            x = (j + 1) * f.w / (n + 1)
            for k in range(4):
                for q in range(4 if n > 1 else 2):
                    f.glazing(
                        x + 1.18 * (q - (1.5 if n > 1 else 0.5)),
                        0.074,
                        83.62 + k * 3.51,
                        1,
                        1.62,
                        1,
                        0.31,
                        SILVER,
                    )
        if i == 8:
            for k in range(4):
                for u in (3.85, 4.79, 5.73):
                    f.glazing(u, 0.07, 84.32 + k * 3.51, 0.61, 0.61, 1, 0.15, SILVER)
    for a, b in [(tower[7], tower[8]), (tower[8], (4005.59, 1983.5))]:
        f = Elevation(lab, a, b)
        f.block(f.w / 2, 0.17, 82.72, f.w, 0.41, 16.64, DARK)
        for k in range(8):
            f.glazing(f.w / 2, 0.456, 83 + k * 2.025, f.w - 0.15, 1.83, 2, 0.78, DARK)
    lab.finish()


def nucleus(create, ring):
    """Thomas Bayes Road. The chamfer faces the green at the south-east."""
    podium = Piece("Nucleus • colonnade and foyer", 50, create)
    fins = Piece("Nucleus • bronze fins and reveals", 50, create)
    windows = Piece("Nucleus • curtain walls", 50, create)
    roofs = Piece("Nucleus • terraces and plant enclosure", 50, create)
    solar = Piece("Nucleus • photovoltaic arrays and ventilation", 50, create)
    stone, gold, edge, tint = 0xE1D7C6, 0xB18C56, 0xD6B783, 0x334953
    a, _, c, d, e, f, g, _, _ = ring
    assert d == (4226.3, 1909) and e == (4241.9, 1899.8)
    podium.face(stone, *[(x, z, 78.46) for x, z in ring])
    podium.face(0xB9AD96, *[(x, z, 78.12) for x, z in ring])
    for p, q in itertools.pairwise(ring + [a]):
        wall = Elevation(podium, p, q)
        w = wall.w
        n = max(1, round(w / 4.9))
        wall.block(w / 2, -0.3, 78.1, w, 0.66, 0.75, stone)
        wall.panel(w / 2, -1.35, 70, w, 8.15, tint)
        wall.block(w / 2, -0.68, 73.78, w, 1.36, 0.18, 0xBAB2A4)
        for j in range(n):
            wall.block((j + 0.05) * w / n, -0.28, 71, 0.49, 0.66, 7.2, stone)
            for k in range(3):
                x = (j + (k + 0.5) / 3) * w / n
                wall.panel(x, -1.29, 74, w / n / 3 - 0.075, 3.8, GLASS)
                wall.panel(x, -1.265, 76.48, w / n / 3, 0.08, DARK)
        if p in (c, d, e):
            for j in [-1, 1]:
                wall.block(w * 0.5 + j * 0.93, -1.18, 73.95, 0.11, 0.13, 2.6, SILVER)
                wall.block(w * 0.5 + j * 0.14, -1.12, 74.85, 0.04, 0.09, 0.74, SILVER)
    # Two projecting teaching blocks flank a glazed recess and open terrace.
    west = [c, (4210, 1908.65), (4210.5, 1891), (4194.9, 1890.5)]
    east = [d, e, (4242.14, 1889), (4220, 1888.4), (4219.7, 1900.2)]
    hall = [
        (4194.9, 1890.5),
        (4210.5, 1891),
        (4210.4, 1898.2),
        (4220, 1898.6),
        (4220, 1888.4),
        (4242.14, 1889),
        f,
        g,
    ]

    def block(outline, top, counts):
        roofs.face(0xB8A787, *[(x, z, top - 0.46) for x, z in outline])
        for (p, q), count in zip(
            itertools.pairwise(outline + [outline[0]]), counts, strict=True
        ):
            wall = Elevation(windows, p, q)
            w = wall.w
            wall.block(w / 2, -0.17, top - 0.53, w + 0.1, 0.42, 0.52, 0x998364)
            wall.block(w / 2, -0.17, top - 0.05, w + 0.12, 0.49, 0.09, 0xE2D2B3)
            wall.panel(w / 2, -0.25, 78.45, w, top - 78.91, tint)
            if count == 0:
                wall.block(w / 2, -0.16, 78.5, w, 0.29, top - 79, 0x96805F)
                for j in range(1, ceil(w)):
                    wall.panel(j, -0.003, 78.5, 0.027, top - 79, 0x605440)
                continue
            pitch = w / abs(count)
            high = (top - 79) / 3
            for j in range(abs(count)):
                x = (j + 0.5) * pitch
                for k in range(3):
                    y = 78.61 + k * high
                    wall.panel(x, -0.19, y, pitch - 0.09, high - 0.25, GLASS)
                    wall.panel(x, -0.17, y + 0.33, pitch - 0.1, 0.53, 0x374950)
                    wall.panel(x, -0.15, y + high - 0.22, pitch, 0.115, DARK)
                    wall.panel(x, -0.14, y + high * 0.64, pitch, 0.045, 0x2E3C39)
                wall.mesh = fins
                u = j * pitch + 0.05
                size = 0.41 if count > 0 else 0.085
                wall.block(
                    u, 0.02, 78.72, size, 0.64, top - 78.77, gold if count > 0 else DARK
                )
                if count > 0:
                    wall.panel(u - 0.15, 0.35, 78.8, 0.062, top - 78.9, edge)
                    wall.block(
                        u + 0.24, -0.04, 78.75, 0.075, 0.52, top - 78.8, 0x785936
                    )
                wall.mesh = windows

    block(hall, 91.9, [-6, -4, -5, -5, 0, 0, 0, 10])
    block(west, 90.35, [6, 6, 0, 6])
    block(east, 92.65, [6, 4, 0, 4, 4])
    # Tall louvred enclosure around the recessed mechanical plant.
    plant = Elevation(roofs, (4197, 1878), (4219, 1878.8))
    plant.block(11, -11, 91.4, 22, 22, 4.04, 0x928265)
    plant.block(11, -11, 95.45, 22.18, 22.18, 0.12, 0xDFD1B8)
    plant.block(11, -11, 95.57, 21.25, 21.25, 0.05, 0x655F52)
    for j in range(16):
        plant.panel(11, 0.04, 91.57 + 0.225 * j, 21.8, 0.034, 0x716550)
    for j in range(4):
        plant.block(23.6, -4 - 4.6 * j, 91.4, 2.95, 3.75, 1.35, 0xA28A63)
    for j in range(3):
        plant.block(4 + j * 6, -6, 95.59, 4, 1.8, 0.47, 0xA7A79F)
        plant.block(4 + j * 6, -6, 95.98, 3.6, 1.4, 0.12, 0x556064)
    hvac = Elevation(solar, (4196, 1902), (4208, 1902.3))
    for j in range(2):
        hvac.block(6, -1.8 - j * 3.6, 89.86, 9.5, 3, 1.72, 0xA3A7A1)
        for k in range(5):
            hvac.block(2.45 + k * 1.78, -1.8 - j * 3.6, 91.56, 1.44, 1.5, 0.1, 0x485356)
    for p, q, n, rows, y in [
        ((4222, 1885), (4239, 1885.5), 10, 12, 91.56),
        ((4224, 1901), (4237, 1901.3), 8, 5, 92.36),
    ]:
        field = Elevation(solar, p, q)
        for j in range(n):
            x = j * field.w / n
            for k in range(rows):
                v = -2.12 * k
                u = x + field.w / n - 0.075
                field.poly(
                    0x324562,
                    (x, v, y),
                    (u, v, y),
                    (u, v - 2, y + 0.21),
                    (x, v - 2, y + 0.21),
                )
                field.beam((x, v, y), (x, v - 2, y + 0.21), 0.025, 0x969A9F)
    for piece in podium, fins, windows, roofs, solar:
        piece.finish()
