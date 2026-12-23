import { castleCourt } from './castleCourt.ts';
import { castleRock } from './castleRock.ts';
import { beam } from './bridges.ts';
import { type Castle, type Station, crossSections, routes } from './castle.ts';
import {
  Batch,
  weatheredStoneStyle as masonryStyle,
  pavingStyle,
  settStyle,
  timberStyle,
  type V,
} from '../../shared/geometry.ts';

const rubble = 0x988877,
  ashlar = 0xc3ac89,
  coping = 0xd1bda0,
  iron = 0x353538,
  slate = 0x54565a;
const stone = 0xb29a77;

// Local coordinates are along the facade, up from the threshold, and
// outwards. The back of each arch is open as well as the front.
function facade(m: Batch, x: number, z: number, y: number, bearing: number) {
  m.anchor = y;
  const c = Math.cos(bearing),
    s = Math.sin(bearing);
  const p = (u: number, h: number, d: number): V => [x - s * u + c * d, y + h, z + c * u + s * d];
  function block(
    u: number,
    h: number,
    d: number,
    w: number,
    height: number,
    depth: number,
    col = stone,
    style = masonryStyle,
  ) {
    const [a, b, f] = p(u, h, d);
    m.box(a, b, f, w, height, depth, col, bearing + Math.PI / 2, style);
    if (h > 0)
      m.quad(
        p(u - w / 2, h, d - depth / 2),
        p(u + w / 2, h, d - depth / 2),
        p(u + w / 2, h, d + depth / 2),
        p(u - w / 2, h, d + depth / 2),
        0x675945,
      );
  }
  function parapet(l: number, r: number, h: number, d: number, battlements = true) {
    const w = r - l,
      mid = (r + l) / 2,
      count = Math.ceil(w / 1.45);
    for (let i = 0; i < count * 2; i++) {
      const u = l + (w * (i + 0.5)) / (count * 2);
      block(u, h - 1.05, d + 0.14, 0.38, 0.42, 0.38, rubble, 0);
      block(u, h - 0.65, d + 0.28, 0.47, 0.4, 0.62, stone, 0);
    }
    block(mid, h - 0.25, d + 0.3, w, 0.26, 0.95, ashlar, 0);
    block(mid, h, d + 0.3, w, 0.79, 0.9);
    block(mid, h + 0.79, d + 0.3, w, 0.14, 1, coping, 0);
    if (battlements)
      for (let i = 0; i < count; i++) {
        const u = l + (w * (i + 0.5)) / count;
        block(u, h + 0.93, d + 0.3, 0.82, 0.75, 0.85);
        block(u, h + 1.68, d + 0.3, 0.89, 0.11, 0.97, coping, 0);
      }
  }
  function turret(u: number, h: number, d: number, r: number) {
    const [a, b, f] = p(u, h, d);
    for (let i = 0; i < 4; i++)
      m.tower(a, b + i * 0.34, f, r * (0.35 + 0.16 * i), r * (0.52 + 0.16 * i), 0.35, ashlar, 16);
    m.tower(a, b + 1.36, f, r, r, 2.42, stone, 16);
    m.tower(a, b + 3.78, f, r, r + 0.12, 0.16, coping, 16);
    for (let j = 0; j < 8; j++) {
      const angle = (j * Math.PI) / 4;
      m.box(
        a + (r - 0.2) * Math.cos(angle),
        b + 3.94,
        f + (r - 0.2) * Math.sin(angle),
        0.45,
        0.67,
        0.56,
        ashlar,
        angle,
      );
    }
  }
  function gable(l: number, r: number, back: number, front: number, h: number, rise: number) {
    const mid = (back + front) / 2;
    for (const u of [l, r])
      m.tri(p(u, h, back), p(u, h, front), p(u, h + rise, mid), stone, masonryStyle);
    for (const d of [back, front])
      m.quad(p(l, h, d), p(r, h, d), p(r, h + rise, mid), p(l, h + rise, mid), slate);
    beam(m, p(l, h + rise, mid), p(r, h + rise, mid), 0.18, 0x888177);
  }
  return { p, block, parapet, turret, gable };
}

type Front = ReturnType<typeof facade>;
function vault(
  m: Batch,
  { p, block }: Front,
  r: number,
  spring: number,
  rise: number,
  depth: number,
  top: number,
  left: number,
  right: number,
  detail: boolean,
) {
  const count = detail ? 23 : 11;
  const arc = (i: number, d: number, extra = 0): V => {
    const a = (Math.PI * i) / count;
    return p((r + extra) * Math.cos(a), spring + (rise + extra) * Math.sin(a), d);
  };
  for (const side of [-1, 1]) {
    const end = side < 0 ? left : right;
    block((end + side * r) / 2, -9, -depth / 2, Math.abs(end) - r, top + 9, depth);
    m.quad(
      p(side * (r - 0.012), 0, 0),
      p(side * (r - 0.012), 0, -depth),
      p(side * (r - 0.012), spring, -depth),
      p(side * (r - 0.012), spring, 0),
      0x726451,
      masonryStyle,
    );
  }
  for (let i = 0; i < count; i++) {
    m.quad(arc(i, 0), arc(i + 1, 0), arc(i + 1, -depth), arc(i, -depth), 0x635846, masonryStyle);
    for (const d of [0, -depth]) {
      const a = arc(i, d),
        b = arc(i + 1, d);
      m.quad(a, b, [b[0], m.anchor + top, b[2]], [a[0], m.anchor + top, a[2]], stone, masonryStyle);
    }
  }
  m.quad(p(-r, top, 0), p(r, top, 0), p(r, top, -depth), p(-r, top, -depth), rubble);
  // Projecting voussoirs, keystone, impost bands and intermediate ribs.
  for (const d of depth > 4 && detail
    ? [0.02, -depth / 3, (-2 * depth) / 3, -depth - 0.02]
    : [0.02, -depth - 0.02]) {
    const face = d > 0 || d < -depth;
    const offset = d > 0 ? 0.2 : -0.2;
    const size = face ? 0.45 : 0.05;
    for (let i = 0; i < count; i++) {
      const key = i === (count - 1) / 2;
      const out = size + (face && key ? 0.18 : 0);
      const col = face ? (key ? 0xe3ca9e : i % 2 ? ashlar : coping) : 0x938068;
      const a = arc(i, d + offset, -0.085),
        b = arc(i + 1, d + offset, -0.085);
      m.quad(a, b, arc(i + 1, d + offset, out), arc(i, d + offset, out), col);
      m.quad(a, b, arc(i + 1, d, -0.085), arc(i, d, -0.085), rubble);
      m.quad(
        arc(i, d, out),
        arc(i + 1, d, out),
        arc(i + 1, d + offset, out),
        arc(i, d + offset, out),
        rubble,
      );
    }
    for (const s of [-1, 1]) {
      block(
        s * (r + size / 2 - 0.05),
        -0.18,
        d + offset / 2,
        size + 0.09,
        spring + 0.18,
        0.27,
        face ? ashlar : rubble,
      );
      block(
        s * (r + size / 2 - 0.05),
        spring - 0.16,
        d + offset / 2,
        size + 0.23,
        0.21,
        0.43,
        coping,
        0,
      );
    }
  }
}

function crest(m: Batch, { p, block }: Front, h: number) {
  block(0, h, 0.14, 2.25, 1.56, 0.33, ashlar, 0);
  block(0, h + 0.14, 0.33, 1.96, 1.28, 0.1, 0x75644f, 0);
  block(0, h + 0.58, 0.42, 0.86, 0.66, 0.12, 0xb54432, 0);
  m.tri(p(-0.43, h + 0.6, 0.49), p(0.43, h + 0.6, 0.49), p(0, h + 0.24, 0.49), 0xb54432);
  for (const side of [-1, 1]) {
    block(side * 1.02, h, 0.36, 0.2, 1.56, 0.26, coping, 0);
    beam(m, p(side * 1.27, h + 1.59, 0.3), p(0, h + 2.1, 0.3), 0.21, coping);
    beam(m, p(side * 0.28, h + 1.1, 0.52), p(-side * 0.23, h + 0.65, 0.52), 0.105, 0xdfb353);
  }
}

function gatehouse(m: Batch, road: Station[], detail: boolean) {
  const [x, z, y] = road[1]!,
    [a, b] = road[2]!;
  const depth = Math.hypot(a - x, b - z);
  const f = facade(m, x, z, y, Math.atan2(z - b, x - a));
  const { p, block, parapet, turret, gable } = f;
  vault(m, f, 1.95, 3, 1.95, depth, 9.6, -6.4, 6.4, detail);
  block(-10.1, -9, -depth / 2, 7.4, 15.3, depth);
  block(13.25, -9, -depth / 2, 13.7, 15.3, depth);
  parapet(-13.8, -6.4, 6.3, 0);
  parapet(6.4, 20.1, 6.3, 0);
  parapet(-6.4, 6.4, 9.6, 0);
  gable(-5.6, 5.6, -depth, -0.7, 9.6, 4);
  // Raised central panel and corbelled circular corner turrets.
  block(0, 9.5, -0.3, 5, 3.2, 1.4);
  parapet(-2.5, 2.5, 12.7, 0.4);
  for (const s of [-1, 1]) {
    turret(6 * s, 7.7, 0.18, 1.18);
    if (!detail) continue;
    const u = s * 4.03;
    block(u, 1.32, 0.1, 1.72, 3.76, 0.25, ashlar);
    block(u, 1.62, 0.25, 1.32, 3.12, 0.09, 0x4c453c, 0);
    for (let i = 0; i < 4; i++)
      block(u, 4.8 + i * 0.24, 0.35, 1.88 - 0.4 * i, 0.24, 1.02 - 0.17 * i, coping, 0);
    block(u, 1.25, 0.3, 1.95, 0.33, 1.14, coping, 0);
    // Stylised bronzes in the two canopied recesses.
    const [tx, ty, tz] = p(u, 1.58, 0.5);
    m.tower(tx, ty, tz, 0.47, 0.28, 1.9, 0x475246);
    m.tower(tx, ty + 1.9, tz, 0.27, 0.19, 0.47, 0x545949);
    beam(m, p(u - 0.32, 1.69, 0.74), p(u + 0.28, 3.3, 0.74), 0.085, 0x31382c);
    for (const d of [2, 4, 6, 8]) block(s * 1.91, 1.37, -d, 0.12, 1, 0.95, 0x887862, 0);
    for (const d of [2, 3, 4, 5, 6, 7, 8])
      block(s * d, 4.6, -depth - 0.04, 0.34, 0.93, 0.1, iron, 0);
  }
  crest(m, f, 5.97);
  block(0, 5.43, 0.13, 5.6, 0.54, 0.38, coping, 0);
  block(0, 5.56, 0.34, 5.16, 0.25, 0.06, 0x655340, 0);
  block(0, 6.13, -depth - 0.43, 2.65, 3.5, 1.1);
  for (const u of [-0.8, 0, 0.8]) block(u, 6.76, -depth - 1.01, 0.55, 1.77, 0.08, iron, 0);
}

function argyle(m: Batch, road: Station[], i: number, detail: boolean) {
  const [x, z, y] = road[i]!,
    [a, b] = road[i + 1]!;
  const depth = Math.hypot(x - a, z - b);
  const f = facade(m, x, z, y, Math.atan2(z - b, x - a));
  const { block, parapet, turret, gable } = f;
  vault(m, f, 1.8, 3.04, 1.24, depth, 13.9, -9.2, 4.35, detail);
  parapet(-9.2, 4.35, 13.9, 0, false);
  gable(-9.2, 4.35, -depth, 0, 13.9, 4.7);
  turret(-8.55, 10.9, 0.26, 1.17);
  turret(-8.55, 10.9, -depth + 0.15, 1.17);
  crest(m, f, 6.39);
  block(0, 5.94, 0.19, 6.5, 0.34, 0.48, coping, 0);
  for (const s of [-1, 1]) {
    block(s * 2.72, -0.4, 0.18, 0.46, 6.38, 0.44, ashlar);
    for (const h of [0.26, 3.1, 5.66]) block(s * 2.72, h, 0.27, 0.71, 0.28, 0.64, coping, 0);
    if (!detail) continue;
    block(s * 1.63, 0.1, -1.25, 0.13, 2.92, 2.22, 0x593f2d, 0);
    for (const h of [0.46, 1.51, 2.56]) block(s * 1.55, h, -1.25, 0.08, 0.13, 2.2, iron, 0);
  }
  if (detail) {
    for (let j = -6; j <= 6; j++) block(j * 0.23, 3.19, -2.52, 0.07, 1.12, 0.08, iron, 0);
    for (const h of [3.42, 3.81]) block(0, h, -2.52, 3.2, 0.08, 0.08, iron, 0);
    for (const u of [-6, -3.6, -1.2, 1.2, 3.5]) block(u, 10, 0.02, 0.33, 1.23, 0.08, iron, 0);
  }
}

function pathMesh(m: Batch, path: Station[], stairs: boolean, road: boolean, detail: boolean) {
  m.followElevation = true;
  const sections = crossSections(path);
  let along = 0;
  for (let i = 1; i < path.length; i++) {
    const a = sections[i - 1]!,
      b = sections[i]!;
    const [x, z, y, r] = path[i - 1]!,
      [u, v, h] = path[i]!;
    const length = Math.hypot(x - u, z - v);
    const bridge = road && i === 1,
      step = stairs && i > 2 && h > y + 0.1;
    const floor = step ? h : y;
    if (step) m.quad(a(-1), a(1), a(1, h), a(-1, h), 0x756958);
    m.quad(
      a(-1, floor),
      b(-1),
      b(1),
      a(1, floor),
      bridge ? 0x98734f : road ? 0x857865 : 0xb7a997,
      bridge ? timberStyle : road ? settStyle : pavingStyle,
      length,
      2 * r,
      0,
      along,
    );
    along += length;
    for (const s of [-1, 1]) {
      const depth = bridge ? 0.4 : 1;
      m.quad(a(s, floor - depth), b(s, h - depth), b(s), a(s, floor), bridge ? 0x534435 : rubble);
      if (bridge) {
        beam(m, a(s, y + 0.97), b(s, h + 0.97), 0.12, iron);
        beam(m, a(s, y + 0.45), b(s, h + 0.45), 0.07, iron);
        beam(m, a(s, y + 0.055), b(s, h + 0.055), 0.16, iron);
        const count = detail ? 64 : 12;
        for (let j = 0; j < count; j++) {
          const t = j / count,
            p = a(s),
            q = b(s);
          m.box(
            p[0] + (q[0] - p[0]) * t,
            y + (h - y) * t,
            p[2] + (q[2] - p[2]) * t,
            0.07,
            1,
            0.07,
            iron,
          );
        }
      } else if (stairs && i > 2 && i < path.length - 1) {
        const wall = s < 0 ? 1.12 : 1.8;
        m.quad(a(s, y - 1), b(s, h - 1), b(s, h + wall), a(s, y + wall), rubble, masonryStyle);
        beam(m, a(s, y + wall), b(s, h + wall), 0.26, ashlar);
        if (detail) beam(m, a(s * 0.87, y + 0.89), b(s * 0.87, h + 0.89), 0.055, iron);
      } else if (road && detail) {
        m.quad(a(s), b(s), b(s * 0.9, h + 0.018), a(s * 0.9, y + 0.018), 0xb9ad99, pavingStyle);
      }
    }
    if (bridge) {
      // Masonry abutment to the Esplanade and the cheeks of the dry ditch.
      const angle = Math.atan2(z - v, x - u);
      m.box(x, y - 8, z, 1.35, 7.95, 6, rubble, angle, masonryStyle);
      for (const sign of [-1, 1]) {
        const [px, , pz] = a(sign * 3.65);
        m.box(px, y - 8, pz, 1.24, 8.8, 11.6, rubble, angle, masonryStyle);
        m.box(px, y + 0.8, pz, 1.34, 0.2, 11.6, ashlar, angle);
        const [sx, , sz] = a(sign * 2.22);
        m.box(sx, y - 0.25, sz, 0.57, 1.48, 0.57, stone, angle, masonryStyle);
      }
      m.quad(a(-1, y - 0.4), a(1, y - 0.4), b(1, h - 0.4), b(-1, h - 0.4), 0x544637);
      for (const s of [-1, 1]) beam(m, a(s * 0.76, y - 0.45), b(s * 0.76, h - 0.45), 0.32, iron);
    }
  }
  m.followElevation = false;
}

// Surveyed breaks in slope on the Forewall and the curved Half Moon
// Battery. Four receding stages with projecting string courses.
function battery(m: Batch, detail: boolean) {
  const wall = [
    [2673, -1012],
    [2684, -1002],
    [2696, -991],
    [2706, -985.5],
    [2715.4, -978.5],
    [2718.4, -975.1],
    [2723.2, -968],
    [2725.8, -960.6],
    [2725.5, -955.5],
    [2722, -947.6],
    [2710, -945],
  ] as const;
  m.anchor = 132;
  const point = (i: number, h: number, out: number): V => {
    const [x, z] = wall[i]!,
      a = wall[Math.max(0, i - 1)]!,
      b = wall[Math.min(wall.length - 1, i + 1)]!;
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
    return [x + out * Math.sin(angle), h, z - out * Math.cos(angle)];
  };
  for (let i = 1; i < wall.length; i++) {
    const strip = (y: number, o: number, h: number, f: number, col: number) =>
      m.quad(
        point(i - 1, y, o),
        point(i, y, o),
        point(i, h, f),
        point(i - 1, h, f),
        col,
        masonryStyle,
      );
    for (let k = 0; k < 4; k++) {
      const h = 116.1 + 4.8 * k,
        d = 1.15 - k * 0.38;
      strip(k === 0 ? 96 : h - 4.6, d + 0.38, h, d, rubble);
      strip(h, d + 0.14, h + 0.21, d + 0.14, ashlar);
      strip(h + 0.21, d + 0.14, h + 0.21, d - 0.38, coping);
    }
    strip(130.7, 0, 135.32, 0, 0x907d69);
    strip(130.7, -1.45, 135.32, -1.45, rubble);
    strip(135.32, 0.09, 135.55, 0.09, ashlar);
    strip(135.55, 0.09, 135.55, -1.54, coping);
    if (detail) {
      const [x, z] = wall[i - 1]!,
        [u, v] = wall[i]!;
      const n = Math.max(1, Math.round(Math.hypot(u - x, v - z) / 5));
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const { p, block } = facade(
          m,
          x + (u - x) * t,
          z + (v - z) * t,
          132,
          Math.atan2(z - v, x - u) + Math.PI / 2,
        );
        block(0, 1.24, 0.035, 1.34, 0.78, 0.08, iron, 0);
        for (let k = 0; k < 9; k++) {
          const arc = (l: number, r: number) =>
            p(Math.cos((l * Math.PI) / 9) * r, 2 + Math.sin((l * Math.PI) / 9) * r * 0.54, 0.09);
          m.tri(p(0, 2, 0.09), arc(k, 0.67), arc(k + 1, 0.67), iron);
          m.quad(
            arc(k, 0.67),
            arc(k + 1, 0.67),
            arc(k + 1, 0.9),
            arc(k, 0.9),
            k % 2 ? stone : ashlar,
          );
        }
        beam(m, p(0, 1.62, 0), p(0, 1.77, 1.32), 0.26, 0x373735);
      }
    }
  }
}

function palace(m: Batch, detail: boolean) {
  const { block, p, parapet, gable } = facade(m, 2710, -937, 130.6, -0.105);
  block(0, -34, -10.65, 37.8, 46.3, 21.3, rubble);
  gable(-18.9, 18.9, -21.3, -10.65, 12.3, 3.1);
  gable(-18.9, 18.9, -10.65, 0, 12.3, 3.1);
  for (const d of [-16, -5.3])
    for (const u of [-14, -2, 12]) {
      block(u, 14, d, 1.67, 3.4, 1.14, rubble);
      block(u, 17.4, d, 1.88, 0.29, 1.36, ashlar, 0);
    }
  parapet(-18.9, 18.9, 11.93, 0);
  block(0, 1.69, 0.12, 37.9, 0.26, 0.47, ashlar, 0);
  // Two projecting oriels and one on a polygonal stem.
  for (const u of [-11.01, 0, 11.01]) {
    const [x, y, z] = p(u, 0, 0.08);
    if (!u) m.tower(x, y - 13, z, 1.12, 0.92, 15.43, rubble, 8);
    for (let i = 0; i < 4; i++)
      m.tower(x, y + 1.82 + i * 0.27, z, 0.51 + i * 0.2, 0.77 + i * 0.2, 0.28, ashlar, 8);
    m.tower(x, y + 2.9, z, 1.36, 1.36, 3.29, stone, 8);
    m.tower(x, y + 6.19, z, 1.54, 1.54, 0.22, ashlar, 8);
    for (const t of [-0.5, 0, 0.5])
      block(u + t, 3.37, 1.38 - Math.abs(t) * 0.32, 0.36, 2.03, 0.15, iron, 0);
  }
  for (const u of [-17.9, 16.8]) {
    for (let i = 0; i < 5; i++)
      block(u, 8.7 + i * 0.52, 0.25, 1.5 + i * 0.49, 0.55, 1.38 + i * 0.47, ashlar);
    block(u, 11.3, 0.25, 3.45, 3.48, 3.43);
    block(u, 12.06, 2, 0.72, 1.86, 0.12, iron, 0);
    const [x, y, z] = p(u, 14.78, 0.25);
    m.tower(x, y, z, 2.42, 0.95, 1.27, slate, 4);
    m.tower(x, y + 1.27, z, 0.95, 0.62, 1.25, slate, 8);
    m.tower(x, y + 2.52, z, 0.62, 0, 2.23, slate, 8);
  }
  // Tall stair tower on the Crown Square elevation.
  const [x, y, z] = p(-7.8, 0, -21.4);
  m.tower(x, y - 3, z, 2.81, 2.81, 24.2, rubble, 8);
  for (let j = 0; j < 6; j++) {
    m.tower(x, y + 3.42 * (j + 1), z, 2.95, 2.95, 0.24, ashlar, 8);
    block(-7.8, 0.64 + 3.42 * j, -24.2, 0.97, 1.98, 0.16, iron, 0);
  }
  for (let j = 0; j < 12; j++) {
    const t = (j * Math.PI) / 6;
    m.box(x + 2.44 * Math.cos(t), y + 21.2, z + 2.44 * Math.sin(t), 0.55, 1, 0.9, ashlar, t);
  }
  if (detail)
    for (const d of [0, -21.3]) {
      const s = d === 0 ? 1 : -1;
      for (let i = -4; i <= 4; i++)
        for (const h of [-7, -2, 3, 8]) {
          if (d === 0 && h === 3 && i % 3 === 0) continue;
          const u = i * 3.67;
          block(u, h, d + s * 0.05, 1.55, 2.58, 0.14, ashlar, 0);
          block(u, h + 0.15, d + s * 0.14, 1.22, 2.25, 0.12, 0x353838, 0);
          block(u, h + 0.14, d + s * 0.22, 0.11, 2.3, 0.06, ashlar, 0);
          block(u, h + 1.49, d + s * 0.22, 1.25, 0.13, 0.06, ashlar, 0);
        }
    }
}

export function castleMesh(m: Batch, c: Castle, detail: boolean) {
  castleRock(m, detail);
  castleCourt(m, detail);
  for (const path of routes(c)) pathMesh(m, path, path === c.stairs, path === c.road, detail);
  // Retaining wall on the uphill side of the approach (way 305011959).
  m.followElevation = true;
  for (let i = 5; i <= c.portcullis; i++) {
    const start = c.road[i - 1]!,
      end = c.road[i]!;
    const point = ([x, z, y]: Station, h: number): V => [
      x - (x > 2715 ? 2.36 : 1.44),
      y + h,
      z + 2.22,
    ];
    m.quad(
      point(start, -1),
      point(end, -1),
      point(end, 2.2),
      point(start, 2.2),
      rubble,
      masonryStyle,
    );
    beam(m, point(start, 2.2), point(end, 2.2), 0.32, ashlar);
  }
  m.followElevation = false;
  gatehouse(m, c.road, detail);
  argyle(m, c.road, c.portcullis, detail);
  const [x, z, y, lintel] = c.foog;
  const f = facade(m, x - 0.31, z + 0.45, y, 2.18);
  vault(m, f, 1.72, 2.52, 1.72, 1.15, lintel - y, -6.7, 3.6, detail);
  f.block(-1.55, lintel - y, -0.56, 10.5, 0.23, 1.44, coping, 0);
  for (const u of [-5.65, -4.3, -3.05, 2.68]) f.block(u, 1.82, 0.04, 0.16, 0.78, 0.1, iron, 0);
  battery(m, detail);
  palace(m, detail);
  const chapel = facade(m, 2651.55, -999.4, 131.9, 1.47);
  chapel.block(0, -2, -2.28, 9.22, 6.83, 4.56, ashlar);
  chapel.gable(-4.61, 4.61, -4.56, 0, 4.83, 3.43);
  for (const u of [-3.35, 0.15, 3.05]) chapel.block(u, 1.64, 0.05, 0.44, 1.48, 0.12, iron, 0);
  m.tower(2655.1, 131.45, -1002.16, 2.24, 2.24, 4.45, ashlar, 16);
  m.tower(2655.1, 135.9, -1002.16, 2.24, 0.27, 1.52, slate, 16);
}
