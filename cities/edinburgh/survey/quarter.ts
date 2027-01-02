import { blenderMeshes } from './blenderMeshes.ts';
import exportsByPart from './quarter.json' with { type: 'json' };
// St James Quarter. OS grid metres, with roof levels in metres above datum.
// The podiums follow the same six outlines as the street collision model.
// Setbacks and roof sections are traced from the local surface raster.
import { ShapeUtils, Vector2 } from 'three';
import { type Batch, type V, flatRoofStyle, masonryStyle } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { local } from './frame.ts';
import { letters } from './architecture.ts';

const parts = new Map([
  [159, 687800498],
  [188, 1525307852],
  [189, 1525307854],
  [190, 1525307856],
  [192, 1708873394],
  [204, 2574644776],
]);
export function quarterPart(b: Building, id: number, part: number) {
  return id === 385 && parts.get(part) === b[0] && !b[5];
}
const brass = 0xb28a5d,
  carbon = 0x292e32,
  stone = 0xd2bda0,
  chalk = 0xe6d9bf,
  steel = 0xb5c1c1,
  shadow = 0x50423c,
  pane = 0x405968,
  pool = 0x64818c;
type Point = [number, number];
type Frame = ReturnType<typeof local>;
const tau = Math.PI * 2;

// An oval with a broader shoulder on the square side. The floor plates
// stay horizontal while a single strip winds independently across them.
function hotel(m: Batch, detail: boolean) {
  const shell = local(m, 3356.5, 0, -1682.1, -0.78);
  const steps = detail ? 80 : 40;
  function at(turn: number, y: number, offset: number): V {
    const a = tau * turn,
      r = 1 - Math.max(0, y - 98) * 0.018;
    return shell.p((22 * r + offset) * Math.cos(a), y, (16.3 * r + offset) * Math.sin(a));
  }
  function ring(y: number, h: number, d: number, e: number, col: number, style = 0) {
    for (let i = 0; i < steps; i++) {
      const a = i / steps,
        b = (i + 1) / steps;
      m.quad(at(a, y, d), at(b, y, d), at(b, h, e), at(a, h, e), col, style);
    }
  }
  ring(57, 74.5, 0, 0, 0x34444a, -11);
  for (let j = 0; j < 10; j++) {
    const y = 74.5 + j * 3.45,
      d = j >= 8 ? -1.3 : 0;
    ring(y, y + 3.45, d, d, j % 3 === 2 ? 0x32454e : pane, -11);
    ring(y, y + 0.42, d + 0.05, d + 0.05, carbon);
    ring(y + 0.42, y + 0.42, d, 1.3, shadow);
    ring(y + 0.42, y + 0.59, 1.3, 1.3, brass);
  }
  const world = local(m, 0, 0, 0, 0);
  if (detail)
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      for (const [y, h, d] of [
        [61, 98, 0],
        [98, 102.1, 0],
        [102.1, 109, -1.3],
      ] as const)
        world.bar(
          at(t, y, d + 0.09),
          at(t, h, d + 0.09),
          k % 4 ? 0.082 : 0.16,
          k % 4 ? carbon : brass,
        );
    }
  ring(109, 109.45, -2, 1.4, shadow);
  ring(109.45, 109.45, 1.4, -10, 0x887968);
  ring(109.45, 110.6, 1.3, 1.3, pool, -11);
  shell.shaft(0, 109.35, 0, 8, 7.8, 2.7, carbon, steps);
  shell.shaft(0, 112, 0, 8.2, 8.2, 0.28, 0x635852, steps);
  // Porte cochère facing St James Square.
  const f = local(m, 3356.5, 0, -1682.1, 0.79);
  f.box(0, 74.8, 22.6, 12, 0.49, 5.1, shadow);
  f.box(0, 75.28, 22.6, 12, 0.15, 5.1, brass);
  if (detail) {
    for (const x of [-4.8, -1.8, 1.8, 4.8]) f.box(x, 67, 21.6, 0.24, 7.8, 0.34, brass);
    for (const sign of [-1, 1]) {
      f.bar([sign * 1.7, 78.2, 25], [sign * 0.89, 75.65, 25], 0.17, chalk);
      f.bar([sign * 0.89, 75.65, 25], [0, 77.75, 25], 0.17, chalk);
    }
  }
}

function cap(m: Batch, points: Point[], y: number, col: number) {
  const corners = points.map(([x, z]) => new Vector2(x, z));
  const roof = corners.map<V>((p) => [p.x, y, p.y]);
  for (const [a, b, c] of ShapeUtils.triangulateShape(corners, []))
    m.tri(roof[a!]!, roof[b!]!, roof[c!]!, col, flatRoofStyle);
}
function frame(m: Batch, [x, z]: Point, [u, v]: Point) {
  return { f: local(m, x, 0, z, Math.atan2(v - z, u - x)), w: Math.hypot(u - x, v - z) };
}
function panel(
  m: Batch,
  f: Frame,
  x: number,
  y: number,
  d: number,
  w: number,
  h: number,
  col: number,
  style = 0,
) {
  m.quad(f.p(x, y, d), f.p(x + w, y, d), f.p(x + w, y + h, d), f.p(x, y + h, d), col, style, w, h);
}
// At this end of the New Town the pavement falls by more than a storey
// between Elder Street, the square and the tram stops on Leith Street.
// Level-one frontages matched to the shops on either side of the crescent.
// These are approximate bays, independent of the entrance signs above.
const shops: Record<string, string> = {
  '190-6': 'COACH',
  '190-7': 'BOSS',
  '190-10': 'NEW BALANCE',
  '190-13': 'REISS',
  '189-7': 'AESOP',
  '189-8': 'NESPRESSO',
  '189-9': 'KURT GEIGER',
  '189-10': 'CARVELA',
  '188-7': 'COS',
  '188-8': 'SPACE NK',
};
function shopfront(m: Batch, f: Frame, w: number, name: string, i: number) {
  const trim = i % 3 === 0 ? 0xb89768 : i % 3 === 1 ? 0xe1d0ae : 0x545359;
  const y = 62,
    mid = w / 2;
  f.box(mid, y + 3.83, 0.41, w, 1.32, 0.58, carbon);
  letters(m, f, name, mid, y + 4.17, 0.74, Math.min(0.65, (w - 1) / (0.84 * name.length)), chalk);
  f.box(mid, y + 3.76, 0.46, w, 0.075, 0.53, trim);
  for (const sign of [-1, 1]) {
    const x = mid + sign * 1.24;
    f.box(x, y, 0.33, 0.14, 3.76, 0.25, trim);
    f.box(mid + sign * 0.15, y + 0.75, 0.28, 0.055, 1.2, 0.1, brass);
    const a = mid + sign * (w / 4 + 0.68),
      span = w / 2 - 1.6;
    f.box(a, y + 0.05, 0.3, span, 0.31, 0.4, trim);
    if (span > 1.3) {
      panel(m, f, a - 0.48, y + 0.7, 0.18, 0.96, 1.91, trim);
      panel(m, f, a - 0.38, y + 0.83, 0.22, 0.76, 1.65, i % 2 ? 0x6e4840 : 0x526968);
      f.box(a, y + 3.55, 0.34, span * 0.82, 0.06, 0.13, 0xffe8b0);
    }
  }
}
function shop(m: Batch, f: Frame, w: number, part: number, i: number, detail: boolean) {
  const lewis = part === 159,
    leith = part === 188,
    mall =
      part === 190
        ? i >= 4 && i <= 14
        : part === 189
          ? i >= 3
          : part === 204
            ? i >= 4
            : leith
              ? i <= 10
              : i === 0 || i >= 22;
  const base = lewis ? 53 : leith ? 56 : 58,
    top = lewis ? 81.7 : 82;
  const limestone = lewis ? 0xb7aa96 : leith ? 0xc3aa89 : stone;
  const mid = w / 2;
  panel(m, f, 0, base - 6, 0, w, top - base + 6, limestone, masonryStyle);
  f.box(mid, top - 0.55, 0, w, 0.8, 1.05, chalk);
  if (w < 0.7) return;
  const floors = lewis ? [55, 61, 67, 73, 78.7] : [57, 62.6, 68.2, 73.8, 79.4];
  for (let r = 0; r < 4; r++) {
    const y = floors[r]!,
      h = floors[r + 1]! - y;
    if (!mall && r === 3 && !lewis) continue;
    const setback = lewis && r === 3;
    panel(
      m,
      f,
      0,
      y,
      0.055,
      w,
      h - 0.48,
      setback ? 0x585a56 : (r + i) % 2 ? pane : 0x344c59,
      setback ? 0 : -11,
    );
    if (!detail) continue;
    const n = Math.ceil(w / 2);
    for (let k = 0; k < n; k++) panel(m, f, (k * w) / n, y, 0.11, 0.095, h - 0.46, carbon);
    panel(m, f, 0, y + h - 1, 0.13, w, 0.64, carbon);
    panel(m, f, 0, y + h - 1.06, 0.14, w, 0.07, brass);
    if (mall && r >= 2) {
      f.box(mid, y - 0.55, 0.54, w, 0.49, 1.45, chalk);
      panel(m, f, 0, y - 0.06, 1.21, w, 1, pool, -11);
      f.box(mid, y + 0.94, 1.22, w, 0.075, 0.09, steel);
    }
  }
  const n = Math.max(1, Math.round(w / (lewis ? 4.6 : 6.8)));
  for (let j = 0; j < n; j++) {
    const pitch = w / n,
      x = (j + 0.5) * pitch,
      width = Math.min(0.27 * pitch, mall ? 0.38 : lewis ? 0.95 : 1.46);
    f.box(
      x - pitch / 2,
      base - 3,
      0.14,
      width,
      top - base + 2.4,
      mall ? 0.54 : 0.84,
      mall ? 0xbca581 : limestone,
      masonryStyle,
    );
    if (!detail) continue;
    if (!mall) {
      f.box(x - pitch / 2 + width * 0.42, base, 0.58, 0.11, top - base - 0.57, 0.1, brass);
      for (let y = base + 1.45; y < top - 0.6; y += 1.45)
        panel(m, f, x - pitch / 2 - width / 2, y, 0.59, width, 0.04, shadow);
    }
    if (!mall && !lewis) {
      panel(m, f, x - pitch * 0.32, 74, 0.06, pitch * 0.64, 5.45, shadow);
      for (let k = -2; k <= 2; k++) f.box(x + k * pitch * 0.123, 74, 0.23, 0.17, 5.45, 0.48, brass);
    }
  }
  if (!detail) return;
  const bay = shops[part + '-' + i];
  if (bay && w >= 5) shopfront(m, f, w, bay, i);
  const label: Record<string, string> = {
    '159-8': 'JOHN LEWIS',
    '159-21': 'JOHN LEWIS',
    '188-14': 'ROOMZZZ',
    '188-3': 'ZARA',
    '188-0': 'EVERYMAN',
    '190-7': 'NEXT',
    '189-2': 'ST JAMES QUARTER',
    '204-11': 'ST JAMES QUARTER',
  };
  const word = label[part + '-' + i];
  if (word) {
    const size = Math.min(1.45, (w - 0.5) / (0.87 * word.length)),
      y = lewis ? 67 : leith && i === 14 ? 70 : i === 0 ? 75 : 73.35;
    const depth = mall ? 1.58 : 0.97;
    f.box(mid, y - 1, depth - 0.48, w, 2, 0.98, leith && i === 0 ? 0x772f29 : carbon);
    letters(m, f, word, mid, y - size / 2, depth + 0.04, size, chalk);
  }
}

// Suspended signs and the framed ends of the vaulted shopping street.
// The truss feet sit on the two podiums. Leave the ground plane clear.
function gateway(m: Batch, a: Point, b: Point, detail: boolean) {
  const { f, w } = frame(m, a, b);
  f.box(w / 2, 78.5, 0, w + 0.4, 1.68, 0.64, carbon);
  f.box(w / 2, 78.42, 0, w + 0.4, 0.1, 0.69, brass);
  if (!detail) return;
  for (const t of [0.08, 0.28, 0.72, 0.92]) {
    f.bar([w * t, 80.18, 0], [w * t, 83.1 + 4.2 * Math.sin(Math.PI * t), 0], 0.074, steel);
  }
  letters(m, f, 'ST JAMES QUARTER', w / 2, 78.9, 0.36, Math.min(0.89, w / 14), chalk);
}

export function podium(m: Batch, b: Building, part: number, detail: boolean) {
  m.anchor = b[1] / 10;
  if (part === 192) {
    hotel(m, detail);
    return;
  }
  if (part === 190) {
    gateway(m, [3291, -1734], [3294, -1720], detail);
    gateway(m, [3422, -1735], [3414, -1742], detail);
  }
  if (part === 204) gateway(m, [3389, -1607], [3405, -1605], detail);
  const ring = b[6][0]!;
  const points: Point[] = [];
  for (let j = 0; j < ring.length; j += 2) points.push([ring[j]! / 10, ring[j + 1]! / 10]);
  cap(m, points, part === 159 ? 81.7 : 82, 0x777a76);
  for (const [i, p] of points.entries()) {
    const { f, w } = frame(m, p, points[(i + 1) % points.length]!);
    shop(m, f, w, part, i, detail);
  }
}

// The lofts and apartment wings are tessellated by Blender. Keep them in
// the common city batch so the skyline and both viewers share one model.
const mesh = blenderMeshes(exportsByPart, [3360, 70, -1680]);
export function quarterBuilding(m: Batch, b: Building, id: number, part: number, detail = true) {
  if (!quarterPart(b, id, part)) return false;
  podium(m, b, part, detail);
  mesh(m, part);
  return true;
}
