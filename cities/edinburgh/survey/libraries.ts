// George IV Bridge. Both front doors sit at the bridge level, well above
// the lower floors on the Cowgate side. Keep the surveyed lower envelopes.
import { type Batch, masonryStyle, type V } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { building } from '../mesh.ts';
import { local } from './frame.ts';

const trim = 0xb8a88f,
  stone = 0xa2927c,
  shadow = 0x695f52,
  glass = 0x405061,
  slate = 0x49494e,
  iron = 0x343735;
type Frame = ReturnType<typeof local>;
function windowBay(f: Frame, x: number, y: number, w: number, h: number, z: number) {
  f.box(x, y - 0.14, z, w + 0.32, h + 0.28, 0.18, trim);
  f.box(x, y, z + 0.11, w, h, 0.09, glass);
  f.box(x, y, z + 0.18, 0.085, h, 0.07, trim);
  for (let j = 1; j < 4; j++) f.box(x, y + (h * j) / 4, z + 0.18, w, 0.07, 0.07, trim);
  f.box(x, y - 0.18, z + 0.12, w + 0.45, 0.16, 0.4, stone);
}
function arch(m: Batch, f: Frame, x: number, y: number, z: number, r: number) {
  for (let j = 0; j < 12; j++) {
    const pt = (i: number, s: number): V => [
      x + s * Math.cos((i * Math.PI) / 12),
      y + s * Math.sin((i * Math.PI) / 12),
      z,
    ];
    m.tri(f.p(x, y, z), f.p(...pt(j, r)), f.p(...pt(j + 1, r)), glass);
    f.bar(pt(j, r), pt(j + 1, r), 0.155, trim);
    if (j % 3 === 0) f.bar([x, y, z + 0.04], pt(j, r), 0.04, stone);
  }
}
export function nationalLibrary(m: Batch, b: Building, y: number) {
  building(m, b, [], false, { c: stone });
  // The west wall is deliberately blind behind the seven reliefs.
  const f = local(m, 3159.9, 85.5, -977.35, Math.atan2(62.9, 19.8));
  const roof = y + b[2] / 10 - 85.5;
  f.box(0, -8, 0.16, 66, roof + 8, 0.44, stone, masonryStyle);
  for (const level of [0.4, 5.4, 6, roof - 1.2, roof - 0.55])
    f.box(0, level, 0.45, 66.3, 0.31, 0.68, trim);
  f.box(0, 0, 0.46, 6.4, 5.7, 0.68, shadow);
  f.box(0, 0.12, 0.85, 4.85, 4.9, 0.21, trim);
  f.box(0, 0.15, 0.99, 3.85, 4.48, 0.16, iron);
  f.box(0, 0.15, 1.12, 0.09, 4.48, 0.12, trim);
  for (const side of [-1, 1]) {
    for (let j = 1; j <= 5; j++) windowBay(f, side * (j * 4.25 + 1), 1.55, 2.3, 3, 0.51);
    const end = side * 28.2;
    f.box(end, -1, 0.53, 9.35, roof - 1.25, 1, stone, masonryStyle);
    for (let i = -1; i <= 1; i++) {
      windowBay(f, end + i * 2.95, 0.9, 1.8, 4.45, 1.04);
      f.box(end + i * 2.95, 6.45, 1.08, 2.05, 8.4, 0.22, trim);
      f.box(end + i * 2.95, 6.6, 1.23, 1.72, 8.1, 0.13, stone);
    }
    f.box(end, roof - 2.4, 0.58, 9.69, 0.32, 1.53, trim);
  }
  for (let i = -3; i <= 3; i++) {
    const x = i * 6;
    f.box(x, 6.23, 0.47, 3.24, 10.5, 0.42, trim);
    f.box(x, 6.47, 0.72, 2.8, 9.99, 0.12, shadow);
    f.box(x, 6.52, 0.82, 2.49, 9.87, 0.14, stone);
    f.shaft(x, 7.05, 1, 0.77, 0.44, 4.7, trim, 7);
    f.shaft(x, 11.75, 1, 0.44, 0.68, 1.67, trim, 7);
    f.shaft(x, 13.42, 1, 0.41, 0.32, 1.03, trim, 8);
    const side = i % 2 ? 1 : -1;
    f.bar([x - 0.58, 13.14, 1], [x + 0.3 * side, 11.73, 1.53], 0.22, trim);
    f.bar([x + 0.58, 13.14, 1], [x + 0.38 * side, 11.04, 1.55], 0.2, trim);
    f.box(x, 6.84, 1, 2, 0.27, 1.1, trim);
    for (let j = 0; j < 12; j++) {
      const p = (k: number): V => [
        x + 0.52 * Math.cos((k * Math.PI) / 6),
        15.37 + 0.52 * Math.sin((k * Math.PI) / 6),
        0.99,
      ];
      f.bar(p(j), p(j + 1), 0.1, trim);
    }
    if (i < 3) f.box(x + 3, 7.31, 0.88, 1.3, 8.74, 0.1, i % 2 ? 0x85534b : 0x436486);
  }
  const south = local(m, 3187.05, 85.5, -951.6, Math.atan2(-11.4, 34.5));
  south.box(0, -10, 0.2, 36.3, roof + 10, 0.48, stone, masonryStyle);
  for (const h of [0.4, 6, roof - 0.55]) south.box(0, h, 0.48, 36.6, 0.3, 0.76, trim);
  for (let j = -4; j <= 4; j++) {
    windowBay(south, j * 3.94, 1, 2, 4.01, 0.56);
    windowBay(south, j * 3.94, -5, 2, 3.8, 0.56);
    south.box(j * 3.94, 6.9, 0.46, 2.7, 8.71, 0.35, trim);
    south.box(j * 3.94, 7.1, 0.68, 2.31, 8.32, 0.15, stone);
  }
  for (const x of [-14, 0, 14]) f.shaft(x, roof, -10, 5.4, 4.9, 0.86, 0x879396, 18);
}
export function centralLibrary(m: Batch, b: Building, y: number) {
  const ash = 0x8e806d;
  building(m, [b[0], b[1], 303, 2, 1, '', b[6]], [], false, { c: ash, r: [2, 303, 33, 0, 0] });
  const f = local(m, 3140.85, 85.2, -946.85, Math.atan2(-17.5, -5.5));
  const cornice = y + 26.9 - 85.2;
  f.box(0, -2, 0.13, 18.35, cornice + 2, 0.45, ash, masonryStyle);
  for (const h of [0.2, 5.8, 6.14, cornice - 0.5, cornice])
    f.box(0, h, 0.42, 18.66, 0.26, 0.86, trim);
  for (const x of [-5.24, 0, 5.24]) {
    windowBay(f, x, 1.22, 3.42, 2.52, 0.58);
    arch(m, f, x, 3.74, 0.8, 1.71);
    windowBay(f, x, 7.03, 3.29, 5.01, 0.57);
    f.box(x, 12.1, 0.58, 3.85, 0.29, 0.75, trim);
  }
  f.box(0, 0.27, 0.94, 3.75, 3.22, 0.24, shadow);
  f.box(0, 0.32, 1.12, 3.2, 2.82, 0.16, 0x77462b);
  f.box(0, 0.32, 1.24, 0.1, 2.82, 0.08, iron);
  for (let i = 0; i < 3; i++) f.box(0, i * 0.11, 1.6 - i * 0.25, 4.9 - i * 0.32, 0.11, 1.4, trim);
  for (const x of [-8.25, -2.62, 2.62, 8.25]) {
    f.box(x, 0.2, 0.62, 0.59, cornice - 0.3, 0.65, stone);
    f.box(x, 12, 0.6, 1.02, 0.88, 0.88, trim);
  }
  for (const side of [-1, 1]) {
    const x = side * 8.45;
    f.shaft(x, 0.12, 0.2, 1.36, 1.27, 12.8, ash, 8);
    for (const h of [1.2, 5.9, 7.1, 12.39]) f.shaft(x, h, 0.2, 1.49, 1.48, 0.19, trim, 8);
    for (const h of [1.73, 7.42]) windowBay(f, x, h, 1.04, 3.23, 1.53);
    f.shaft(x, 12.92, 0.2, 1.55, 1.58, 0.55, trim, 8);
    f.shaft(x, 13.47, 0.2, 1.6, 0.28, 3.48, slate, 8);
    f.shaft(x, 16.95, 0.2, 0.18, 0.09, 0.95, iron);
    f.box(side * 2.86, 0, 3.15, 1, 1.85, 1, trim);
    f.shaft(side * 2.86, 1.85, 3.15, 0.16, 0.1, 1.62, iron);
    f.shaft(side * 2.86, 3.47, 3.15, 0.24, 0.41, 0.68, 0xdacda2, 6);
    f.shaft(side * 2.86, 4.15, 3.15, 0.52, 0, 0.4, iron, 6);
    for (let j = 0; j < 12; j++)
      f.box(side * (3.48 + j * 0.44), 0.17, 3.15, 0.062, 1.4, 0.09, iron);
    f.box(side * 5.96, 1.44, 3.15, 5.37, 0.09, 0.12, iron);
  }
  // South return on the descent towards the Cowgate.
  const south = local(m, 3129.7, 85.2, -933.8, Math.atan2(-8.6, 27.8));
  for (const h of [-0.2, 5.8, 12.92]) south.box(0, h, 0.25, 29.5, 0.36, 0.78, trim);
  south.box(0, -4, 0.13, 29, 17, 0.48, ash, masonryStyle);
  for (let j = -3; j <= 3; j++) {
    windowBay(south, j * 3.84, 1.15, 2.24, 3.5, 0.55);
    windowBay(south, j * 3.84, 7.03, 2.51, 4.76, 0.55);
    south.box(j * 3.84, 11.82, 0.61, 2.99, 0.26, 0.79, trim);
  }
  // Dormered slate roof and lantern on the southern corner.
  for (const x of [-5, 0, 5]) {
    f.box(x, 13.5, -1.4, 2.86, 2.92, 3.3, ash);
    windowBay(f, x, 13.82, 1.41, 2, 0.32);
    f.shaft(x, 16.42, -1.4, 2.32, 0, 1.81, slate, 4);
  }
  f.shaft(-5.4, 16, -6, 1.02, 0.95, 2.1, ash, 8);
  f.shaft(-5.4, 18.1, -6, 1.14, 0.4, 1.37, slate, 8);
  f.shaft(-5.4, 19.47, -6, 0.38, 0.18, 0.98, trim);
}
