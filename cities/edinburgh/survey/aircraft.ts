// Passenger jets on the last straight segment of each OSM stand lead-in.
// Position is 17 m aft of the mapped stop, +u points toward the terminal.
import type { Batch, V } from '../../../shared/geometry.ts';
import { local } from './frame.ts';
export const stands = [
  [2, -7716.99, 29.6, -1008.6, 0.0042, 0x116a91, 0x69dfcf],
  [3, -7713.2, 29.62, -1063.51, 0.0042, 0x222f59, 0xf4b436],
  [11, -7509.43, 29.47, -1294.43, 1.0467, 0xd44c24, 0xffb631],
  [16, -7352.93, 29.82, -1278.98, 2.891, 0x27456c, 0xc94450],
  [20, -7253.73, 30.01, -1165, 2.0875, 0x077c77, 0xbbe268],
  [22, -7213.71, 29.98, -1148.02, 2.0882, 0xc8392c, 0xf79229],
] as const;

export function aircraft(m: Batch, stand: (typeof stands)[number], detail: boolean) {
  const [, x, y, z, t, paint, trim] = stand;
  m.anchor = y;
  const { p, bar, box } = local(m, x, y, z, t);
  const white = 0xf2f3ef,
    metal = 0xa4afb5,
    glass = 0x172939,
    rubber = 0x282b31;
  type Ring = [number, number, number]; // station, centre height, radius
  // Lathe with an independently rising tail cone. Also forms turbine cowls.
  function loft(v: number, profile: Ring[], col: number, n: number) {
    const rim = ([u, h, r]: Ring, i: number) =>
      p(u, h + r * Math.cos((i * 2 * Math.PI) / n), v + r * Math.sin((i * 2 * Math.PI) / n));
    for (let i = 1; i < profile.length; i++) {
      const a = profile[i - 1]!,
        b = profile[i]!;
      for (let j = 0; j < n; j++) m.quad(rim(a, j), rim(b, j), rim(b, j + 1), rim(a, j + 1), col);
    }
  }
  loft(
    0,
    [
      [-18.6, 4.83, 0.05],
      [-17, 4.7, 0.48],
      [-13, 4.05, 1.42],
      [-10, 3.66, 1.89],
      [-8, 3.6, 2],
      [12, 3.6, 2],
      [14, 3.49, 1.82],
      [16, 3.18, 1.31],
      [17.7, 3.04, 0.79],
      [18.3, 3.07, 0.35],
      [18.5, 3.09, 0.01],
    ],
    white,
    detail ? 20 : 12,
  );
  function foil(a: V, b: V, c: V, d: V, col: number) {
    const lower = (q: V) => p(q[0], q[1] - 0.15, q[2]);
    m.quad(p(...a), p(...b), p(...c), p(...d), col);
    m.quad(lower(a), lower(b), lower(c), lower(d), metal);
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, d],
      [d, a],
    ] as const)
      m.quad(p(...u), p(...v), lower(v), lower(u), metal);
  }
  for (const s of [-1, 1]) {
    foil([-5.3, 2.34, s], [3.1, 2.34, s], [-4.66, 3.5, s * 17.1], [-6.1, 3.5, s * 17.1], 0xd1d7d9);
    foil(
      [-6.1, 3.5, s * 17.1],
      [-4.66, 3.5, s * 17.1],
      [-5.9, 5.03, s * 17.65],
      [-6.4, 5.03, s * 17.65],
      paint,
    );
    foil([-17.3, 4.58, 0], [-12.64, 4.58, 0], [-16.72, 5.5, s * 6.15], [-18, 5.5, s * 6.15], white);
    bar([1, 1.7, s * 5.45], [1.5, 2.69, s * 5.45], 0.42, metal);
    loft(
      s * 5.45,
      [
        [-0.65, 1.54, 0.65],
        [0.64, 1.54, 0.95],
        [1.6, 1.54, 1.08],
        [3.52, 1.54, 1.07],
      ],
      paint,
      16,
    );
    loft(
      s * 5.45,
      [
        [3.52, 1.54, 1.07],
        [3.68, 1.54, 1],
        [3.68, 1.54, 0.91],
      ],
      metal,
      16,
    );
    loft(
      s * 5.45,
      [
        [3.68, 1.54, 0.91],
        [3.53, 1.54, 0],
      ],
      glass,
      16,
    );
    loft(
      s * 5.45,
      [
        [-0.66, 1.54, 0.65],
        [-0.66, 1.54, 0],
      ],
      rubber,
      12,
    );
    if (detail)
      for (let j = 0; j < 12; j++) {
        const a = (j * Math.PI) / 6;
        m.tri(
          p(3.64, 1.54, s * 5.45),
          p(3.65, 1.54 + 0.78 * Math.cos(a), s * 5.45 + 0.78 * Math.sin(a)),
          p(3.65, 1.54 + 0.78 * Math.cos(a + 0.15), s * 5.45 + 0.78 * Math.sin(a + 0.15)),
          0x566068,
        );
      }
    for (const [u, v] of [
      [-1.7, 3.2],
      [13, 0.26],
    ] as const) {
      bar([u, 0.43, s * v], [u, 2.25, s * v], 0.115, metal);
      box(u, -0.055, s * v, 0.84, 0.88, 0.48, rubber);
      box(u, 0.23, s * (v + 0.25), 0.4, 0.36, 0.04, metal);
    }
    // Sloping flight deck glass and separate passenger windows.
    m.quad(
      p(14.18, 4.02, 1.74 * s),
      p(16.58, 3.93, 0.67 * s),
      p(15.45, 4.52, 0.49 * s),
      p(14, 4.65, 1.46 * s),
      glass,
    );
    m.quad(
      p(16.58, 3.93, 0.66 * s),
      p(16.96, 3.93, 0.055 * s),
      p(15.67, 4.52, 0.055 * s),
      p(15.45, 4.52, 0.49 * s),
      glass,
    );
    m.quad(
      p(-10, 3.33, 1.92 * s),
      p(11.85, 3.33, 2.02 * s),
      p(11.85, 3.54, 2.02 * s),
      p(-10, 3.54, 1.92 * s),
      paint,
    );
    if (detail) {
      for (let j = 0; j < 32; j++) {
        const u = -8.55 + j * 0.64;
        m.quad(
          p(u, 3.86, 2 * s),
          p(u + 0.31, 3.86, 2 * s),
          p(u + 0.31, 4.28, 1.89 * s),
          p(u, 4.28, 1.89 * s),
          glass,
        );
      }
      for (const u of [-9.4, 12.25]) {
        box(u, 2.78, s * 1.93, 1, 1.83, 0.18, metal);
        box(u, 2.86, s * 1.96, 0.86, 1.67, 0.18, white);
        box(u, 3.86, s * 2.06, 0.28, 0.35, 0.02, glass);
      }
      for (const v of [7, 10, 13])
        bar([-6.3, 2.12 + v * 0.07, s * v], [-4, 2.12 + v * 0.07, s * v], 0.085, metal, 0.24);
    }
    const v = 0.14 * s;
    m.quad(p(-17.2, 4.83, v), p(-10, 4.83, v), p(-15.83, 11.85, v), p(-17.96, 11.85, v), paint);
    m.tri(p(-17.8, 10.1, v * 1.1), p(-12.6, 7.6, v * 1.1), p(-14.3, 9.88, v * 1.1), trim);
    bar([-10, 4.83, 0], [-15.83, 11.85, 0], 0.18, paint);
  }
  // A low baggage train waiting on the service side of the forward hold.
  if (detail)
    for (let i = 0; i < 3; i++) {
      const u = 9.6 + i * 2.8;
      box(u, 0.23, 6, 2.4, 0.24, 1.45, 0xeeb530);
      box(u, 0.47, 6, 2.14, 1.18, 1.33, metal);
      for (const shift of [-0.74, 0.74]) box(u + shift, -0.04, 6, 0.42, 0.43, 1.55, rubber);
      if (i) box(u - 1.4, 0.3, 6, 0.5, 0.08, 0.1, rubber);
    }
}
