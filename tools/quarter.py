"""Blender lofts in local survey coordinates. Input axes are east, south, height."""

from math import ceil, cos, hypot, pi, sin, tau

from mathutils import Vector

COPPER, EDGE, GLASS, STONE = 0xBA754E, 0xE6AA6C, 0x597482, 0xD5BFA1
DARK, SILVER = 0x303B41, 0xD5DAD7


class Piece:
    def __init__(self, name, part, create):
        self.name, self.part, self.create = name, part, create
        self.faces, self.colors = [], []

    def face(self, color, *points):
        self.faces.append(points)
        self.colors.append(color)

    def beam(self, a, b, r, color=SILVER):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        normal = Vector((0, 0, 1)) if abs(axis.z) < 0.95 else Vector((1, 0, 0))
        u = axis.cross(normal).normalized() * r
        v = axis.cross(u)
        sides = [u + v, v - u, -u - v, u - v]
        for i, s in enumerate(sides):
            t = sides[i - 1]
            self.face(color, a + t, b + t, b + s, a + s)

    def finish(self):
        self.create(self.name, self.part, self.faces, self.colors)


def ribbon(create):
    # A closed, canted section around an oval core. Rise is independent
    # of floor height. Curl the final length away from the roof terrace.
    band = Piece("W Edinburgh • folded bronze", 192, create)
    joints = Piece("W Edinburgh • standing seams", 192, create)

    def section(t):
        foot = max(0, -t / 0.68)
        tip = max(0, (t - 5.52) / 0.83)
        y = 74 + 6.34 * min(t, 5.52) - 4.3 * foot + 16.8 * tip**2
        angle = (t + 0.18 - 0.32 * tip**2) * tau
        depth = 2.42 + 0.69 * sin(angle + 0.7) + foot * 2.6
        height = (3.55 + 0.8 * sin(angle + 0.8) + 3.6 * sin(tip * pi)) * (
            1 - 0.91 * tip
        )

        def edge(rise, off):
            r = 1 - max(0, min(11, y + rise - 98)) * 0.018
            u = (22 * r + depth + off) * cos(angle)
            v = (16.3 * r + depth + off) * sin(angle)
            return (
                3356.5 + u * cos(0.78) + v * sin(0.78) + 8 * tip**2,
                -1682.1 - u * sin(0.78) + v * cos(0.78) - 3 * tip**2,
                y + rise,
            )

        return [edge(0, -1.8), edge(0.27, 0), edge(height, 0.54), edge(height, -0.15)]

    a = section(-0.68)
    band.face(DARK, *reversed(a))
    for i in range(1, 565):
        b = section(-0.68 + 7.03 * i / 564)
        for j, color in enumerate(
            (0x79452E, [COPPER, 0xAF6A46, 0xB9754D, 0xB6714B][i % 4], EDGE, 0x804B33)
        ):
            k = (j + 1) % 4
            band.face(color, a[j], b[j], b[k], a[k])
        if i % 2 == 0:
            joints.beam(b[1], b[2], 0.025, 0x804930)
        a = b
    band.face(EDGE, *a)
    band.finish()
    joints.finish()


# Paired points on the sides of the mapped galleria, OSM roof 762653923.
# At the crossing the inner edge hugs the hotel's curved shoulder.
ARCADE = [
    (3291, -1734, 3294, -1720),
    (3304, -1737, 3305, -1723),
    (3318, -1738, 3318, -1725),
    (3333, -1738, 3331, -1724),
    (3344, -1735, 3341, -1722),
    (3354, -1733, 3347, -1720),
    (3362, -1728, 3354, -1717),
    (3376, -1720, 3358, -1702),
    (3387, -1710, 3368, -1701),
    (3392, -1704, 3375, -1696),
    (3400, -1692, 3378, -1686),
    (3407, -1677, 3388, -1685),
    (3411, -1662, 3398, -1664),
    (3412, -1646, 3399, -1646),
    (3411, -1630, 3397, -1630),
    (3405, -1605, 3389, -1607),
]
CATHEDRAL = [(3387, -1710, 3392, -1704), (3414, -1742, 3422, -1735)]


def canopy(create):
    glass = Piece("Galleria • crescent lights", 190, create)
    ribs = Piece("Galleria • arched trusses", 190, create)
    for sections in [ARCADE, CATHEDRAL]:
        prev = None
        for index, (x, z, u, v) in enumerate(sections):
            if index == 0:
                a, b, c, d = x, z, u, v
            count = max(1, ceil(max(hypot(x - a, z - b), hypot(u - c, v - d)) / 4.2))
            for i in range(1, count + 1):
                k = i / count
                p, q, s, t = [
                    j + (l - j) * k for j, l in zip((a, b, c, d), (x, z, u, v))
                ]

                def point(j, p=p, q=q, s=s, t=t):
                    w = j / 8
                    return (p + (s - p) * w, q + (t - q) * w, 83.1 + 4.2 * sin(pi * w))

                row = [point(j) for j in range(9)]
                for j in range(8):
                    ribs.beam(row[j], row[j + 1], 0.115)
                    if prev:
                        # Open centre lights let the sky show between ribs
                        # in the opaque city pass.
                        if j not in (3, 4):
                            glass.face(
                                [0x8DA8AD, 0x75949F, 0x9BB5BC][j % 3],
                                prev[j],
                                row[j],
                                row[j + 1],
                                prev[j + 1],
                            )
                        if j in (3, 4):
                            ribs.beam(prev[j], row[j + 1], 0.06)
                if prev:
                    for j in range(9):
                        ribs.beam(prev[j], row[j], 0.17 if j in (0, 8) else 0.08)
                for j in [0, 8]:
                    aa, bb, _h = row[j]
                    ribs.beam((aa, bb, 81.5), row[j], 0.16, DARK)
                prev = row
            a, b, c, d = x, z, u, v
    glass.finish()
    ribs.finish()


# Apartments and hotel wings traced on the 50 cm surface survey.
WINGS = [
    (
        190,
        "New Eidyn • Elder Street",
        96.1,
        [(3276, -1760), (3331, -1770), (3327, -1744), (3306, -1744), (3281, -1738)],
    ),
    (
        190,
        "New Eidyn • crescent",
        96.4,
        [
            (3336, -1744),
            (3341, -1764),
            (3366, -1756),
            (3381, -1748),
            (3399, -1732),
            (3386, -1717),
            (3366, -1731),
        ],
    ),
    (
        190,
        "New Eidyn • north court",
        93.4,
        [(3338, -1775), (3342, -1786), (3359, -1791), (3368, -1784), (3356, -1770)],
    ),
    (
        189,
        "New Eidyn • west terrace",
        95.8,
        [
            (3288, -1718),
            (3303, -1720),
            (3310, -1704),
            (3327, -1723),
            (3351, -1717),
            (3315, -1680),
            (3294, -1699),
        ],
    ),
    (
        204,
        "New Eidyn • square",
        96.1,
        [(3350, -1643), (3387, -1682), (3396, -1664), (3363, -1630)],
    ),
    (
        204,
        "New Eidyn • south terrace",
        95.6,
        [(3364, -1629), (3380, -1643), (3395, -1637), (3386, -1603), (3369, -1599)],
    ),
    (
        188,
        "Roomzzz • Leith Street",
        94,
        [(3413, -1667), (3434, -1670), (3432, -1623), (3410, -1611), (3415, -1636)],
    ),
    (
        188,
        "Everyman • cinema",
        94.8,
        [(3395, -1704), (3409, -1719), (3429, -1701), (3425, -1682), (3415, -1674)],
    ),
    (
        159,
        "John Lewis • upper floors",
        90.6,
        [
            (3412, -1722),
            (3434, -1747),
            (3467, -1739),
            (3460, -1686),
            (3430, -1691),
            (3435, -1703),
        ],
    ),
]


def wings(create):
    for part, name, top, ring in WINGS:
        body = Piece(name, part, create)
        trim = Piece(name + " • reveals", part, create)
        body.face(0x777875, *[(x, z, top) for x, z in ring])
        start = 81.7 if part == 159 else 82
        for k, (x, z) in enumerate(ring):
            u, v = ring[(k + 1) % len(ring)]
            length = hypot(u - x, v - z)

            def pt(s, y, o=0, x=x, z=z, u=u, v=v, length=length):
                return (
                    x + (u - x) * s + (v - z) * o / length,
                    z + (v - z) * s - (u - x) * o / length,
                    y,
                )

            def wall(s, t, y, h, d, color, body=body, pt=pt):
                body.face(
                    color, pt(s, y, d), pt(t, y, d), pt(t, y + h, d), pt(s, y + h, d)
                )

            wall(0, 1, start, top - start, 0, GLASS)
            levels = 3 if part == 159 else 4
            pitch = (top - start) / levels
            bays = round(length / (4.6 if part != 188 else 3.1))
            for j in range(levels):
                y = start + j * pitch
                wall(0, 1, y, 0.66, 0.06, DARK if j == levels - 1 else STONE)
                trim.beam(pt(0, y + 0.58, 0.15), pt(1, y + 0.58, 0.15), 0.14, 0xE3D5BF)
                if j == levels - 1 or part in [159, 188]:
                    continue
                for n in range(0, bays, 3):
                    a, b = n / bays, (n + 1) / bays
                    body.face(STONE, pt(a, y), pt(a, y, 0.94), pt(b, y, 0.94), pt(b, y))
                    wall(a, b, y, 0.88, 0.94, 0x7A979C)
                    trim.beam(pt(a, y + 0.9, 0.94), pt(b, y + 0.9, 0.94), 0.05, DARK)
            for i in range(bays):
                a = i / bays
                trim.beam(
                    pt(a, start, 0.18),
                    pt(a, top - pitch, 0.18),
                    0.35 if part != 159 else 0.52,
                    STONE,
                )
                trim.beam(
                    pt(a + 0.51 / bays, start, 0.045),
                    pt(a + 0.51 / bays, top, 0.045),
                    0.066,
                    DARK,
                )
                wall(a, a + 0.21 / bays, top - pitch, pitch, 0.13, 0x8E7966)
            trim.beam(pt(0, top), pt(1, top), 0.19, DARK)
        body.finish()
        trim.finish()


def build(create):
    ribbon(create)
    canopy(create)
    wings(create)
