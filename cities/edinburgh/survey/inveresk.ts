import { masonryStyle, type Batch } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { building } from '../mesh.ts';
import { local } from './frame.ts';

// NT3472. The east-west nave has a hipped slate roof. The tower is on
// the projecting southern bay, offset from the roof ridge by 11 metres.
export function invereskKirk(m: Batch, b: Building, y: number) {
  const stone = 0xa6987b,
    trim = 0xc0b296,
    slate = 0x454952,
    glass = 0x35404a;
  building(m, [b[0], b[1], 120, 0, 1, '', b[6]], [], false, { c: stone, r: [1, 120, 0, 0, 0] });
  const f = local(m, 11925.25, y, 435.2, 0.012);
  for (const side of [-1, 1]) {
    const a = f.p(-14.3, 12, side * 10.05),
      d = f.p(14.3, 12, side * 10.05);
    m.quad(a, d, f.p(5, 19, 0), f.p(-5, 19, 0), slate);
    m.tri(f.p(side * 14.3, 12, 10.05), f.p(side * 14.3, 12, -10.05), f.p(side * 5, 19, 0), slate);
    f.box(0, 11.6, side * 9.88, 28.2, 0.5, 0.5, trim);
    for (const x of [-10.6, -6.5, 6.5, 10.6]) {
      f.box(x, 2.3, side * 9.91, 2.03, 7.4, 0.39, trim);
      f.box(x, 2.52, side * 10.11, 1.67, 6.96, 0.15, glass);
      f.box(x, 2.52, side * 10.2, 0.08, 6.96, 0.05, trim);
      for (let j = 0; j < 6; j++) f.box(x, 3.35 + j, side * 10.2, 1.72, 0.065, 0.07, trim);
    }
    f.box(side * 16, 11.88, 0, 4.5, 0.44, 8.53, slate);
  }
  const t = local(m, 11925.3, y, 446.25, 0.012);
  t.box(0, 0, 0, 6.95, 18.3, 7.4, stone, masonryStyle);
  t.box(0, 18.3, 0, 5.75, 5.35, 5.75, stone, masonryStyle);
  t.shaft(0, 23.65, 0, 3.25, 3.13, 4.6, stone, 8);
  for (const [height, width] of [
    [6.9, 7.52],
    [11.6, 7.68],
    [15.8, 7.46],
    [18.1, 7.6],
    [23.52, 6.49],
  ] as const)
    t.box(0, height, 0, width, 0.45, width, trim);
  t.shaft(0, 28.12, 0, 3.48, 3.4, 0.51, trim, 8);
  t.shaft(0, 28.63, 0, 3.2, 0.13, 11.53, slate, 8);
  t.shaft(0, 40.16, 0, 0.095, 0.065, 1.08, trim, 6);
  t.box(0, 40.91, 0, 1.1, 0.09, 0.1, trim);
  for (let j = 0; j < 4; j++) {
    const face = local(m, 11925.3, y, 446.25, 0.012 + (j * Math.PI) / 2);
    face.box(0, 19.32, 2.91, 2.12, 3.61, 0.2, glass);
    for (let k = 0; k < 8; k++) face.box(0, 19.46 + k * 0.4, 3.04, 2.23, 0.1, 0.12, slate);
    face.box(0, 24.78, 2.91, 1.75, 2.46, 0.12, glass);
  }
  t.box(0, 0.17, 3.83, 2.67, 4.69, 0.46, 0x42372b);
  t.box(0, 5.07, 3.94, 3.75, 0.44, 0.78, trim);
  for (const x of [-2.58, -1.66, 1.66, 2.58]) t.shaft(x, 0, 3.87, 0.29, 0.26, 6.89, trim, 8);
}
