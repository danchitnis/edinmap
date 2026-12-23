// Offline additions to the mapped shells. Dimensions in metres are
// approximations from the footprint, surface survey and credited views.
// Keep these out of the housing classifier and web renderer.
import { type Batch, type V, masonryStyle } from '../../../shared/geometry.ts';
import type { Building, Detail } from '../data.ts';
import { building } from '../mesh.ts';
const stone = 0x948471,
  slate = 0x50525a,
  glass = 0x373739;
function frame(m: Batch, x: number, y: number, z: number, t: number) {
  const c = Math.cos(t),
    s = Math.sin(t);
  const point = (a: number, h: number, b: number): V => [
    x + a * c - b * s,
    y + h,
    z + a * s + b * c,
  ];
  function box(a: number, h: number, b: number, w: number, rise: number, d: number, col: number) {
    const [u, v, wz] = point(a, h, b);
    m.box(u, v, wz, w, rise, d, col, t, col === stone ? masonryStyle : 0);
  }
  function gable(a: number, b: number, w: number, d: number, h: number, rise: number) {
    const face = (side: number) =>
      [
        point(a - w / 2, h, b + (side * d) / 2),
        point(a, h + rise, b + (side * d) / 2),
        point(a + w / 2, h, b + (side * d) / 2),
      ] as const;
    const [l, p, r] = face(1),
      [u, q, v] = face(-1);
    m.tri(l, p, r, stone);
    m.tri(v, q, u, stone);
    m.quad(l, u, q, p, slate);
    m.quad(p, q, v, r, slate);
  }
  return { point, box, gable };
}
function keep(m: Batch, b: Building) {
  const y = b[1] / 10;
  const { box } = frame(m, 4005.75, y, 2820.65, -0.377);
  // The roof is almost hidden behind the low parapet. Narrow slits,
  // two gable stacks and a raised entrance replace the apartment grid.
  box(0, -4, 0, 10.36, 15.65, 7, 0xc3ac80);
  box(0, 11.65, 0, 10.38, 0.13, 7.02, 0xad986f);
  box(0, 11.79, 0, 9.5, 0.06, 6.1, slate);
  for (const sign of [-1, 1]) {
    box(sign * 4.83, 11.73, 0, 0.62, 1.06, 1.14, stone);
    box(sign * 4.83, 12.79, 0, 0.77, 0.14, 1.29, 0x726550);
    box(sign * 5.18, 8.24, 0.41, 0.08, 1.23, 0.49, glass);
    box(sign * 5.18, 5.1, -1.33, 0.08, 0.76, 0.19, glass);
    for (const x of [-3.25, 0.04, 3.3]) box(x, 9.12, sign * 3.5, 0.16, 0.76, 0.08, glass);
  }
  box(-0.28, 4.8, 3.5, 0.45, 0.74, 0.09, glass);
  box(2.5, 3.6, -3.5, 1.04, 2.05, 0.08, glass);
  box(2.5, 3.4, -4.21, 2.2, 0.23, 1.46, 0x675446);
  for (const x of [1.57, 3.36]) box(x, -0.35, -4.75, 0.18, 3.92, 0.18, 0x564533);
  box(2.5, 4.39, -4.86, 2.18, 0.12, 0.12, 0x675446);
  for (const x of [1.57, 2.5, 3.36]) box(x, 3.6, -4.86, 0.1, 0.85, 0.1, 0x675446);
  for (let i = 0; i < 18; i++)
    box(1.33 - i * 0.29, 3.2 - i * 0.2, -4.24, 0.31, 0.22, 1.24, 0x675446);
}
function kirk(m: Batch, b: Building, info: Detail) {
  const y = b[1] / 10,
    tower = info.tower!;
  const shell: Building = [...b];
  shell[3] = 0;
  building(m, shell, [], false, { r: [1, 94, 0, 0, 0], c: stone });
  const { box, point, gable } = frame(m, 4996.9, y, 2982.6, -0.445);
  // The peak sample is inset. Centre the tower on the projecting
  // rectangle at the west end of the surveyed ring.
  const bell = frame(m, ...point(-2.03, 0, 0.79), -0.445);
  const top = tower[5] / 10;
  bell.box(0, 0, 0, 5.9, top, 5.6, stone);
  for (const h of [9.7, 14.4, top - 0.6]) bell.box(0, h, 0, 6.21, 0.35, 5.94, 0x746e62);
  for (const side of [-1, 1]) {
    for (const a of [-2.68, 2.68]) {
      bell.box(a, top - 0.5, side * 2.55, 0.67, 1.1, 0.67, stone);
      m.tower(...bell.point(a, top + 0.6, side * 2.55), 0.48, 0, 1.51, stone, 4);
    }
    for (const offset of [-0.65, 0.65]) {
      bell.box(offset, 15.8, side * 2.8, 0.91, 3.86, 0.11, glass);
      bell.box(side * 2.95, 15.8, offset, 0.11, 3.86, 0.91, glass);
    }
  }
  for (const side of [-1, 1]) {
    for (const offset of [-0.65, 0.65]) {
      for (const h of [11.25, 15.8]) {
        const high = h === 15.8 ? 19.66 : 13.19;
        if (h < 15) bell.box(offset, h, side * 2.8, 0.91, high - h, 0.12, glass);
        bellTriangle(offset, side * 2.88, high);
      }
    }
    for (const a of [-1.54, 0, 1.54]) bell.box(a, top - 0.01, side * 2.62, 0.82, 0.41, 0.35, stone);
  }
  function bellTriangle(a: number, z: number, h: number) {
    m.tri(
      bell.point(a - 0.455, h, z),
      bell.point(a, h + 0.75, z),
      bell.point(a + 0.455, h, z),
      glass,
    );
  }
  for (const a of [7.03, 23.45]) gable(a, 6, 5.72, 8.53, 9.39, 3.08);
  // Paired projecting gables flank the taller tracery windows.
  for (const [a, z, door] of [
    [7.03, 10.21, true],
    [12.7, 9.07, false],
    [18, 9.07, false],
    [23.45, 10.21, true],
  ] as const) {
    box(a, 2.62, z, 2.57, 4.39, 0.14, glass);
    m.tri(
      point(a - 1.285, 7, z + 0.06),
      point(a, 8.89, z + 0.06),
      point(a + 1.285, 7, z + 0.06),
      glass,
    );
    for (const offset of [-0.46, 0.46]) box(a + offset, 2.6, z + 0.09, 0.13, 5.6, 0.12, stone);
    if (door) box(a, -0.14, z, 1.69, 2.78, 0.19, 0x941d1e);
  }
}
function inch(m: Batch, b: Building) {
  const y = b[1] / 10;
  building(m, b, [], false, { r: [1, 92, 0, 0, 0], l: 3, c: 0xa0907b });
  const { box, gable, point } = frame(m, 5169.2, y, 1710.2, -0.656);
  gable(7.7, -6.8, 15.4, 13.6, 9.2, 3.58);
  gable(22.45, -16.9, 14.45, 33.8, 9.2, 3.59);
  gable(11.6, -30, 8.1, 7.61, 9.2, 2.64);
  gable(25.86, -36.12, 7.39, 4.94, 9.2, 2.69);
  for (const a of [7.7, 22.45]) {
    box(a, 11.45, -0.51, 1.87, 2.64, 0.95, stone);
    box(a, 14.09, -0.51, 2.08, 0.21, 1.19, 0x756b5b);
  }
  // Panels follow the octagonal porch. Put the distinctive round
  // lights, sash and door on the outer faces only.
  const centre = point(0.69, 0, -12.22);
  // The mapped corner projects 3.5 m from the centre on the north
  // panel. Enclose it so the underlying shell cannot cut through a sash.
  const apothem = 3.6,
    half = apothem * Math.tan(Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const wall = frame(m, ...centre, -0.656 + (k * Math.PI) / 4);
    function panel(
      left: number,
      bottom: number,
      right: number,
      top: number,
      depth: number,
      col: number,
    ) {
      const p = (a: number, h: number) => wall.point(a, h, apothem + depth);
      m.quad(p(left, bottom), p(right, bottom), p(right, top), p(left, top), col);
    }
    panel(-half, -2, half, 10, 0, 0x968876);
    panel(-half, 9.51, half, 9.84, 0.02, 0x756956);
    if (k < 1 || k > 4) continue;
    const door = k === 2;
    const width = door ? 0.71 : 0.47;
    panel(-width, door ? -0.26 : 0.7, width, 2.58, 0.04, glass);
    panel(-0.51, 4.13, 0.51, 6.13, 0.04, glass);
    panel(-0.6, 4.03, 0.6, 4.17, 0.07, stone);
    panel(-0.04, 4.13, 0.04, 6.13, 0.08, stone);
    panel(-0.51, 5.1, 0.51, 5.18, 0.08, stone);
    const p = (a: number, h: number) => wall.point(a, h, apothem + 0.055);
    m.tri(p(-0.76, 6.15), p(0, 6.74), p(0.76, 6.15), 0x716656);
    for (let i = 0; i < 8; i++) {
      const at = (j: number) =>
        p(0.36 * Math.cos((j * Math.PI) / 4), 8.52 + 0.36 * Math.sin((j * Math.PI) / 4));
      m.tri(p(0, 8.52), at(i), at(i + 1), glass);
    }
  }
  m.tower(...point(0.69, 9.98, -12.22), 4.06, 2.94, 0.98, slate, 12);
  m.tower(...point(0.69, 10.96, -12.22), 2.94, 0, 1.12, slate, 12);
  m.tower(...point(0.69, 12, -12.22), 0.23, 0, 1.13, stone, 6);
  // Narrow return between the porch and the side gable.
  const wing = frame(m, ...point(-2.55, 0, -7.44), -0.656);
  wing.gable(0, 0, 5.15, 3.58, 9.16, 2.09);
  wing.box(0, 10.68, 1.52, 0.79, 1.52, 0.52, stone);
}
export function landmark(m: Batch, b: Building, info?: Detail) {
  const [id, base] = b;
  if (id !== 60951780 && id !== 123784434 && id !== 58265424) return false;
  if (id === 123784434 && !info?.tower) throw Error('Missing Liberton Kirk tower');
  m.anchor = base / 10;
  if (id === 60951780) keep(m, b);
  else if (id === 123784434) kirk(m, b, info!);
  else inch(m, b);
  return true;
}
