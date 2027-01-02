// New Town axes in local grid metres. The fronts below face positive local
// depth. Roof and tower profiles use the Phase 5 point cloud, not the mean
// building height. Small reliefs and figures are silhouette approximations.
import { type Batch, masonryStyle, type V } from '../../../shared/geometry.ts';
import type { Opening } from '../access.ts';
import type { Building } from '../data.ts';
import { building } from '../mesh.ts';
import { local } from './frame.ts';

type Frame = ReturnType<typeof local>;
const axis = -0.27,
  pi = Math.PI;
const stone = 0xa79983,
  pale = 0xc5b79f,
  dark = 0x766958,
  slate = 0x494b51,
  copper = 0x589289,
  iron = 0x303633,
  glass = 0x364653,
  ivory = 0xded7c7,
  gold = 0xb19148;

function column(f: Frame, x: number, z: number, y: number, h: number, r: number) {
  f.box(x, y, z, r * 2.6, 0.28, r * 2.6, dark);
  f.shaft(x, y + 0.28, z, r * 1.15, r, 0.25, pale);
  f.shaft(x, y + 0.53, z, r, r * 0.84, h - 1.24, stone, 12);
  f.shaft(x, y + h - 0.71, z, r * 0.84, r * 1.28, 0.49, pale);
  f.box(x, y + h - 0.22, z, r * 2.8, 0.22, r * 2.8, pale);
}
function pediment(
  m: Batch,
  f: Frame,
  z: number,
  y: number,
  w: number,
  rise: number,
  depth: number,
) {
  const half = w / 2;
  f.box(0, y - 0.38, z - depth / 2, w + 0.6, 0.38, depth + 0.35, pale);
  for (const v of [z, z - depth])
    m.tri(f.p(-half, y, v), f.p(0, y + rise, v), f.p(half, y, v), dark);
  for (const x of [-half, half]) {
    m.quad(
      f.p(x, y, z),
      f.p(0, y + rise, z),
      f.p(0, y + rise, z - depth),
      f.p(x, y, z - depth),
      slate,
    );
    f.bar([x, y, z + 0.09], [0, y + rise, z + 0.09], 0.21, pale);
  }
}
function sash(f: Frame, x: number, y: number, z: number, w: number, h: number) {
  f.box(x, y, z, w + 0.26, h + 0.24, 0.18, pale);
  f.box(x, y + 0.12, z + 0.1, w, h, 0.09, glass);
  f.box(x, y + 0.12 + h * 0.5, z + 0.17, w, 0.07, 0.06, ivory);
  f.box(x, y + 0.12, z + 0.17, 0.065, h, 0.06, ivory);
  f.box(x, y - 0.07, z, w + 0.4, 0.15, 0.46, dark);
}
function arch(m: Batch, f: Frame, x: number, y: number, z: number, r: number, col: number) {
  const at = (i: number): V => [
    x + r * Math.cos((i * pi) / 12),
    y + r * Math.sin((i * pi) / 12),
    z,
  ];
  for (let i = 0; i < 12; i++) {
    m.tri(f.p(x, y, z), f.p(...at(i)), f.p(...at(i + 1)), col);
    f.bar(at(i), at(i + 1), 0.13, pale);
    if (i % 2 === 1) f.bar([x, y, z + 0.03], at(i), 0.04, ivory);
  }
}
function stairs(f: Frame, z: number, y: number, w: number, count: number) {
  for (let k = 0; k < count; k++) f.box(0, y - k * 0.17 - 0.24, z + 0.32 * k, w, 0.25, 0.37, stone);
}
function cupola(f: Frame, x: number, z: number, y: number, r: number, h: number, col: number) {
  for (let j = 0; j < 7; j++) {
    const a = (j * pi) / 14,
      b = ((j + 1) * pi) / 14;
    f.shaft(
      x,
      y + h * Math.sin(a),
      z,
      r * Math.cos(a),
      r * Math.cos(b),
      h * (Math.sin(b) - Math.sin(a)),
      col,
      24,
    );
  }
}
function west(m: Batch, _b: Building, y: number) {
  const f = local(m, 2092, y, -1325, axis - pi / 2);
  f.box(0, -4, -1, 27.1, 22.7, 29, stone, masonryStyle);
  f.box(0, -3, -17.6, 15.5, 20.6, 7, stone, masonryStyle);
  f.box(0, 18.7, -1, 27.7, 0.5, 29.6, slate);
  for (const s of [-1, 1]) {
    f.box(s * 13.42, -2, 14.7, 7.82, 20.9, 7.6, stone, masonryStyle);
    f.box(s * 13.42, 18.9, 14.7, 8.12, 0.54, 8.1, dark);
    for (const x of [11.25, 15.5]) sash(f, x * s, 6.2, 18.54, 1.52, 3.9);
    for (const x of [10, 16.8]) f.box(s * x, 2, 18.62, 0.91, 14, 0.48, pale);
  }
  for (const x of [-8.2, -2.85, 2.85, 8.2]) column(f, x, 17, 2, 12.4, 0.84);
  f.box(0, 14.4, 16, 19.5, 1.89, 5.5, stone);
  f.box(0, 16.29, 16, 19.9, 0.44, 5.9, pale);
  f.box(0, 16.73, 18.4, 19.3, 1.05, 0.38, dark);
  for (let i = -18; i <= 18; i++) f.box(i * 0.51, 16.73, 18.64, 0.21, 1.05, 0.23, stone);
  f.box(0, 17.78, 18.46, 19.6, 0.24, 0.68, pale);
  f.box(0, 2, 13.63, 4.7, 7, 0.27, iron);
  arch(m, f, 0, 9, 13.79, 2.35, glass);
  for (const s of [-1, 1]) sash(f, s * 5.6, 2.12, 13.59, 3, 6.4);
  f.box(0, -1, 15.8, 19, 3, 4.6, dark);
  stairs(f, 18.22, 2, 18.6, 9);
  // Stepped attic, columned drum, oxidised copper and a small lantern.
  f.box(0, 19.2, 5.4, 18, 6, 17.7, stone, masonryStyle);
  f.box(0, 25.2, 5.4, 18.6, 0.77, 18.3, dark);
  f.shaft(0, 25.9, 5.4, 8.12, 8.12, 9.45, slate, 24);
  for (let j = 0; j < 20; j++) {
    const a = (j * pi) / 10;
    column(f, 8.22 * Math.cos(a), 5.4 + 8.22 * Math.sin(a), 26, 8, 0.47);
  }
  f.shaft(0, 34, 5.4, 9.12, 9.24, 1.25, dark, 32);
  f.shaft(0, 35.25, 5.4, 9.24, 8.31, 0.69, pale, 32);
  cupola(f, 0, 5.4, 35.94, 8.32, 7.56, copper);
  f.shaft(0, 43.3, 5.4, 2, 1.23, 0.9, dark);
  f.shaft(0, 44.2, 5.4, 1.13, 1.13, 2.08, stone);
  f.shaft(0, 46.28, 5.4, 1.5, 0.22, 1.85, copper);
  f.shaft(0, 48.13, 5.4, 0.16, 0.1, 1.57, gold);
}

function dundas(m: Batch, b: Building, y: number) {
  // Retain the irregular rear ranges and their open court behind the house.
  building(m, [b[0], b[1], 110, 2, 1, '', b[6]], [], false, { c: stone, r: [1, 110, 0, 0, 0] });
  const f = local(m, 3225, y, -1642, axis + pi / 2);
  f.box(0, -3, 8.1, 24.48, 17.7, 19.1, stone, masonryStyle);
  f.box(0, -2, 19, 11.46, 16.7, 7.6, stone, masonryStyle);
  for (const [width, z] of [
    [24.48, 17.65],
    [11.46, 22.8],
  ] as const) {
    f.box(0, -2, z, width, 6.7, 0.44, dark, masonryStyle);
    for (const h of [4.7, 12.8, 14.46]) f.box(0, h, z, width + 0.45, 0.27, 0.86, pale);
  }
  for (const k of [-2, -1, 0, 1, 2]) {
    const x = Math.abs(k) === 2 ? k * 4.53 : k * 3.45,
      z = Math.abs(k) === 2 ? 17.96 : 23.09;
    if (k) sash(f, x, 1.08, z, 1.45, 2.65);
    else f.box(0, 0.12, z, 2.18, 3.99, 0.25, iron);
    sash(f, x, 5.4, z, 1.66, 3.76);
    sash(f, x, 10.49, z, 1.62, 1.42);
    f.bar([x - 1.29, 9.44, z + 0.26], [x, 10.04, z + 0.26], 0.12, pale);
    f.bar([x + 1.29, 9.44, z + 0.26], [x, 10.04, z + 0.26], 0.12, pale);
  }
  for (const x of [-5.38, -1.76, 1.76, 5.38]) column(f, x, 23.11, 4.96, 7.85, 0.41);
  pediment(m, f, 23.9, 14.94, 12.9, 2.38, 6.6);
  // Gilded arms in the pediment and a paired entrance below.
  f.shaft(0, 15.23, 24, 0.62, 0.48, 1.13, gold, 8);
  for (const side of [-1, 1]) {
    f.bar([side * 0.47, 15.53, 24], [side * 2.56, 15.88, 24], 0.24, gold, 0.08);
    f.bar([side * 0.78, 16.1, 24], [side * 1.83, 15.17, 24], 0.17, gold);
    f.box(side * 0.53, 0.29, 23.23, 0.89, 3.38, 0.12, 0x414234);
    f.box(side * 0.13, 1.69, 23.31, 0.085, 0.38, 0.1, gold);
    for (const z of [1.2, 5.5, 9.8, 14.1]) {
      const sideWall = local(m, ...f.p(side * 12.24, 0, z), axis + pi / 2 - (side * pi) / 2);
      for (const h of [1.2, 5.5, 10.3]) sash(sideWall, 0, h, 0.06, 1.53, h > 10 ? 1.63 : 2.84);
    }
  }
  f.box(0, 14.7, 8, 23.4, 0.25, 18.7, slate);
  for (const s of [-1, 1])
    for (const x of [-7.4, 7.4]) f.box(x, 14.8, 8 + s * 4, 1.23, 4.7, 1.56, dark);
  f.box(-3, 9, -11.4, 20, 3.77, 20, stone);
  cupola(f, -3, -11.4, 12.77, 9.97, 6.05, 0x797972);
  f.shaft(-3, 18.58, -11.4, 1.73, 1.73, 0.74, slate);
  f.shaft(0, 14.7, 16, 0.065, 0.06, 11.8, ivory, 6);
}

function dome(m: Batch, _b: Building, y: number) {
  const f = local(m, 2946, y, -1524, axis + pi);
  f.box(0, -3, 0, 28.6, 18.1, 39.5, stone, masonryStyle);
  f.box(0, 15.1, 0, 27.8, 1.46, 38.7, slate);
  f.box(0, -2, -21, 23.7, 13.96, 4.45, stone);
  f.shaft(0, -1, -21.4, 6.42, 6.42, 11.8, stone, 18);
  cupola(f, 1.7, 0.2, 16.1, 5.47, 5.7, 0x797976);
  for (let i = -3; i <= 3; i++) {
    const x = i * 3.56;
    sash(f, x, 2.13, 19.82, i === 0 ? 3 : 2.05, 4.8);
    sash(f, x, 8.18, 19.82, 2.1, 2.91);
    arch(m, f, x, 11.3, 20.01, 1.06, glass);
  }
  f.box(0, 1, 19.98, 2.99, 5.3, 0.38, iron);
  f.box(0, -2, 21.9, 18, 3.5, 4.33, dark);
  stairs(f, 24.14, 1.5, 17.8, 8);
  for (let k = -2.5; k <= 2.5; k++) {
    const x = k * 3.23;
    column(f, x, 23, 1.5, 12.18, 0.84);
    for (const s of [-1, 1]) f.shaft(x + s * 0.83, 12.72, 23.68, 0.32, 0.18, 0.63, pale, 6);
  }
  f.box(0, 13.68, 21.9, 18.9, 1.77, 5.1, pale);
  f.box(0, 14.55, 24.55, 18.9, 0.2, 0.42, dark);
  pediment(m, f, 24.72, 15.73, 19.22, 3.51, 5.6);
  for (let i = -6; i <= 6; i++) {
    const h = 2.46 - 0.32 * Math.abs(i);
    const x = i * 1.19;
    f.shaft(x, 15.78, 24.8, 0.48, 0.27, h, stone, 7);
    f.bar([x, 15.78 + h * 0.83, 25], [x + 0.66, 15.78 + h * 0.49, 25], 0.16, pale, 0.105);
    f.bar([x, 15.78 + h * 0.83, 25], [x - 0.71, 15.78 + h * 0.54, 25], 0.16, pale, 0.105);
    f.shaft(i * 1.19, 15.78 + h, 24.8, 0.22, 0.2, 0.28, pale, 7);
  }
  for (const side of [-1, 1]) {
    f.box(side * 1.03, 1.56, 20.29, 1.81, 4.29, 0.14, 0x554335);
    f.box(side * 1.03, 1.96, 20.38, 1.56, 3.55, 0.12, glass);
    f.box(side * 1.03, 3.57, 20.48, 1.54, 0.08, 0.08, gold);
    f.box(side * 5.2, 6.64, 20.46, 3, 0.27, 1.51, iron);
    for (let i = -4; i <= 4; i++)
      f.box(side * 5.2 + i * 0.33, 6.91, 21.17, 0.067, 1.17, 0.06, iron);
    f.box(side * 5.2, 8.08, 21.17, 3, 0.08, 0.08, iron);
  }
  for (const x of [-11.98, 11.98]) f.box(x, 15.1, 17.34, 1.84, 2.1, 1.66, dark);
}

function clocks(m: Batch, f: Frame, y: number, depth: number, r: number, face: number) {
  for (let j = 0; j < 4; j++) {
    const t = (j * pi) / 2;
    const pt = (x: number, h: number, d: number): V => [
      x * Math.cos(t) - d * Math.sin(t),
      h,
      x * Math.sin(t) + d * Math.cos(t),
    ];
    const disc = (a: number, scale: number): V =>
      pt(r * scale * Math.sin(a), y + r * scale * Math.cos(a), depth + 0.04);
    for (let i = 0; i < 24; i++) {
      const a = (i * pi) / 12;
      m.tri(f.p(...pt(0, y, depth + 0.04)), f.p(...disc(a, 1)), f.p(...disc(a + pi / 12, 1)), face);
      if (!(i % 2)) f.bar(disc(a, 0.78), disc(a, 0.98), 0.049, gold);
    }
    const c = pt(0, y, depth + 0.11),
      hand = face === ivory ? iron : ivory;
    f.bar(c, pt(-r * 0.61, y + r * 0.38, depth + 0.11), 0.067, hand);
    f.bar(c, pt(r * 0.72, y + r * 0.49, depth + 0.11), 0.057, hand);
  }
}
function church(m: Batch, _b: Building, y: number) {
  const f = local(m, 2926, y, -1595, axis);
  // Elliptical nave, including the curved wall beside the tetrastyle porch.
  const pt = (i: number, h: number, r: number) =>
    f.p(13.8 * r * Math.cos((i * pi) / 16), h, 10.75 * r * Math.sin((i * pi) / 16));
  for (let j = 0; j < 32; j++) {
    m.quad(
      pt(j, -3, 1),
      pt(j + 1, -3, 1),
      pt(j + 1, 11.7, 1),
      pt(j, 11.7, 1),
      stone,
      masonryStyle,
      2.5,
      14.7,
    );
    m.tri(pt(j, 11.7, 1), pt(j + 1, 11.7, 1), f.p(0, 18, 0), slate);
    if (j % 2 === 0) {
      const a = ((j + 0.5) * pi) / 16;
      const win = local(
        m,
        ...pt(j + 0.5, 0, 1),
        axis + Math.atan2(-10.75 * Math.cos(a), 13.8 * Math.sin(a)),
      );
      sash(win, 0, 1.1, 0, 1.4, 2.54);
      sash(win, 0, 6.12, 0, 1.55, 3.18);
    }
  }
  f.box(-2, -3, -13.6, 5.3, 11, 9, stone);
  f.box(0, -3, 8.8, 12.3, 14, 4.8, stone, masonryStyle);
  f.box(0, 1.1, 11.24, 2.6, 4.12, 0.19, iron);
  sash(f, 0, 6.35, 11.3, 2.08, 2.72);
  for (const x of [-5.5, -1.96, 1.96, 5.5]) column(f, x, 14.58, 1.2, 9.1, 0.61);
  f.box(0, -1, 13.1, 12.8, 2.2, 4.35, dark);
  stairs(f, 15.46, 1.2, 12.75, 7);
  f.box(0, 10.3, 13, 12.8, 1.12, 4.55, stone);
  pediment(m, f, 15.6, 11.42, 13.6, 2.67, 6.2);
  const a = local(m, ...f.p(0, 0, 11.55), axis);
  a.box(0, 11, 0, 7.53, 10.8, 7.53, dark, masonryStyle);
  clocks(m, a, 18.24, 3.78, 1.61, ivory);
  a.box(0, 21.8, 0, 8.16, 0.53, 8.16, stone);
  for (let j = 0; j < 2; j++) {
    const h = 22.33 + 6.8 * j,
      r = 3.59 - 0.55 * j;
    a.shaft(0, h, 0, r, r - 0.15, 6.54, dark, 8);
    for (let q = 0; q < 8; q++) {
      const t = (q * pi) / 4;
      a.shaft(r * Math.cos(t), h, r * Math.sin(t), 0.39, 0.33, 6.44, stone, 6);
      const b = local(m, ...a.p(0, 0, 0), axis + t + pi / 8);
      b.box(0, h + 0.91, r * 0.91, 1.48, 4.66, 0.2, iron);
    }
    a.shaft(0, h + 6.44, 0, r + 0.46, r + 0.48, 0.36, pale, 8);
  }
  a.shaft(0, 35.93, 0, 3.12, 0.18, 18.13, slate, 8);
  for (let j = 0; j < 4; j++)
    a.shaft(0, 37 + j * 4, 0, 3.13 - 0.65 * j, 3.13 - 0.65 * j, 0.27, dark, 8);
  a.shaft(0, 54, 0, 0.12, 0.07, 1.7, gold, 6);
  a.box(0, 55.27, 0, 1.39, 0.34, 0.12, gold);
}

function stephen(m: Batch, b: Building, y: number) {
  building(m, [b[0], b[1], 197, 2, 1, '', b[6]], [], false, { c: stone });
  const a = local(m, 2459, y, -2103, axis - 0.075);
  const f = local(m, ...a.p(-1.1, 0, 11.4), axis + 0.075);
  f.box(0, -2, 0, 10.5, 33, 10.5, stone, masonryStyle);
  f.box(0, 31, 0, 9.35, 12, 9.35, stone, masonryStyle);
  for (const h of [16.1, 18.3, 30.4, 32.2, 42.6]) {
    const w = h < 32 ? 11.4 : 10.26;
    f.box(0, h, 0, w, 0.61, w, dark);
    f.box(0, h + 0.61, 0, w + 0.4, 0.26, w + 0.4, pale);
  }
  clocks(m, f, 36, 4.72, 1.76, iron);
  for (let j = 0; j < 4; j++) {
    const s = local(m, ...f.p(0, 0, 0), axis + 0.075 + (j * pi) / 2);
    s.box(0, 20, 5.32, 4.13, 6.8, 0.23, iron);
    arch(m, s, 0, 26.8, 5.46, 2.09, iron);
    for (let k = 0; k < 10; k++) s.box(0, 20.22 + k * 0.64, 5.48, 4.12, 0.13, 0.2, stone);
    s.box(0, 37.94, 4.71, 3.9, 4, 0.25, slate);
    for (const x of [-4, 4]) {
      s.box(x, 19.08, 5.32, 1.42, 11.31, 0.58, pale);
      s.box(x, 32.95, 4.74, 1.26, 9.65, 0.43, pale);
    }
    s.box(0, 43.2, 4.52, 9.9, 1.89, 0.52, dark);
    s.box(4, 43.2, 4, 1.64, 5.43, 1.64, stone);
    s.shaft(4, 48.63, 4, 1.22, 0.36, 2.37, dark, 6);
    s.shaft(4, 51, 4, 0.38, 0.04, 1.08, stone, 6);
  }
  f.box(0, 43.13, 0, 8.7, 4.32, 8.7, slate);
  f.box(0, -2, 8.61, 11.1, 21.81, 6.51, stone, masonryStyle);
  for (const h of [5.63, 15.7, 18.79]) f.box(0, h, 8.61, 11.46, 0.47, 6.96, dark);
  for (const x of [-4.27, 4.27]) {
    f.box(x, 5.8, 12.04, 1.12, 9.62, 0.58, stone);
    f.box(x, 14.97, 12.09, 1.56, 0.61, 0.76, pale);
  }
  f.box(0, 5.87, 11.94, 6.56, 5.85, 0.23, iron);
  arch(m, f, 0, 11.72, 12.08, 3.28, iron);
  stairs(f, 12.1, 5.87, 8, 21);
}

function melville(m: Batch, _b: Building, y: number) {
  const f = local(m, 3095.86, y, -1608.86, axis);
  f.box(0, -0.8, 0, 6.2, 6.25, 6.2, stone, masonryStyle);
  for (const h of [0.62, 4.8, 5.5]) f.box(0, h, 0, 6.66, 0.37, 6.66, dark);
  f.shaft(0, 5.87, 0, 3.1, 2.54, 1.43, pale, 24);
  // Scalloped shaft with the grooves carried along its taper.
  for (let i = 0; i < 48; i++) {
    const at = (k: number, h: number, r: number) =>
      f.p(Math.cos((k * pi) / 24) * r, h, Math.sin((k * pi) / 24) * r);
    const r = (k: number) => (k % 2 ? 2.35 : 2.51);
    m.quad(
      at(i, 7.3, r(i)),
      at(i + 1, 7.3, r(i + 1)),
      at(i + 1, 34.8, r(i + 1) * 0.82),
      at(i, 34.8, r(i) * 0.82),
      stone,
    );
  }
  f.shaft(0, 34.8, 0, 2.15, 3.13, 1.19, pale, 24);
  f.box(0, 35.99, 0, 6.05, 0.61, 6.05, dark);
  f.shaft(0, 36.6, 0, 2.11, 1.71, 2.43, stone, 16);
  for (const x of [-2.35, 2.35])
    for (const z of [-2.35, 2.35]) f.shaft(x, 36.6, z, 0.52, 0.21, 0.98, dark, 6);
  f.shaft(0, 39, 0, 1.27, 0.75, 3.93, dark);
  f.bar([0, 42.46, 0], [-1.12, 40.49, 0.26], 0.34, dark);
  f.shaft(0, 42.93, 0, 0.43, 0.51, 0.91, dark);
  f.shaft(0, 43.84, 0, 0.51, 0.13, 0.47, dark);
}

function memorial(m: Batch, b: Building, y: number) {
  const albert = b[0] === 618407350;
  const f = albert ? local(m, 2185.35, y, -1350.8, axis) : local(m, 3189.48, y, -1633.35, axis);
  const col = albert ? 0x508682 : 0x433b34,
    h = albert ? 5.08 : 2.23;
  f.box(0, -1, 0, 3.64, h + 0.9, 4.31, albert ? 0x976f58 : dark);
  f.box(0, h - 0.1, 0, 4.09, 0.29, 4.79, stone);
  for (const s of [-1, 1]) {
    f.box(s * 1.85, h - 1.36, 0, 0.13, 0.93, 3, col);
    if (albert) for (const z of [-1.82, 1.82]) f.shaft(s * 1.9, 0.42, z, 0.67, 0.35, 2.48, col, 7);
  }
  const a = local(m, ...f.p(albert ? 0 : -0.55, h + 0.19, 0), axis - pi / 2);
  a.bar([-1.14, 1.36, 0], [1.1, 1.39, 0], 0.62, col, 0.48);
  for (const s of [-1, 1])
    for (const x of [-0.86, 0.79])
      a.bar([x, 1.28, 0.29 * s], [x + s * 0.21, 0, 0.31 * s], 0.145, col, 0.083);
  a.bar([0.78, 1.41, 0], [1.28, 2.3, 0], 0.41, col, 0.28);
  a.bar([1.28, 2.3, 0], [1.81, 1.94, 0], 0.31, col, 0.149);
  a.bar([-1.07, 1.48, 0], [-1.39, 0.24, 0.1], 0.16, col, 0.08);
  const x = albert ? 0 : 0.34,
    z = albert ? 0 : -1.15,
    base = albert ? 1.51 : 0;
  a.shaft(x, base, z, 0.46, 0.32, albert ? 1.35 : 2.23, col, 8);
  a.shaft(x, base + (albert ? 1.35 : 2.23), z, 0.23, 0.24, 0.48, col, 8);
  for (const sign of [-1, 1]) {
    const shoulder = albert ? 2.58 : 1.98;
    a.bar([x, shoulder, z], [x + sign * 0.59, shoulder - 0.43, z + 0.21], 0.17, col, 0.12);
    a.bar(
      [x + sign * 0.59, shoulder - 0.43, z + 0.21],
      [x + sign * 0.74, shoulder - 0.7, z + 0.32],
      0.12,
      col,
      0.08,
    );
    a.bar(
      [x, base + 0.33, z],
      [x + sign * 0.32, albert ? 1.18 : 0.07, z + sign * 0.27],
      0.22,
      col,
      0.115,
    );
    a.bar([1.26, 2.33, 0.12 * sign], [1.21, 2.73, 0.18 * sign], 0.097, col, 0.012);
    a.shaft(sign * 0.72, 1.08, 0, 0.33, 0.46, 0.66, col, 8);
    if (albert)
      for (const end of [-1, 1]) {
        f.shaft(sign * 1.9, 2.9, end * 1.82, 0.25, 0.2, 0.45, col, 6);
        f.bar([sign * 1.91, 2.56, end * 1.82], [sign * 2.56, 1.98, end * 1.74], 0.24, col, 0.12);
        f.box(sign * 1.91, 0.03, end * 1.82, 1.33, 0.54, 1.22, dark);
      }
  }
}

// The north front reads as one composition. Keep the original rear wings
// and closes of its nine mapped parts. Share a pavement datum across them:
// the survey base of each part is down at the rear basement.
const terrace = [
  [562804626, 434, -52.5, -34.1],
  [562804616, 429, -34.1, -24.4],
  [162853264, 14, -24.4, -15.4],
  [562804644, 443, -15.4, -4.8],
  [562804624, 433, -4.8, 5.9],
  [350997158, 47, 5.9, 16.4],
  [562804606, 425, 16.4, 25.2],
  [562804598, 421, 25.2, 35],
  [562804622, 432, 35, 52.7],
] as const;
const bute = 562804624;
function north(m: Batch, b: Building) {
  const [, , left, right] = terrace.find(([id]) => id === b[0])!;
  const centre = b[0] === bute,
    end = Math.abs(left + right) > 80;
  const a = local(m, 2185.3, 64.37, -1350.8, axis);
  const width = right - left;
  const f = local(m, ...a.p((left + right) / 2, 0, centre || end ? -79.48 : -79.94), axis);
  building(m, [b[0], b[1], Math.round(786 - b[1]), 4, 1, '', b[6]], [], false, { c: stone });
  f.box(0, -4, -0.47, width, 17.92, 1, stone, masonryStyle);
  f.box(0, -3, 0.04, width, 7.89, 0.21, dark, masonryStyle);
  for (const h of [4.89, 12.97, 13.94]) f.box(0, h, 0.1, width, 0.25, 0.64, pale);
  f.box(0, 14.18, -8.6, width, 1.02, 14, slate);
  f.box(width / 2 - 0.85, 14.95, -7, 1.48, 3.89, 2.4, dark);
  for (const dz of [-0.74, 0, 0.74])
    f.shaft(width / 2 - 0.85, 18.84, -7 + dz, 0.23, 0.19, 0.72, stone, 6);
  const bays = end ? 5 : 3;
  for (let i = 0; i < bays; i++) {
    const x = width * ((i + 0.5) / bays - 0.5);
    if (i === (centre ? 1 : left < 0 ? 0 : bays - 1)) {
      f.box(x, 0.53, 0.22, 1.87, 2.83, 0.19, iron);
      arch(m, f, x, 3.36, 0.33, 0.94, glass);
      f.box(x, 0.15, 1.52, 2.52, 0.44, 2.94, pale);
      for (const dx of [-1.21, 1.21]) {
        f.bar([x + dx, 1.48, 0.52], [x + dx, 1.48, 2.9], 0.048, iron);
        f.box(x + dx, 0.4, 2.9, 0.09, 1.12, 0.09, iron);
      }
    } else sash(f, x, 1.03, 0.2, 1.35, 2.72);
    sash(f, x, 5.41, 0.08, 1.42, 3.27);
    sash(f, x, 10.21, 0.08, 1.42, 1.85);
    if (centre && i === 1) arch(m, f, x, 8.95, 0.26, 0.88, glass);
    if (!centre && !(i === 0 && left < 0) && !(i === bays - 1 && left > 0)) {
      f.box(x, 0.04, 2.97, width / bays, 0.11, 0.1, iron);
      f.box(x, 1.03, 2.97, width / bays, 0.1, 0.1, iron);
      for (let j = -4; j <= 4; j++)
        f.box(x + (j * width) / bays / 9, 0, 2.97, 0.049, 1.16, 0.05, iron);
    }
  }
  if (centre) {
    for (const x of [-5.11, -1.79, 1.79, 5.11]) column(f, x, 0.33, 5.13, 7.84, 0.32);
    pediment(m, f, 0.91, 13.65, 11.26, 2.34, 4.9);
    stairs(f, 3, 0.57, 2.5, 4);
    for (const x of [-1.49, 1.49]) {
      f.box(x, 3.21, 0.53, 0.42, 0.62, 0.43, ivory);
      f.shaft(x, 3.83, 0.53, 0.39, 0.08, 0.36, iron, 6);
    }
  } else if (end) {
    for (const x of [-0.39, -0.1, 0.1, 0.39]) column(f, width * x, 0.31, 5.12, 7.85, 0.35);
  }
}

export type StudyDesign = [
  number,
  number,
  string,
  (m: Batch, b: Building, y: number, openings?: Opening[]) => void,
];
export const newTownDesigns = new Map<number, StudyDesign>([
  [124130020, [383, 2, '', west]],
  [618407350, [383, 671, '', memorial]],
  [8529151, [385, 127, '', dundas]],
  [629399248, [385, 109, '', memorial]],
  [629194530, [384, 392, '', melville]],
  [162250268, [384, 19, '', dome]],
  [162487524, [384, 20, '', church]],
  [930447514, [343, 563, '', stephen]],
]);
export const terraceStudy = new Map<number, number>();
for (const [id, part] of terrace) {
  newTownDesigns.set(id, [383, part, '', north]);
  terraceStudy.set(id, bute);
}
