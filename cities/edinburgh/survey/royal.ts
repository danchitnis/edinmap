import { scottMonument } from './scott.ts';
import { muirhouse } from './muirhouse.ts';
import { conferenceCentre } from './conference.ts';
import { invereskKirk } from './inveresk.ts';
import { airportTower, airportTerminal, airportParking } from './airport.ts';
import { newTownDesigns, type StudyDesign } from './newtown.ts';
import { academy, nationalGallery } from './galleries.ts';
import { local } from './frame.ts';
import { nationalLibrary, centralLibrary } from './libraries.ts';
// Measured footprint coordinates are local metres. Heights and ornament are
// interpretations of the views in studies.json.
import { type Batch, type V, masonryStyle } from '../../../shared/geometry.ts';
import type { Opening } from '../access.ts';
import type { Building } from '../data.ts';
import { building } from '../mesh.ts';
const stone = 0xa0917b,
  ash = 0xb5a488,
  slate = 0x454952,
  glass = 0x344251,
  gold = 0xe3b95b,
  iron = 0x464644,
  ivory = 0xe9e5da;
const pi = Math.PI;
function palace(m: Batch, b: Building, y: number) {
  const ochre = 0x978169;
  // Use traditional punched openings instead of the default curtain wall.
  building(m, [b[0], b[1], b[2], 2, 1, '', b[6]], [], false, { c: ochre, r: [3, 201, 0, 0, 0] });
  // West forecourt, paired square towers with two small cylindrical turrets each.
  const { box, shaft } = local(m, 4388.9, y, -1415, -0.274);
  for (const side of [-1, 1]) {
    const a = side * 24;
    box(-5, 0, a, 13.1, 21.8, 12.7, ochre, masonryStyle);
    for (const h of [2, 7, 12.6, 18]) {
      for (const dz of [-1.15, 1.15]) {
        box(-11.64, h, a + dz, 0.24, 1.88, 1.14, glass);
        box(-11.79, h - 0.15, a + dz, 0.23, 0.17, 1.42, ash);
        box(-11.78, h + 0.82, a + dz, 0.15, 0.1, 1.16, ash);
        box(-11.78, h, a + dz, 0.15, 1.88, 0.075, ash);
      }
    }
    for (let i = -2; i <= 2; i++) box(-11, 22.1, a + i * 2.45, 1.15, 0.71, 1.24, ochre);
    box(-5, 22.1, a, 10, 0.85, 10, slate);
    box(-5, 21.6, a, 13.7, 0.52, 13.3, ash);
    for (const q of [-1, 1]) {
      const v = a + q * 5.45;
      shaft(-11, 0.1, v, 2.54, 2.54, 22.6, ochre, 16);
      for (const h of [5.2, 10.9, 16.5, 21.7, 22.5]) shaft(-11, h, v, 2.73, 2.74, 0.34, ash, 16);
      shaft(-11, 22.9, v, 2.91, 0.32, 4.7, slate, 16);
      shaft(-11, 27.6, v, 0.14, 0.08, 1.4, gold);
      for (const h of [2, 7, 12.6, 18]) box(-13.51, h, v, 0.22, 1.83, 0.82, glass);
    }
  }
  for (const side of [-1, 1])
    for (let i = 1; i <= 4; i++) {
      const v = side * i * 3.9;
      box(0.5, 20, v, 1.3, 2.6, 1.45, ochre);
      box(0.5, 22.58, v, 1.7, 0.33, 1.8, ash);
    }
  box(-1.7, 0.1, 0, 3.6, 13, 8.8, ochre, masonryStyle);
  box(-3.6, 0.08, 0, 0.26, 6, 4.15, 0x33271d);
  for (const side of [-1, 1]) shaft(-3.68, 0, side * 2.95, 0.44, 0.37, 7.5, ash);
  box(-3.6, 7.45, 0, 1.15, 0.64, 8.9, ash);
  box(-3.57, 8.4, 0, 0.28, 3.4, 2.05, glass);
  shaft(-1, 20, 0, 1.48, 1.12, 3.2, stone);
  shaft(-1, 23.2, 0, 1.6, 0, 3, slate);
}
function parliament(m: Batch, b: Building, y: number) {
  building(m, [b[0], b[1], b[2], 0, 1, '', b[6]], [], false, { c: 0xbdbcb3, r: [3, 194, 0, 0, 0] });
  // Projecting timber-lined window recesses on the other long elevations.
  const outline = b[6][0]!;
  let area = 0;
  for (let i = 0; i < outline.length; i += 2) {
    const j = (i + 2) % outline.length;
    area += outline[i]! * outline[j + 1]! - outline[i + 1]! * outline[j]!;
  }
  const outward = -Math.sign(area);

  for (let i = 0; i < outline.length; i += 2) {
    const j = (i + 2) % outline.length,
      x = outline[i]! / 10,
      z = outline[i + 1]! / 10;
    const dx = outline[j]! / 10 - x,
      dz = outline[j + 1]! / 10 - z,
      len = Math.hypot(dx, dz);
    if (len < 6 || (x > 4260 && z < -1330)) continue;
    const f = local(m, x, y, z, Math.atan2(dz, dx));
    for (let a = 2.4; a < len - 1.7; a += 4.6)
      for (let l = 0; l < 4; l++) {
        const h = 2 + l * 4.2;
        // Flat reveals share a wall plane. Only the lintel needs a projection.
        const panel = (u: number, v: number, lo: number, hi: number, d: number, col: number) => {
          const w = d * outward;
          m.quad(
            f.p(a + u, h + lo, w),
            f.p(a + v, h + lo, w),
            f.p(a + v, h + hi, w),
            f.p(a + u, h + hi, w),
            col,
          );
        };
        panel(-1.8, 1.8, 0, 2.45, 0.18, 0xa18c66);
        panel(-1.62, 1.62, 0.17, 2.25, 0.2, glass);
        panel(-1.8, -1.05, 0, 2.7, 0.24, 0x777d7f);
        f.box(a, h + 2.36, 0, 3.84, 0.29, 0.79, ivory);
        const v = outward * 0.31;
        m.quad(
          f.p(a - 1.4, h, v),
          f.p(a + 1.78, h + 2.65, v),
          f.p(a + 1.78, h + 2.85, v),
          f.p(a - 1.4, h + 0.2, v),
          ivory,
        );
      }
  }
  const { box, bar } = local(m, 4273.6, y, -1362, -0.263);
  // The public entrance follows the long east face on Horse Wynd.
  box(0.12, 0.12, 0, 0.52, 6.4, 53, glass);
  for (let i = -5; i <= 5; i++) {
    const z = i * 4.8;
    bar([6, 0, z], [9, 7.4, z + 1.6], 0.26, ivory, 0.15);
    bar([6, 0, z], [3, 6.6, z - 1.6], 0.28, ivory, 0.18);
    bar([-0.8, 6, z], [10, 7.55, z], 0.24, ivory);
    box(0.53, 0, z, 0.68, 6, 0.28, 0x936644);
  }
  for (let i = 0; i < 12; i++)
    box(0.2 + i * 0.82, 6 + i * 0.117, 0, 0.24, 0.22, 49, i % 3 ? 0x9d7652 : ivory);
  for (let j = 0; j < 3; j++)
    for (let i = -5; i <= 5; i++) {
      const z = i * 4.65,
        h = 8.2 + j * 3.5;
      box(0.42, h, z, 0.36, 2.5, 3.85, 0x91664a);
      box(0.65, h + 0.18, z, 0.25, 2.08, 3.45, glass);
      bar([0.87, h, z - 2], [0.87, h + 2.65, z + 2], 0.12, ivory);
      box(0.98, h + 2.61, z, 0.38, 0.18, 4.25, ivory);
    }
  // Curved rooflights over the separate leaf-shaped wings.
  for (const [x, z, t, w] of [
    [4252, -1360, -0.24, 12],
    [4235, -1310, 0.2, 7],
    [4202, -1325, 0.54, 6],
    [4182, -1341, 0.88, 5],
  ] as const) {
    const f = local(m, x, y + 19.35, z, t);
    const rim = (i: number): V =>
      f.p(w * Math.cos((i * pi) / 12), 0.22, 19 * Math.sin((i * pi) / 12));
    for (let i = 0; i < 24; i++)
      m.tri(rim(i), rim(i + 1), f.p(0, 3.9, 0), i % 2 ? 0x9cabb0 : 0x818e93);
    f.bar([0, 4, -9], [0, 4, 9], 0.26, ivory);
  }
}
function earth(m: Batch, b: Building, y: number) {
  const f = local(m, 4259, y, -1178, -0.58);
  building(m, [b[0], b[1], 69, 0, 1, '', b[6]], [], false, { r: [3, 69, 0, 0, 0], c: 0x416275 });
  // Scalloped tensile roof. Low points sit on the perimeter posts.
  function skin(i: number, j: number): V {
    const t = (i * pi) / 32,
      r = j / 6;
    return f.p(
      44 * r * Math.cos(t),
      15 - 5 * r * r + 2.7 * r * r * Math.cos(8 * t),
      20 * r * Math.sin(t),
    );
  }
  for (let i = 0; i < 64; i++)
    for (let j = 1; j <= 6; j++) {
      m.quad(
        skin(i, j - 1),
        skin(i + 1, j - 1),
        skin(i + 1, j),
        skin(i, j),
        i % 8 === 0 ? 0xc4c7c7 : 0xe9ebeb,
      );
    }
  for (let i = 0; i < 8; i++) {
    const a = (i * pi) / 4,
      u = Math.cos(a),
      v = Math.sin(a);
    f.bar([38 * u, 0, 15 * v], [45 * u, 13.2, 21 * v], 0.31, ivory, 0.17);
    f.bar([45 * u, 13.2, 21 * v], [18 * Math.sign(u), 23, 0], 0.086, iron);
    f.bar([45 * u, 13.2, 21 * v], [47 * u, 0, 23 * v], 0.08, iron);
  }
  for (const side of [-1, 1]) {
    f.bar([15 * side, 7, 0], [18 * side, 24, 0], 0.55, ivory, 0.18);
    for (let i = -4; i <= 4; i++) f.bar([i * 7, 0, side * 15], [i * 7, 9, side * 17], 0.16, ivory);
  }
}
function chambers(m: Batch, b: Building, y: number, openings?: Opening[]) {
  // Open the street screen while keeping the wings and inner courtyard.
  const outer = b[6][0]!,
    inner = b[6][1]!;
  const cut = (ring: number[], x: number, z: number) => {
    const i = ring.findIndex((v, j) => j % 2 === 0 && v === x && ring[j + 1] === z);
    if (i < 0) throw Error('Chambers footprint changed');
    return i;
  };
  const start = cut(outer, 32506, -11222),
    end = cut(outer, 32945, -11299);
  const a = cut(inner, 32584, -11305),
    c = cut(inner, 32847, -11350);
  const u = [
    ...outer.slice(0, start + 2),
    32589,
    -11237,
    ...inner.slice(a),
    ...inner.slice(0, c + 2),
    32835,
    -11279,
    ...outer.slice(end),
  ];
  // The hand-built screen already spans the High Street entrances.
  // Only line the passage that continues through the back of the U.
  const rear = openings?.filter(([ring]) => ring.some((v, i) => i % 2 === 1 && v < -11380));
  building(
    m,
    [b[0], b[1], 274, 2, 1, '', [u]],
    [],
    true,
    { c: 0xa3957e },
    undefined,
    undefined,
    undefined,
    rear,
  );
  const f = local(m, 3272.55, y + 4.35, -1126.2, -0.174);
  for (let i = 0; i <= 7; i++) {
    const x = (i - 3.5) * 3.82;
    f.box(x, -0.8, -1, 1.01, 5.1, 3, stone, masonryStyle);
    f.box(x, 4.25, -1, 1.34, 0.34, 3.3, ash);
    if (i === 7) break;
    for (let j = 0; j < 14; j++) {
      const t = (pi * j) / 14,
        h = Math.sin(t) * 1.47 + 4.5;
      f.box(x + 1.91 - 1.48 * Math.cos(t), h, -1, 0.39, 6.46 - h, 3, stone);
    }
  }
  f.box(0, 6.42, -1, 28.5, 0.52, 3.53, ash);
  for (let i = -39; i <= 39; i++) f.box(i * 0.35, 6.94, -0.15, 0.17, 0.82, 0.24, stone);
  f.box(0, 7.74, -0.15, 28.5, 0.18, 0.42, ash);
  f.shaft(0, 7.9, -0.15, 0.12, 0.08, 3.6, iron);
  f.box(0, 11, -0.14, 0.28, 0.46, 0.31, gold);
}
function cross(m: Batch, y: number) {
  const { shaft, bar, box } = local(m, 3271.7, y, -1097.4, 0.25);
  const rock = 0x826e55;
  shaft(0, -0.28, 0, 2.4, 2.4, 0.55, stone, 8);
  shaft(0, 0.25, 0, 2.15, 2.15, 3.14, rock, 8);
  shaft(0, 3.35, 0, 2.3, 2.37, 0.36, stone, 8);
  shaft(0, 3.7, 0, 2.21, 2.21, 0.85, rock, 8);
  shaft(0, 4.54, 0, 2.35, 2.35, 0.18, ash, 8);
  for (let i = 0; i < 8; i++) {
    const a = (pi * (i + 0.5)) / 4;
    const f = local(
      m,
      3271.7 + Math.cos(a + 0.25) * 2.02,
      y,
      -1097.4 + Math.sin(a + 0.25) * 2.02,
      a + 0.25 - pi / 2,
    );
    f.box(0, 0.25, 0, 1, 2.28, 0.1, i === 3 ? 0x312923 : 0x665645);
    for (const s of [-1, 1]) f.shaft(s * 0.62, 0.24, 0, 0.12, 0.12, 2.65, ash, 6);
    for (let j = -3; j <= 3; j++)
      f.box(0.165 * j, 2.92 - 0.14 * Math.abs(j), 0.04, 0.18, 0.21, 0.23, ash);
    f.box(0, 3.77, 0.068, 0.73, 0.65, 0.15, gold);
    f.box(0, 3.84, 0.16, 0.58, 0.52, 0.06, i % 2 ? 0x375678 : 0x923831);
    f.box(0, 3.95, 0.2, 0.18, 0.28, 0.07, ivory);
  }
  shaft(0, 4, 0, 0.51, 0.3, 5.8, stone, 8);
  shaft(0, 9.65, 0, 0.39, 0.75, 0.54, rock, 8);
  shaft(0, 10.18, 0, 0.76, 0.74, 0.14, gold, 8);
  // Seated unicorn with raised forelegs, gilded mane, horn and saltire.
  shaft(0.15, 10.3, 0, 0.4, 0.32, 0.57, ivory);
  bar([0.16, 10.55, 0], [-0.27, 11.52, 0], 0.42, ivory, 0.23);
  bar([-0.21, 11.46, 0], [-0.71, 11.36, 0], 0.25, ivory, 0.115);
  bar([-0.41, 11.62, 0], [-0.97, 11.94, 0], 0.07, gold, 0);
  bar([-0.17, 11.69, 0], [0.19, 11.04, 0], 0.15, gold, 0.12);
  for (const s of [-1, 1]) {
    bar([-0.19, 11, s * 0.2], [-0.62, 10.93, s * 0.22], 0.105, ivory, 0.073);
    bar([-0.62, 10.93, s * 0.22], [-0.72, 11.16, s * 0.15], 0.086, gold, 0.06);
    bar([-0.18, 11.6, s * 0.12], [-0.12, 11.86, s * 0.16], 0.075, ivory, 0.01);
  }
  bar([0.4, 10.58, 0], [0.79, 10.34, 0], 0.14, gold, 0.055);
  box(-0.75, 10.31, 0, 0.055, 2.74, 0.055, iron);
  box(-1.19, 12.23, 0, 0.89, 0.62, 0.04, 0x335a96);
  for (const s of [-1, 1]) bar([-1.63, 12.84, 0.037 * s], [-0.76, 12.22, 0.037 * s], 0.045, ivory);
  for (const s of [-1, 1]) bar([-1.63, 12.22, 0.037 * s], [-0.76, 12.84, 0.037 * s], 0.045, ivory);
}
function cathedral(m: Batch, b: Building, y: number) {
  const rock = 0x998872;
  const f = local(m, 3230, y, -1079, -0.15);
  building(m, [b[0], b[1], 167, 0, 1, '', b[6]], [], false, { r: [3, 167, 0, 0, 0], c: rock });
  for (const s of [-1, 1]) {
    m.quad(f.p(-32, 16.7, 10 * s), f.p(31, 16.7, 10 * s), f.p(31, 23, 0), f.p(-32, 23, 0), slate);
    m.quad(f.p(-8, 16.7, 19 * s), f.p(0, 22.6, 19 * s), f.p(0, 22.6, 0), f.p(-8, 16.7, 0), slate);
    m.quad(f.p(8, 16.7, 19 * s), f.p(0, 22.6, 19 * s), f.p(0, 22.6, 0), f.p(8, 16.7, 0), slate);
    m.tri(f.p(31 * s, 16.7, 10), f.p(31 * s, 16.7, -10), f.p(31 * s, 23, 0), rock);
  }
  const ring = b[6][0]!;
  for (let i = 0; i < ring.length; i += 2) {
    const j = (i + 2) % ring.length,
      x = ring[i]! / 10,
      z = ring[i + 1]! / 10,
      dx = ring[j]! / 10 - x,
      dz = ring[j + 1]! / 10 - z,
      len = Math.hypot(dx, dz);
    if (len < 2.9) continue;
    const t = Math.atan2(dz, dx),
      a = local(m, x, y, z, t),
      n = Math.ceil(len / 6.4),
      step = len / n;
    for (let k = 0; k < n; k++) {
      const u = step * (k + 0.5),
        r = step * 0.33;
      a.box(k * step, 0.1, 0, 0.72, 16.8, 1.47, rock);
      a.shaft(k * step, 16.9, 0, 0.6, 0.04, 2.4, rock, 6);
      for (let col = -4; col <= 4; col++) {
        const top = 14.95 - 2.8 * (Math.abs(col) / 4) ** 1.6;
        a.box(u + col * r * 0.22, 3.4, 0, r * 0.23, top - 3.4, 0.24, glass);
        if (col % 2 === 1 || col % 2 === -1)
          a.box(u + col * r * 0.22, 3.4, 0, 0.11, top - 3.4, 0.38, ash);
      }
      for (const s of [-1, 1]) {
        a.bar([u, 15, 0], [u + r * s, 12, 0], 0.24, ash);
        a.bar([u, 12.7, 0], [u + r * s, 10, 0], 0.17, ash);
        a.bar([u, 12.7, 0], [u + r * s * 0.48, 14, 0], 0.17, ash);
      }
      a.box(u, 3.18, 0, 2 * r + 0.3, 0.28, 0.72, ash);
    }
  }
  // Piers and lancets around the upper belfry.
  f.box(0, 14, 0, 13, 17, 13, rock, masonryStyle);
  for (const side of [-1, 1]) {
    for (const a of [-3.8, 0, 3.8]) {
      f.box(a, 24, side * 6.55, 1.68, 4.3, 0.23, iron);
      f.box(side * 6.55, 24, a, 0.23, 4.3, 1.68, iron);
      for (let j = 0; j < 7; j++) {
        f.box(a, 24 + j * 0.59, side * 6.69, 1.72, 0.16, 0.15, ash);
        f.box(side * 6.69, 24 + j * 0.59, a, 0.15, 0.16, 1.72, ash);
      }
    }
    for (const q of [-1, 1]) f.shaft(6.2 * side, 18, 6.2 * q, 0.98, 0.86, 13, rock, 8);
  }
  f.box(0, 30.6, 0, 14, 0.55, 14, ash);
  for (let i = 0; i < 8; i++) {
    const a = (i * pi) / 4 + pi / 4,
      rad = i % 2 ? 6.52 : 8.8;
    const rib = (j: number): V => [
      Math.sin(a) * rad * Math.cos((j * pi) / 32),
      31 + 12 * Math.sin((j * pi) / 32),
      Math.cos(a) * rad * Math.cos((j * pi) / 32),
    ];
    for (let j = 0; j < 16; j++) {
      f.bar(rib(j), rib(j + 1), 0.58, stone);
      if (j % 3 === 0) {
        const [x, h, z] = rib(j);
        f.shaft(x, h, z, 0.33, 0.04, 1.36, ash, 6);
      }
    }
    const [x, h, z] = rib(0);
    f.shaft(x, h - 1, z, 0.84, 0.04, 5.6, rock, 6);
    f.shaft(x, h + 4.5, z, 0.15, 0.08, 0.56, gold);
  }
  f.shaft(0, 42.7, 0, 1.68, 0.83, 3.8, stone, 8);
  f.shaft(0, 46.4, 0, 0.82, 0.07, 3, slate, 8);
  f.shaft(0, 49.4, 0, 0.14, 0.13, 1.2, gold);
}
const designs = new Map<number, StudyDesign>([
  ...newTownDesigns,
  [78089638, [384, 1, 'scott', scottMonument]],
  [62344274, [217, 1, '', muirhouse]],
  [54559562, [423, 1, '', conferenceCentre]],
  [65119122, [519, 0, '', invereskKirk]],
  // Two raised sections on the island under the Forth Bridge. NT1379
  // gives heights of 5.5 and 7.7 m above the existing footprint datum.
  [
    639804560,
    [
      5,
      3,
      '',
      (m, b, y) => {
        building(m, [b[0], b[1], 28, 0, 1, '', b[6]], [], false, {
          c: 0x8a8370,
          r: [1, 28, 0, 0, 0],
        });
        const f = local(m, -8850, y, -7010, 0.092);
        for (const [x, h, w] of [
          [-4.4, 5.5, 7.4],
          [14.7, 7.7, 5.6],
        ] as const) {
          f.box(x, 2.7, -5, w, h - 2.7, 5.9, 0x999078, masonryStyle);
          for (const dx of [-1.24, 1.24]) f.box(x + dx, h - 2, -2.01, 0.76, 1.57, 0.18, 0x393a35);
        }
        for (let j = -17; j < 11; j += 4) f.box(j, 0.46, 2.81, 1.04, 1.91, 0.19, 0x414039);
      },
    ],
  ],
  [45582259, [407, 59, '', airportTerminal]],
  [106326266, [407, 0, '', airportTower]],
  [271018050, [408, 4, '', airportParking]],
  [10365490, [384, 0, 'academy', academy]],
  [10365492, [424, 0, 'gallery', nationalGallery]],
  [84243580, [425, 55, '', centralLibrary]],
  [84243582, [425, 56, '', nationalLibrary]],
  [33538885, [387, 297, 'holyrood', palace]],
  [1876169116, [386, 376, 'parliament', parliament]],
  [51892538, [426, 2, '', earth]],
  [2027991, [425, 136, '', chambers]],
  [329090888, [425, 198, '', (m, _b, y) => cross(m, y)]],
  [84814120, [425, 79, 'giles', cathedral]],
]);
// A stale browser tile can still use its original model. The offline packer
// treats a changed footprint as a build error.
export function matchesRoyalBuilding(b: Building, cell: number, part: number) {
  const site = designs.get(b[0]);
  return !!site && site[0] === cell && site[1] === part && b[5] === site[2];
}
export function royalBuilding(
  m: Batch,
  b: Building,
  cell: number,
  part: number,
  openings?: Opening[],
) {
  const site = designs.get(b[0]);
  if (!site) return false;
  if (!matchesRoyalBuilding(b, cell, part)) throw Error('Changed Edinburgh study site ' + b[0]);
  m.anchor = b[1] / 10;
  site[3](m, b, m.anchor, openings);
  return true;
}
