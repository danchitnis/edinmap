// OSM 78089638. The axis follows the four pairs of buttress feet, in metres.
// LB27829 fixes the height. Gallery levels and ornament are estimates from
// the two front elevations and the garden views credited in studies.json.
import type { Batch, V } from '../../../shared/geometry.ts';
import type { Building } from '../data.ts';
import { local } from './frame.ts';

import { scott } from './scottSite.ts';
const { axis, x, z } = scott;
const stone = 0x514841,
  rib = 0x736253,
  pale = 0xa68b69,
  shadow = 0x302e2d;
const marble = 0xe1dfd6,
  fold = 0xbdbbb3;
const sides = [-1, 1] as const;
type Frame = ReturnType<typeof local>;

// Two curved springers meeting in a point. Fill the spandrel on both faces
// and line the soffit, leaving the passage and the upper galleries hollow.
function arch(
  m: Batch,
  f: Frame,
  width: number,
  spring: number,
  apex: number,
  deck: number,
  depth: number,
) {
  const radius = (width * width + (apex - spring) ** 2) / (2 * width);
  const angle = Math.asin((apex - spring) / radius);
  for (const sign of sides) {
    const at = (i: number, z: number): V => [
      sign * (width - radius * (1 - Math.cos((angle * i) / 7))),
      spring + radius * Math.sin((angle * i) / 7),
      z,
    ];
    for (let i = 0; i < 7; i++) {
      const a = at(i, -depth),
        b = at(i + 1, -depth),
        c = at(i + 1, depth),
        d = at(i, depth);
      m.quad(f.p(...a), f.p(...b), f.p(...c), f.p(...d), shadow);
      for (const [u, v] of [
        [a, b],
        [d, c],
      ] as const) {
        m.quad(f.p(...u), f.p(...v), f.p(v[0], deck, v[2]), f.p(u[0], deck, u[2]), stone);
        f.bar(u, v, 0.11, rib);
      }
      f.bar(at(i, 0), at(i + 1, 0), 0.1, stone);
    }
  }
}

// The seated marble group faces Princes Street. Simplified carved volumes
// reproduce the silhouette of the plaid, book and reclining hound.
function sculpture(m: Batch, f: Frame) {
  const { shaft, box, bar, p } = f;
  shaft(0, -2.9, 0, 1.87, 1.87, 4.35, stone, 8);
  shaft(0, 1.45, 0, 1.98, 1.93, 0.22, rib, 8);
  shaft(0, 1.67, 0, 1.65, 1.56, 0.27, marble, 10);
  shaft(0, 1.93, 0.34, 1.14, 0.78, 1.53, fold);
  shaft(0, 3.33, 0.25, 0.69, 0.82, 1.08, marble);
  shaft(0, 4.41, 0.25, 0.82, 0.32, 0.27, marble);
  shaft(0, 4.6, 0.07, 0.24, 0.36, 0.28, marble);
  shaft(0, 4.87, 0.07, 0.36, 0.34, 0.39, marble);
  shaft(0, 5.26, 0.07, 0.34, 0.14, 0.15, fold);
  bar([0, 5.09, -0.22], [0, 4.96, -0.34], 0.065, marble, 0.047);
  for (const s of sides) {
    bar([s * 0.05, 5.09, -0.27], [s * 0.23, 5.07, -0.18], 0.032, fold);
    bar([s * 0.25, 4.65, 0.05], [s * 0.08, 4.02, -0.48], 0.1, fold);
    bar([s * 0.58, 4.37, 0.13], [s * 0.19, 3.93, -0.49], 0.115, marble);
    bar([s * 0.29, 5.22, 0.01], [s * 0.3, 4.98, 0.1], 0.125, fold, 0.08);
  }
  bar([-1.15, 2.92, 0.36], [-1.31, 2.69, 0.43], 0.13, fold, 0.08);
  bar([-1.17, 2.24, -0.36], [-1.04, 2.02, -0.94], 0.18, fold, 0.11);
  for (const s of sides) {
    const k = s * 0.36;
    bar([k, 3.28, 0.34], [k, 3.06, -0.68], 0.49, marble, 0.39);
    bar([k, 3.09, -0.68], [k, 2.05, -0.78], 0.33, marble, 0.19);
    box(k - 0.18, 1.97, -1, 0.36, 0.21, 0.53, marble);
    bar([s * 0.59, 4.36, 0.23], [s * 0.69, 3.74, -0.08], 0.3, marble, 0.23);
    bar([s * 0.69, 3.74, -0.08], [s * 0.13, 3.72, -0.56], 0.23, marble, 0.14);
  }
  box(0, 3.28, -0.61, 0.54, 0.46, 0.16, fold);
  for (const h of [2.55, 2.85, 3.15]) bar([-0.84, h, 0.44], [0.46, h + 0.24, -0.91], 0.14, fold);
  bar([-1.03, 2.18, 0.66], [-1.11, 2.21, -0.72], 0.39, marble, 0.25);
  bar([-1.07, 2.21, 0.53], [-1.16, 2.93, 0.37], 0.3, marble, 0.17);
  bar([-1.16, 2.93, 0.37], [-0.88, 3.07, 0.06], 0.21, marble, 0.1);
  m.tri(p(-1.26, 2.93, 0.45), p(-1.15, 3.19, 0.48), p(-1.03, 2.94, 0.26), fold);
}

export function scottMonument(m: Batch, _b: Building, y: number) {
  const frame = (angle: number) => local(m, x, y, z, axis + angle);
  const f = frame(0);
  f.box(0, -2.82, 0, 2 * scott.deck, 2.89, 2 * scott.deck, 0x837568);
  // A closed vault over the central crossing, with diagonal stone ribs.
  m.quad(f.p(-4, 16.12, -4), f.p(4, 16.12, -4), f.p(4, 16.12, 4), f.p(-4, 16.12, 4), stone);
  for (const sign of sides) f.bar([-4, 16.1, sign * 4], [4, 16.1, -sign * 4], 0.13, rib);
  function pinnacle(u: number, v: number, h: number, r: number, rise: number) {
    f.shaft(u, h, v, r, r * 0.82, rise * 0.44, stone, 8);
    f.shaft(u, h + rise * 0.43, v, r * 1.06, r * 0.92, rise * 0.06, rib, 8);
    f.shaft(u, h + rise * 0.49, v, r * 0.83, 0.05, rise * 0.49, stone, 8);
    for (const k of [0.6, 0.71, 0.82, 0.93]) {
      const size = (1.14 - k) * r * 1.4;
      f.shaft(u, h + rise * k, v, size, size * 0.78, rise * 0.025, rib, 6);
    }
    f.shaft(u, h + rise * 0.96, v, 0.16 * r, 0, rise * 0.04, pale, 6);
  }
  // Four paired piers. The diagonal flyers have a curved underside and
  // a separate sloping weathering above the arch.
  for (let i = 0; i < 4; i++) {
    const angle = (i * Math.PI) / 2,
      a = frame(angle),
      diagonal = frame(angle + Math.PI / 4);
    const u = 6.87 * Math.cos(angle) - 6.87 * Math.sin(angle);
    const v = 6.87 * Math.cos(angle) + 6.87 * Math.sin(angle);
    for (let j = 0; j < scott.steps; j++) {
      const level = -(j + 1) * scott.rise;
      m.anchor = y + level;
      a.box(
        0,
        level - 2,
        scott.deck + scott.tread * (j + 0.5),
        6.2,
        2.09,
        scott.tread + 0.01,
        j % 2 ? 0x867769 : 0x908173,
      );
    }
    m.anchor = y;
    a.box(5.96, -3.6, 5.96, 5.64, 3.66, 5.64, stone);
    a.box(5.96, -0.18, 5.96, 5.85, 0.32, 5.85, rib);
    a.shaft(4.9, -3.8, 4.9, 2.19, 2.12, 19.95, stone, 8);
    a.shaft(6.87, -3.8, 6.87, 1.97, 1.59, 19.95, rib, 8);
    for (const h of [-0.1, 0.27, 11.5, 15.77, 16.11]) {
      a.shaft(4.9, h, 4.9, 2.25, 2.28, 0.19, rib, 8);
      a.shaft(6.87, h, 6.87, 2.05, 1.98, 0.21, h > 15 ? pale : stone, 8);
    }
    for (let j = 0; j < 8; j++) {
      const t = (j * Math.PI) / 4;
      const dx = Math.cos(t),
        dz = Math.sin(t);
      a.bar(
        [4.9 + dx * 2.08, 0, 4.9 + dz * 2.08],
        [4.9 + dx * 2.08, 16, 4.9 + dz * 2.08],
        0.18,
        rib,
      );
      a.bar(
        [6.87 + dx * 1.86, 0, 6.87 + dz * 1.86],
        [6.87 + dx * 1.57, 16, 6.87 + dz * 1.57],
        0.14,
        stone,
      );
    }
    const face = local(m, ...a.p(0, 0, 4.9), axis + angle);
    arch(m, face, 3.1, 11.55, 15.78, 16.35, 1.12);
    face.box(0, 16.29, 0, 8.1, 0.26, 2.55, rib);
    for (const u of [-1, 0, 1]) {
      const h = 17.47 - Math.abs(u) * 0.61;
      face.shaft(u, 16.44, 1.18, 0.27, 0.27, h - 16.44, shadow, 6);
      face.shaft(u, h, 1.18, 0.31, 0, 0.57, rib, 6);
    }
    for (const sign of sides) {
      face.bar([sign * 3.67, 16.25, 1.18], [0, 19.12, 1.18], 0.19, pale);
      m.tri(
        face.p(sign * 3.67, 16.25, 1.13),
        face.p(0, 19.12, 1.13),
        face.p(0, 16.25, 1.13),
        stone,
      );
      face.bar([sign * 3.1, -1, 1.12], [sign * 3.1, 11.55, 1.12], 0.13, rib);
    }
    for (let k = 0; k < 7; k++) {
      const point = (t: number): V => [
        8.94 - 5.4 * (1 - Math.cos(t * 1.5)),
        16.14 + 5.19 * Math.sin(t * 1.5),
        0,
      ];
      diagonal.bar(point(k / 7), point((k + 1) / 7), 0.33, rib);
    }
    diagonal.bar([9.4, 18.23, 0], [3.29, 22.11, 0], 0.24, stone);
    for (let k = 0; k < 8; k++)
      diagonal.shaft(8.9 - k * 0.7, 18.62 + k * 0.44, 0, 0.16, 0.05, 0.52, rib, 5);
    pinnacle(u, v, 16.18, 1.31, 12.82);
    pinnacle(u * 0.69, v * 0.69, 16.24, 0.56, 5.1);
  }
  f.shaft(0, 16.16, 0, 6.91, 4.18, 2.28, stone, 8);
  f.shaft(0, 18.34, 0, 4.24, 3.66, 9.17, stone, 8);
  // The museum has dark glazed lancets. Above it the sky is visible
  // between the ribs, including through the narrow upper lantern.
  for (let j = 0; j < 8; j++) {
    const angle = (j * Math.PI) / 4,
      a = frame(angle);
    a.bar([-0.94, 18.21, 3.96], [0, 18.21, 3.96], 0.12, rib);
    a.bar([0, 18.21, 3.96], [0, 25.85, 3.55], 0.86, shadow, 0.75);
    for (const s of sides) {
      a.bar([s * 0.72, 18.1, 3.92], [s * 0.72, 24.11, 3.69], 0.13, rib);
      a.bar([s * 0.72, 24.11, 3.69], [0, 25.96, 3.52], 0.13, pale);
    }
    a.bar([0, 18.6, 4.1], [0, 25.8, 3.75], 0.08, rib);
  }
  for (const [base, top, radius, next] of [
    [27.35, 38.34, 3.58, 2.89],
    [38.34, 44.26, 2.89, 2.19],
    [44.26, 50.68, 2.19, 1.53],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      const angle = (i * Math.PI) / 4;
      const a = frame(angle),
        h = top - base;
      a.bar([radius, base, 0], [next, top, 0], 0.59, stone, 0.48);
      a.bar([radius + 0.47, base, 0], [next + 0.39, top, 0], 0.13, rib);
      const mid = frame(angle + Math.PI / 8);
      for (const s of sides)
        mid.bar(
          [next * 0.38 * s, top - h * 0.43, next * 0.98],
          [0, top - 0.42, next * 0.92],
          0.32,
          stone,
        );
      if (!(i % 2))
        pinnacle(radius * Math.cos(angle), radius * Math.sin(angle), base, 0.55, h * 0.63);
    }
  }
  for (const [height, r] of [
    [27.3, 3.98],
    [38.32, 3.35],
    [44.2, 2.49],
    [50.52, 1.99],
  ] as const) {
    f.shaft(0, height - 0.46, 0, r * 0.84, r, 0.46, rib, 8);
    f.shaft(0, height, 0, r, r, 0.17, pale, 8);
    for (let i = 0; i < 8; i++) {
      const a = frame((i * Math.PI) / 4);
      a.bar([r, height, 0], [r, height + 0.96, 0], 0.15, stone);
      a.bar([r, height + 0.9, 0], [r * 0.707, height + 0.9, r * 0.707], 0.09, rib);
    }
  }
  f.shaft(0, 50.61, 0, 1.44, 1.08, 3.62, stone, 8);
  f.shaft(0, 54.21, 0, 1.24, 0.08, 6.32, stone, 8);
  for (let i = 0; i < 10; i++) {
    const r = 1.42 - i * 0.13;
    f.shaft(0, 54.22 + i * 0.64, 0, r, r * 0.79, 0.22, rib, 8);
  }
  f.shaft(0, 60.32, 0, 0.19, 0, 0.68, pale, 8);
  sculpture(m, f);
}
