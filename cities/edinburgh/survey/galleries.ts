// The Mound. Both buildings share an axis but have different orders, roof
// lines and entrances. Dimensions in metres from the two mapped footprints.
import { type Batch, type V, masonryStyle } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { local } from './frame.ts';

type Frame = ReturnType<typeof local>;
const axis = -0.283,
  ash = 0xb59876,
  light = 0xd0b492,
  deep = 0x897159,
  slate = 0x55545a,
  bronze = 0x544d42,
  iron = 0x314441,
  glass = 0x446479;

function column(f: Frame, x: number, v: number, height: number, ionic: boolean) {
  const r = ionic ? 0.52 : 0.64;
  f.box(x, 0, v, r * 2.45, 0.29, r * 2.45, deep);
  f.shaft(x, 0.29, v, r * 1.16, r * 1.16, 0.21, light, 10);
  f.shaft(x, 0.5, v, r, r * 0.82, height - 1.05, light, 12);
  f.shaft(x, height - 0.55, v, r * 0.85, r * 1.15, 0.32, ash, 9);
  f.box(x, height - 0.23, v, r * 2.56, 0.23, r * 2.55, light);
  if (ionic) {
    for (const side of [-1, 1]) {
      f.bar(
        [x + side * 0.54, height - 0.34, v - 0.51],
        [x + side * 0.54, height - 0.34, v + 0.51],
        0.23,
        ash,
      );
      f.bar(
        [x + side * 0.54, height - 0.34, v + 0.51],
        [x + side * 0.54, height - 0.34, v + 0.57],
        0.11,
        deep,
      );
    }
  }
}
function portico(
  m: Batch,
  f: Frame,
  x: number,
  z: number,
  width: number,
  depth: number,
  n: number,
  h: number,
  ionic: boolean,
) {
  const left = x - width / 2,
    right = x + width / 2,
    rise = width * 0.134;
  f.box(x, -0.6, z - depth / 2 + 0.48, width + 0.74, 0.64, depth + 1.15, deep);
  for (let i = 0; i < n; i++) column(f, left + 0.86 + ((width - 1.72) * i) / (n - 1), z, h, ionic);
  f.box(x, h, z - depth / 2 + 0.47, width, 1.18, depth + 0.98, ash, masonryStyle);
  f.box(x, h + 0.17, z - depth / 2 + 0.49, width + 0.22, 0.15, depth + 1.18, light);
  f.box(x, h + 1.15, z - depth / 2 + 0.55, width + 0.5, 0.26, depth + 1.37, light);
  const edge = z + 1.12,
    base = h + 1.4;
  for (let j = 0; j < 2 * n - 1; j++)
    f.box(
      left + 0.62 + (j * (width - 1.24)) / (2 * n - 2),
      h + 0.39,
      edge - 0.1,
      0.35,
      0.58,
      0.16,
      deep,
    );
  m.tri(f.p(left, base, edge), f.p(right, base, edge), f.p(x, base + rise, edge), deep);
  for (const u of [left, right]) {
    const a: V = [u, base, edge],
      b: V = [x, base + rise, edge];
    f.bar(a, b, 0.18, light);
    f.bar([u, base - 0.22, edge], [x, base + rise - 0.22, edge], 0.085, ash);
    m.quad(f.p(...a), f.p(...b), f.p(x, base + rise, z - depth), f.p(u, base, z - depth), slate);
  }
}
function entry(f: Frame, z: number) {
  f.box(0, 0, z, 3.64, 5.23, 0.39, light);
  f.box(0, 0, z + 0.23, 2.96, 4.82, 0.19, deep);
  f.box(0, 0, z + 0.36, 2.52, 4.43, 0.14, iron);
  f.box(0, 0, z + 0.46, 0.08, 4.43, 0.1, ash);
  f.box(0, 4.96, z + 0.16, 4.03, 0.36, 0.63, light);
}
function frame(m: Batch, x: number, y: number, z: number) {
  const f = local(m, x, y, z, axis);
  return { f, face: (i: number) => local(m, x, y, z, axis + (i * Math.PI) / 2) };
}
function lamp(f: Frame, u: number, v: number) {
  f.shaft(u, -1.8, v, 0.23, 0.15, 2.7, iron, 6);
  f.shaft(u, 0.9, v, 0.115, 0.063, 2.36, iron, 6);
  f.shaft(u, 3.26, v, 0.26, 0.37, 0.69, 0xe7dcb8, 6);
  f.shaft(u, 3.95, v, 0.51, 0.07, 0.43, iron, 6);
}
export function academy(m: Batch, _b: Building, y: number) {
  const { f, face } = frame(m, 2895.35, y, -1329.35);
  f.box(0, -3, 0, 28.6, 14.4, 52, ash, masonryStyle);
  f.box(0, 11.4, 0, 28.9, 0.36, 52, slate);
  for (const end of [0, 2]) {
    const front = face(end),
      v = end === 2 ? 33 : 30.15;
    front.box(0, -2.4, 26.36, 35.65, 13.8, 1.8, ash, masonryStyle);
    entry(front, 27.26);
    for (let j = 0; j < 4; j++)
      front.box(0, -0.17 * (j + 1), v + 1.27 + j * 0.39, 20.4 + j * 0.75, 0.19, 0.71, deep);
    portico(m, front, 0, v, 19.56, v - 26, 8, 8.65, false);
    for (const side of [-1, 1]) {
      front.box(side * 13.55, 9.68, 27.42, 8.08, 0.42, 0.68, light);
      front.box(side * 13.55, 0.4, 27.42, 8.08, 0.46, 0.68, deep);
      front.box(side * 13.6, 5.8, 27.31, 5.7, 1.42, 0.18, deep);
      front.box(side * 13.6, 5.94, 27.42, 5.45, 1.15, 0.09, stonePanel);
      front.box(side * 13.6, 0, 27.38, 1.52, 3.55, 0.26, bronze);
      front.box(side * 13.6, 3.55, 27.42, 2, 0.22, 0.35, light);
      front.box(side * 14, 11.36, 25.8, 3.12, 0.51, 1.87, deep);
      front.shaft(side * 14, 11.87, 25.8, 0.92, 0.55, 0.65, bronze, 7);
      front.shaft(side * 14, 12.5, 26.14, 0.35, 0.29, 0.58, bronze, 7);
      lamp(front, side * 11.4, 29.35);
    }
    for (let i = -2; i <= 2; i++)
      if (i) front.box(i * 2.61, 3.4, v + 0.69, 1.3, 5.01, 0.09, 0x324959);
  }
  for (const i of [1, 3]) {
    const side = face(i);
    side.box(0, -2.3, 15.6, 54, 2.36, 4.8, deep, masonryStyle);
    for (let j = -7; j <= 7; j++) {
      column(side, j * 2.87, 16.72, 8.65, false);
      side.box(j * 2.87, 1, 14.39, 1.98, 5.82, 0.18, 0x715c49);
    }
    for (const x of [-24.18, 24.18]) portico(m, side, x, 17.05, 5.95, 3.6, 2, 8.65, false);
    side.box(0, 8.65, 15.86, 53.92, 1.47, 3.66, ash, masonryStyle);
    side.box(0, 10.07, 15.98, 54.24, 0.32, 4.12, light);
    for (let j = -12; j <= 12; j++) side.box(j * 1.67, 10.36, 17.28, 0.44, 1.07, 0.55, ash);
    side.box(0, 11.36, 17.26, 42.66, 0.25, 0.71, light);
  }
  const north = face(2);
  for (const sign of [-1, 1]) {
    north.box(sign * 13.5, -1.72, 30, 8.48, 0.49, 0.35, deep);
    north.box(sign * 13.5, 0.1, 30, 8.48, 0.097, 0.12, iron);
    for (let j = 0; j <= 20; j++) {
      const x = sign * (9.42 + j * 0.404);
      m.quad(
        north.p(x, -1.24, 30),
        north.p(x + 0.075, -1.24, 30),
        north.p(x + 0.075, 0.24, 30),
        north.p(x, 0.24, 30),
        iron,
      );
    }
  }
  // Seated rooftop figure facing Hanover Street.
  north.box(0, 12.32, 31.4, 2.93, 0.82, 2.64, deep);
  north.shaft(0, 13.14, 31.4, 1.15, 0.67, 1.86, bronze, 8);
  north.shaft(0, 15, 31.4, 0.67, 0.85, 1.42, bronze, 8);
  north.shaft(0, 16.42, 31.4, 0.46, 0.35, 0.85, bronze, 8);
  for (const s of [-1, 1]) {
    north.bar([s * 0.6, 16.14, 31.4], [s * 0.93, 15.39, 32.1], 0.23, bronze);
    north.bar([s * 0.44, 15, 31.8], [s * 0.45, 13.23, 32.6], 0.39, bronze);
  }
  north.shaft(0.95, 13.21, 32.1, 0.066, 0.066, 4.47, bronze, 6);
}
const stonePanel = 0xad9274;
export function nationalGallery(m: Batch, _b: Building, y: number) {
  const { f, face } = frame(m, 2935.75, y, -1239.9);
  f.box(0, -4, 0, 26, 14.65, 72, ash, masonryStyle);
  f.box(0, -4, 0, 30, 15.15, 18, ash, masonryStyle);
  f.box(0, 10.65, 0, 25.9, 0.2, 71.94, slate);
  f.box(0, 11.15, 0, 30, 0.25, 18, slate);
  for (const end of [0, 2]) {
    const front = face(end);
    for (let j = 0; j < 3; j++)
      front.box(0, -0.18 * (j + 1), 40.85 + j * 0.36, 26.6 + 0.56 * j, 0.2, 0.51, deep);
    entry(front, 36.08);
    front.box(0, -1, 37.5, 26, 1.02, 3.4, deep);
    for (const s of [-1, 1]) {
      portico(m, front, s * 9.13, 39.5, 7.87, 3.76, 4, 8.51, true);
      column(front, s * 3.74, 37.52, 8.51, true);
      lamp(front, s * 14.02, 37.76);
    }
    front.box(0, 8.51, 37, 11, 1.58, 3.58, ash, masonryStyle);
    front.box(0, 9.98, 37, 11, 0.31, 4.02, light);
    for (let j = -2; j <= 2; j++)
      if (j) front.box(j * 1.32, 3.57, 37.79, 1.04, 4.93, 0.12, j % 2 ? 0x507b91 : 0x355568);
    for (let j = -4; j <= 4; j++) front.box(j * 1.04, 10.27, 37.81, 0.27, 0.94, 0.33, deep);
    front.box(0, 11.19, 37.81, 10, 0.25, 0.58, light);
  }
  for (const i of [1, 3]) {
    const side = face(i);
    portico(m, side, 0, 20.35, 13.24, 5.46, 6, 9.86, true);
    entry(side, 15.15);
    for (const s of [-1, 1]) {
      side.box(s * 22.5, -1.8, 13, 27, 2.03, 0.98, deep);
      for (let j = 0; j < 10; j++) {
        const x = s * (9.48 + j * 2.9);
        side.box(x, 0.2, 13.16, 0.56, 8.14, 0.49, light);
        side.box(x, 8.29, 13.2, 0.86, 0.23, 0.62, deep);
        side.box(x, 10.34, 12.83, 0.47, 1.13, 0.48, light);
      }
      side.box(s * 22.5, 8.52, 13.1, 27, 0.4, 0.88, deep);
      side.box(s * 22.5, 9.98, 13.1, 27, 0.39, 1.03, light);
      side.box(s * 22.5, 11.44, 12.84, 27, 0.22, 0.59, light);
    }
  }
  // Tall glazed bays in the retaining terrace facing East Princes Street
  // Gardens. This lower elevation sits below the principal gallery floor.
  const east = face(3);
  east.box(2, -6.4, 31.3, 65, 5.33, 1.25, 0xbdaa8d, masonryStyle);
  east.box(2, -1.1, 31.3, 65.5, 0.37, 1.64, light);
  for (let j = -5; j <= 5; j++) {
    const u = 2 + j * 5.73;
    east.box(u, -5.25, 32, 4.72, 3.81, 0.13, glass);
    for (const x of [-1, 0, 1]) east.box(u + x * 1.18, -5.25, 32.1, 0.09, 3.81, 0.14, iron);
    east.box(u, -1.68, 32.12, 4.9, 0.23, 0.27, deep);
    east.box(u, -0.75, 31.89, 0.09, 1.14, 0.09, iron);
  }
  east.box(2, -1.22, 29.72, 64.98, 0.36, 3.81, light);
  east.box(2, 0.33, 31.89, 64, 0.067, 0.073, iron);
  east.box(26, -5.97, 32.38, 10.3, 3.94, 0.69, glass);
  east.box(26, -2.08, 32.44, 11.2, 0.37, 3.27, light);
  for (let j = -2; j <= 2; j++) east.box(26 + j * 2, -5.97, 32.79, 0.14, 3.96, 0.17, iron);
}
