// Each mesh is stored once. The native renderer draws instances with local
// translation, rotation and scale. Front faces point towards local +Z.
import { Batch, type V } from '../../shared/geometry.ts';
export const catalogue = [
  'lime',
  'beech',
  'pine',
  'lantern',
  'column',
  'harbour',
  'bollard',
  'bench',
  'post',
  'rack',
  'cabinet',
  'bin',
  'sash',
  'lintel',
  'bay',
  'shutter',
  'balcony',
  'canopy',
  'quaySeat',
  'ironSeat',
  'quayBin',
  'squareBin',
  'parkLamp',
  'twinColumn',
  'ironGuard',
] as const;
// KIT1 entries 12 through 17 are façade details. Other entries have
// pedestrian collision radii. Keep these IDs stable across additions.
export const isFurnitureOrTree = (id: number) => id < 12 || (id >= 18 && id < 24);
export type Model = (typeof catalogue)[number];
export function model(name: Model) {
  const m = new Batch();
  const iron = 0x28383a,
    brass = 0xb98a49,
    wood = 0x996041,
    zinc = 0x717d83,
    ivory = 0xe1d8c3;
  const bar = (x: number, y: number, z: number, w: number, h: number, d: number, c: number) =>
    m.box(x, y, z, w, h, d, c);
  const pole = (y: number, r: number, t: number, h: number, c: number, n = 8) =>
    m.tower(0, y, 0, r, t, h, c, n);
  if (name === 'lime' || name === 'beech' || name === 'pine') {
    pole(-0.1, 0.024, 0.013, 0.73, 0x644b37, 6);
    if (name === 'pine') {
      for (let i = 0; i < 3; i++)
        m.tower(0, 0.19 + i * 0.19, 0, 1 - i * 0.22, 0, 0.47, 0x37563d, 7, -1);
    } else {
      const color = name === 'lime' ? 0x809646 : 0x496f3e;
      for (let level = 0; level < 4; level++) {
        const p = (i: number, j: number): V => {
          const a = (i * Math.PI) / 4 + 0.34 * j;
          const r = [0.05, 0.84, 1, 0.64, 0.05][j]! * (0.93 + 0.12 * Math.sin(i * 17 + j * 29));
          return [
            r * Math.cos(a),
            [0.29, 0.39, 0.62, 0.86, 1][j]! + 0.026 * Math.cos(i * 7 + j),
            r * Math.sin(a),
          ];
        };
        for (let i = 0; i < 8; i++) {
          const k = (i + 1) % 8;
          m.quad(
            p(i, level),
            p(k, level),
            p(k, level + 1),
            p(i, level + 1),
            color + level * 0x030302,
            -1,
          );
        }
      }
    }
  } else if (name === 'lantern') {
    pole(-0.18, 0.16, 0.13, 1.1, iron);
    pole(0.9, 0.15, 0.14, 0.09, brass);
    pole(0.99, 0.095, 0.05, 3.06, iron);
    pole(4, 0.08, 0.3, 0.18, iron, 6);
    pole(4.18, 0.26, 0.315, 0.5, 0xf1ddae, 6);
    pole(4.68, 0.385, 0.04, 0.28, iron, 6);
    pole(4.96, 0.06, 0.02, 0.14, brass);
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI * i) / 3;
      bar(0.276 * Math.cos(a), 4.17, 0.276 * Math.sin(a), 0.033, 0.52, 0.033, iron);
    }
  } else if (name === 'harbour') {
    pole(-0.2, 0.115, 0.075, 5.2, 0x254956);
    pole(0.18, 0.15, 0.13, 0.64, 0x254956);
    pole(0.78, 0.14, 0.14, 0.1, brass);
    bar(0, 4.94, 0, 1.85, 0.085, 0.095, iron);
    for (const x of [-0.76, 0.76]) {
      m.tower(x, 4.54, 0, 0.21, 0.16, 0.31, ivory, 8);
      m.tower(x, 4.85, 0, 0.32, 0.06, 0.13, 0x254956, 8);
    }
  } else if (name === 'column') {
    pole(-0.25, 0.105, 0.055, 6.65, zinc);
    pole(-0.1, 0.135, 0.135, 1.12, zinc);
    bar(0, 6.31, 0.48, 0.089, 0.095, 1.06, zinc);
    bar(0, 6.3, 1.17, 0.34, 0.135, 0.78, 0x495a63);
    bar(0, 6.26, 1.19, 0.315, 0.05, 0.63, ivory);
  } else if (name === 'parkLamp') {
    pole(-0.16, 0.115, 0.06, 3.55, 0x374c44);
    pole(3.39, 0.072, 0.25, 0.18, 0x374c44);
    pole(3.57, 0.25, 0.32, 0.34, 0xffedc1);
    pole(3.91, 0.38, 0.09, 0.12, 0x374c44);
  } else if (name === 'twinColumn') {
    pole(-0.19, 0.14, 0.068, 7.88, zinc);
    pole(-0.13, 0.18, 0.163, 1.14, iron);
    bar(0, 7.57, 0, 0.1, 0.1, 2.37, zinc);
    for (const z of [-1.19, 1.19]) {
      bar(0, 7.54, z, 0.4, 0.16, 0.85, iron);
      bar(0, 7.49, z, 0.34, 0.054, 0.74, ivory);
    }
  } else if (name === 'quaySeat') {
    for (const x of [-0.58, 0.58]) bar(x, -0.18, 0, 0.18, 0.62, 0.52, 0x34505a);
    for (let i = 0; i < 5; i++) bar(0, 0.44, -0.22 + i * 0.11, 1.78, 0.085, 0.1, 0xb47b50);
  } else if (name === 'quayBin' || name === 'squareBin') {
    const coast = name === 'quayBin';
    const skin = coast ? 0x274857 : 0x434c4c;
    bar(0, -0.15, 0, 0.49, 1.05, 0.49, skin);
    if (coast)
      for (let j = -2; j <= 2; j++) {
        for (const k of [-1, 1]) bar(j * 0.09, 0.06, k * 0.25, 0.076, 0.67, 0.034, wood);
      }
    bar(0, 0.9, 0, 0.53, 0.07, 0.53, coast ? zinc : iron);
    bar(0, 0.765, 0.248, 0.36, 0.117, 0.03, 0x171919);
  } else if (name === 'bench' || name === 'ironSeat') {
    const ornate = name === 'ironSeat';
    const timber = ornate ? 0x704131 : wood;
    if (ornate)
      for (const x of [-0.78, 0.78]) {
        bar(x, 0.34, 0.19, 0.05, 0.34, 0.05, iron);
        bar(x, 0.45, -0.19, 0.05, 0.25, 0.05, iron);
        bar(x, 0.68, 0, 0.068, 0.055, 0.49, iron);
        bar(x, 0.37, 0, 0.34, 0.055, 0.15, iron);
      }
    for (const x of [-0.68, 0.68]) {
      for (const z of [-0.21, 0.21]) bar(x, -0.18, z, 0.075, 0.63, 0.075, iron);
      bar(x, 0.38, 0, 0.09, 0.07, 0.62, iron);
      bar(x, 0.44, -0.22, 0.065, 0.51, 0.055, iron);
    }
    for (let i = 0; i < 4; i++) {
      bar(0, 0.45, -0.17 + i * 0.128, 1.76, 0.055, 0.115, timber);
      bar(0, 0.57 + i * 0.105, -0.19, 1.76, 0.09, 0.05, timber);
    }
  } else if (name === 'post') {
    pole(-0.12, 0.22, 0.22, 0.43, iron);
    pole(0.31, 0.19, 0.19, 0.87, 0xb62e26);
    pole(1.18, 0.24, 0.22, 0.11, 0x9c201d);
    pole(1.29, 0.2, 0.06, 0.06, 0xab221a);
    bar(0, 0.98, 0.19, 0.22, 0.064, 0.03, iron);
    bar(0, 0.69, 0.19, 0.14, 0.16, 0.02, ivory);
  } else if (name === 'rack') {
    for (const x of [-0.38, 0.38]) bar(x, -0.14, 0, 0.045, 0.99, 0.045, zinc);
    bar(0, 0.835, 0, 0.805, 0.05, 0.05, zinc);
  } else if (name === 'bin') {
    pole(-0.14, 0.23, 0.235, 1, iron);
    pole(0.86, 0.24, 0.24, 0.04, brass);
    pole(0.9, 0.25, 0.14, 0.12, iron);
    bar(0, 0.63, 0.21, 0.29, 0.14, 0.06, 0x121616);
  } else if (name === 'cabinet') {
    bar(0, -0.12, 0, 0.98, 1.27, 0.42, 0x4b6559);
    bar(0, 1.15, 0, 1.02, 0.07, 0.46, 0x394a41);
    for (let i = 0; i < 5; i++) bar(0, 0.81 + i * 0.047, 0.217, 0.7, 0.021, 0.025, iron);
  } else if (name === 'bollard') {
    pole(-0.18, 0.108, 0.077, 1.03, iron);
    pole(0.72, 0.092, 0.092, 0.065, ivory);
    pole(0.85, 0.1, 0.025, 0.08, iron);
  } else if (name === 'ironGuard') {
    bar(0, -0.06, 0.18, 1.64, 0.09, 0.44, iron);
    for (const y of [0.06, 0.57, 0.7]) bar(0, y, 0.37, 1.62, 0.04, 0.04, iron);
    for (let i = -6; i <= 6; i++) bar(i * 0.13, 0, 0.37, 0.024, 0.71, 0.024, iron);
    for (const x of [-0.78, 0.78]) bar(x, 0.7, 0.17, 0.05, 0.04, 0.43, iron);
  } else if (name === 'balcony') {
    bar(0, -0.026, 0.34, 2.48, 0.12, 0.8, zinc);
    bar(0, 0.08, 0.714, 2.43, 0.86, 0.05, 0x547481);
    bar(0, 0.93, 0.72, 2.48, 0.075, 0.064, iron);
    for (const x of [-1.2, 1.2]) {
      bar(x, 0.08, 0.35, 0.04, 0.88, 0.7, 0x65828a);
      bar(x, 0.91, 0.35, 0.067, 0.07, 0.78, iron);
    }
  } else if (name === 'canopy') {
    bar(0, 0, 0.25, 2.5, 0.15, 0.64, 0x2d514b);
    bar(0, -0.23, 0.54, 2.5, 0.25, 0.07, 0x34615a);
  } else if (name === 'bay') {
    for (const sign of [-1, 1]) {
      m.box(0.815 * sign, 0, 0.185, 0.465, 1.74, 0.08, 0x31434c, -sign * 0.94, -11);
      bar(sign * 0.676, 0, 0.39, 0.09, 1.8, 0.13, ivory);
    }
    m.box(0, 0, 0.365, 1.34, 1.77, 0.08, 0x354754, 0, -11);
    bar(0, 0, 0.415, 0.05, 1.78, 0.055, ivory);
    bar(0, 0.99, 0.42, 1.37, 0.065, 0.06, ivory);
    for (const y of [-0.12, 1.76]) bar(0, y, 0.198, 2.04, 0.144, 0.56, 0xbe9578);
  } else {
    const stone = name === 'lintel' ? 0xbd8c70 : ivory;
    bar(0, -0.093, 0.075, 1.49, 0.124, 0.31, stone);
    bar(0, 1.76, 0.061, 1.46, 0.15, 0.238, stone);
    if (name === 'sash') for (const x of [-0.62, 0.62]) bar(x, 0, 0.041, 0.104, 1.76, 0.15, stone);
    if (name === 'shutter')
      for (const x of [-0.79, 0.79]) bar(x, 0, 0.065, 0.32, 1.74, 0.1, 0x38656c);
  }
  return m.finish();
}
