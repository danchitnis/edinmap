import {
  type Batch,
  type V,
  masonryStyle,
  pavingStyle,
  underpassStyle,
  timberStyle,
} from '../../shared/geometry.ts';
import { crossings, terrace, regent } from './oldTown.ts';

// Each portal joins two independent streets. The deck and lower pavement
// follow their own grades. The vault and stone courses are illustrative.
export function arches(m: Batch, detail: boolean, portals = crossings) {
  m.followElevation = true;
  for (const c of portals) {
    const { width: w, span: s, length: l } = c;
    const p = (u: number, v: number, y: number): V => [
      c.x + c.cos * u - c.sin * v,
      y,
      c.z + c.sin * u + c.cos * v,
    ];
    const road = (u: number, v: number, dy = 0) => p(u, v, c.lower(u) + dy);
    const deck = (u: number, v: number, dy = 0) => p(u, v, c.upper(v) + dy);
    const face = (a: V, b: V, d: V, e: V, color: number, style = 0) =>
      m.quad(a, b, d, e, color, style);
    const curb = c.curb;
    const asphalt = 0x51555a,
      flag = 0xb6aea0;
    // Overlap the edge of the cut slightly, including at coarse terrain LOD.
    const end = l + 0.35,
      rim = s + 0.45;
    m.quad(
      road(-end, -curb),
      road(end, -curb),
      road(end, curb),
      road(-end, curb),
      asphalt,
      underpassStyle,
      2 * end,
      1,
      -1,
      -end,
    );
    face(
      deck(-c.carriage, -rim),
      deck(c.carriage, -rim),
      deck(c.carriage, rim),
      deck(-c.carriage, rim),
      0x3e4146,
    );
    for (const side of [-1, 1]) {
      const join = side * end;
      face(road(join, -s, -1), road(join, s, -1), road(join, s), road(join, -s), 0x464749);
      const edge = side * w,
        inside = side * c.carriage,
        wall = side * s,
        gutter = side * curb;
      face(
        road(-end, gutter, 0.1),
        road(end, gutter, 0.1),
        road(end, wall, 0.1),
        road(-end, wall, 0.1),
        flag,
        pavingStyle,
      );
      face(
        road(-end, gutter),
        road(end, gutter),
        road(end, gutter, 0.1),
        road(-end, gutter, 0.1),
        0x8b8277,
      );
      face(
        deck(inside, -rim, 0.1),
        deck(edge, -rim, 0.1),
        deck(edge, rim, 0.1),
        deck(inside, rim, 0.1),
        flag,
        pavingStyle,
      );
      face(
        deck(inside, -rim),
        deck(inside, -rim, 0.1),
        deck(inside, rim, 0.1),
        deck(inside, rim),
        0x978e81,
      );
      for (const d of [0.12, 0.33]) {
        const t = inside - side * d;
        face(
          deck(t, -rim, 0.014),
          deck(t + side * 0.095, -rim, 0.014),
          deck(t + side * 0.095, rim, 0.014),
          deck(t, rim, 0.014),
          0xd5b954,
        );
      }
      // Retaining walls at the two sides of the cut. Recess the outer ends
      // into the terrain so no holes are exposed looking towards the pavement.
      face(
        road(-w, wall, -0.5),
        road(w, wall, -0.5),
        deck(w, wall),
        deck(-w, wall),
        0x847567,
        masonryStyle,
      );
      for (const approach of [-1, 1]) {
        const a = approach * end,
          b = approach * w;
        face(
          road(a, wall, -1),
          road(b, wall, -1),
          deck(b, wall),
          road(a, wall, 0.15),
          0x958571,
          masonryStyle,
        );
      }
    }
    // Barrel vault with an outer ring of wedge-shaped stones.
    const n = detail ? 32 : 16;
    const spring =
      c === regent
        ? c.upper(0) - s - 1.6
        : c.lower(0) + Math.max(3.5, (c.upper(0) - c.lower(0)) * 0.43);
    const rise = c === regent ? s : Math.min(s * 0.87, c.upper(0) - spring - 1.35);
    const arc = (i: number, u: number, offset = 0) => {
      const t = (Math.PI * i) / n;
      return p(u, (s + offset) * Math.cos(t), spring + (rise + offset) * Math.sin(t));
    };
    for (let i = 0; i < n; i++) {
      face(arc(i, -w), arc(i, w), arc(i + 1, w), arc(i + 1, -w), 0x766b5c, masonryStyle);
      for (const side of [-1, 1]) {
        const u = side * w;
        face(
          arc(i, u),
          arc(i + 1, u),
          deck(u, s * Math.cos(((i + 1) * Math.PI) / n)),
          deck(u, s * Math.cos((i * Math.PI) / n)),
          0x9f8e77,
          masonryStyle,
        );
        const outer = side * (w + 0.09);
        face(
          arc(i, outer),
          arc(i + 1, outer),
          arc(i + 1, outer, 0.54),
          arc(i, outer, 0.54),
          i % 2 ? 0xb8a990 : 0xc5b69f,
        );
      }
    }
    m.followElevation = false;
    for (const side of [-1, 1]) {
      const mid = deck(side * (w - 0.14), 0);
      m.anchor = mid[1];
      const angle = Math.atan2(c.sin, c.cos);
      m.box(mid[0], mid[1] - 0.25, mid[2], 0.5, 1.38, 2 * rim, 0x978978, angle);
      m.box(mid[0], mid[1] + 1.09, mid[2], 0.64, 0.16, 2 * rim, 0xc5b6a3, angle);
    }
    m.followElevation = true;
  }
  m.followElevation = false;
}

// Mitred joints keep the bends in the raised footway closed. The parapet
// follows its street-facing side. Leave openings through the covered parts.
function strip(terrace: readonly (readonly [number, number, number])[]) {
  return terrace.map(([x, z, y], i) => {
    const direction = (j: number) => {
      const [a, b] = terrace[j]!,
        [u, v] = terrace[j + 1]!;
      const length = Math.hypot(u - a, v - b);
      return [-(v - b) / length, (u - a) / length] as const;
    };
    const [a, b] = direction(Math.max(0, i - 1)),
      [u, v] = direction(Math.min(i, terrace.length - 2));
    const k = 1 / Math.max(0.5, 1 + a * u + b * v);
    return (d: number, h = 0): V => [x + d * (a + u) * k, y + h, z + d * (b + v) * k];
  });
}
export function boardwalk(m: Batch, path: V[]) {
  const points = strip(path);
  m.followElevation = true;
  let start = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      u = a(0),
      v = b(0);
    const len = Math.hypot(v[0] - u[0], v[2] - u[2]);
    m.quad(a(-0.9), b(-0.9), b(0.9), a(0.9), 0x987354, timberStyle, len, 1.8, 0, start);
    for (const d of [-0.9, 0.9]) m.quad(a(d, -1.5), b(d, -1.5), b(d), a(d), 0x69523d);
    start += len;
  }
  for (const p of [points[0]!, points[points.length - 1]!])
    m.quad(p(-0.9, -1.5), p(0.9, -1.5), p(0.9), p(-0.9), 0x69523d);
  m.followElevation = false;
}

export function terraceWalk(m: Batch, detail: boolean) {
  const points = strip(terrace);
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      covered = i === 9 || i >= 16;
    m.followElevation = true;
    m.quad(a(-1.35), a(1.35), b(1.35), b(-1.35), 0xbeb2a2, pavingStyle);
    if (covered) {
      m.followElevation = false;
      continue;
    }
    for (const side of [-1, 1]) {
      const offset = 1.35 * side;
      m.quad(a(offset, -15), b(offset, -15), b(offset), a(offset), 0xa9977e, masonryStyle);
    }
    m.followElevation = false;
    const start = a(1.28),
      end = b(1.28);
    const angle = Math.atan2(end[2] - start[2], end[0] - start[0]);
    const len = Math.hypot(end[2] - start[2], end[0] - start[0]);
    m.anchor = (start[1] + end[1]) / 2;
    const x = (start[0] + end[0]) / 2,
      z = (start[2] + end[2]) / 2;
    m.box(x, m.anchor - 0.18, z, len + 0.1, 0.37, 0.38, 0x88765e, angle);
    if (detail) {
      m.box(x, m.anchor + 0.96, z, len + 0.12, 0.075, 0.085, 0x343738, angle);
      const n = Math.ceil(len / 0.65);
      for (let j = 0; j < n; j++)
        m.box(
          start[0] + ((end[0] - start[0]) * j) / n,
          m.anchor + 0.14,
          start[2] + ((end[2] - start[2]) * j) / n,
          0.054,
          0.83,
          0.054,
          0x393937,
          angle,
        );
    }
  }
}

// Street-facing edges of the two narrow OSM shop footprints, with DTM
// samples along the kerb. The bays and paintwork are procedural.
const shops: V[][] = [
  [
    [2993, 76.1, -961.5],
    [2994.9, 76.6, -968.1],
    [2997.7, 76.9, -971.1],
    [3001.3, 77.2, -973.6],
    [3019.8, 78.8, -984],
    [3033.7, 79.9, -991.2],
    [3044.2, 80.6, -996.3],
    [3051.5, 81.1, -998.9],
  ],
  [
    [3063.4, 81.9, -1002.5],
    [3069.7, 82.2, -1003.8],
    [3078.4, 82.7, -1004.5],
    [3086, 83.3, -1004.3],
    [3090, 83.6, -1004],
    [3100, 84.1, -1002.1],
    [3105.1, 84.5, -1000.3],
  ],
];
const paints = [0x26464b, 0xaa503f, 0x256563, 0xab6c48, 0x832937, 0x264559, 0xba8658, 0x316762];
export function shopfronts(m: Batch, detail: boolean) {
  let index = 0;
  for (const row of shops)
    for (let i = 1; i < row.length; i++) {
      const [x, y, z] = row[i - 1]!,
        [u, h, v] = row[i]!;
      const angle = Math.atan2(v - z, u - x),
        cs = Math.cos(angle),
        sn = Math.sin(angle);
      const len = Math.hypot(v - z, u - x),
        n = Math.max(1, Math.round(len / 5)),
        w = len / n;
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const cx = x + (u - x) * t,
          cz = z + (v - z) * t,
          ground = y + (h - y) * t;
        const col = paints[index++ % paints.length]!;
        m.anchor = ground;
        const box = (
          offset: number,
          bottom: number,
          width: number,
          height: number,
          depth: number,
          colour: number,
        ) => {
          m.box(
            cx + cs * offset - (sn * depth) / 2,
            ground + bottom,
            cz + sn * offset + (cs * depth) / 2,
            width,
            height,
            depth,
            colour,
            angle,
          );
        };
        const top = Math.min(3.95, 86.75 - ground);
        box(0, -0.9, w, top + 0.9, 0.2, col);
        box(0, top - 0.13, w + 0.04, 0.15, 0.39, 0x453f36);
        box(0, top - 0.58, w, 0.07, 0.27, 0xcda46b);
        const door = -w * 0.32;
        box(door, -0.28, 1.04, top - 0.42, 0.26, 0x292e2c);
        box(door, 0.74, 0.8, top - 1.56, 0.28, 0x57727a);
        const pane = w - 1.85;
        box(0.63, 0.38, pane, top - 1.1, 0.24, 0x3e505d);
        box(0.63, 0.27, pane + 0.15, 0.14, 0.35, 0xc1b299);
        if (detail) {
          for (const off of [-0.25, 0, 0.25])
            box(0.63 + off * pane, 0.38, 0.055, top - 1.05, 0.29, col);
          box(0.63, top - 1.22, pane, 0.07, 0.29, col);
          box(door + 0.3, 0.85, 0.05, 0.24, 0.36, 0xe1bf75);
        }
        if (ground < 80.5) {
          for (const off of [-w * 0.23, w * 0.23]) {
            box(off, 4.44, 1.14, 1.69, 0.19, 0x384447);
            box(off, 4.36, 1.36, 0.12, 0.28, 0xccbd9e);
            box(off, 5.2, 1.14, 0.07, 0.23, 0xd9cbb1);
            box(off, 4.44, 0.06, 1.69, 0.23, 0xd9cbb1);
          }
        }
      }
    }
}
