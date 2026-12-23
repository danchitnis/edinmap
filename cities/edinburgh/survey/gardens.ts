// Ross Fountain, West Princes Street Gardens. OSM way 62066717 gives the
// central plinth in decimetres. The ironwork follows the restored scheme in the survey.
import { Batch, type V } from '../../../shared/geometry.ts';
import { local } from './frame.ts';

export const basin: [number, number, number] = [24708, -11566, 109];
const teal = 0x479a99,
  light = 0x80c8be,
  bronze = 0x654635,
  gold = 0xe8b752,
  spray = 0xc7e1e4,
  pool = 0x498894,
  stone = 0xb7a997;
export function rossFountain(ground?: (x: number, z: number) => number) {
  const x = basin[0] / 10,
    z = basin[1] / 10,
    y = ground?.(x, z) ?? 50.86; // Phase 5 LiDAR level for the web worker
  if (!Number.isFinite(y) || y < 45 || y > 56) throw Error('Check Ross Fountain ground level');
  const m = new Batch();
  m.anchor = y;
  const f = local(m, x, y, z, 0);
  function tier(h: number, a: number, b: number, rise: number, c: number) {
    f.shaft(0, h, 0, a, b, rise, c, 32);
  }
  // The outer pond has an approximately 22 m span in the water mask.
  // Keep its surface level over the LiDAR returns from spray and ironwork.
  tier(-1.25, 11.4, 11.4, 1.38, stone);
  tier(0.13, 11.52, 11.52, 0.085, 0x968572);
  tier(0.215, 11.04, 11.04, 0.018, pool);
  for (let i = 0; i < 24; i++) {
    const a = local(m, x, y, z, (i * Math.PI) / 12);
    a.bar([3, 0.41, 0], [3.43, 0.23, 0], 0.038, spray, 0.055);
    a.bar([3.55, 0.24, -0.21], [3.55, 0.24, 0.21], 0.026, 0x94bbc1);
  }
  tier(-0.85, 3.16, 3.16, 0.92, stone);
  tier(0.07, 3, 2.96, 0.32, teal);
  tier(0.39, 2.96, 3.03, 0.09, light);
  tier(0.48, 2.82, 2.82, 0.014, pool);
  tier(0.49, 1.36, 1.19, 0.28, teal);
  tier(0.77, 1.2, 1.2, 0.08, gold);
  tier(0.85, 1.11, 0.78, 1.29, teal);
  tier(2.14, 0.87, 1.86, 0.44, light);
  tier(2.58, 1.86, 1.9, 0.08, gold);
  tier(2.66, 1.9, 1.84, 0.12, teal);
  tier(2.78, 1.79, 1.79, 0.02, pool);
  tier(2.8, 0.94, 0.55, 1.42, teal);
  tier(4.22, 0.56, 0.7, 0.16, gold);
  tier(4.38, 0.7, 0.33, 0.52, light);
  tier(4.9, 0.38, 0.42, 0.14, gold);
  // Four shell bowls, water from tilted urns and the seated figures above.
  for (let i = 0; i < 4; i++) {
    const a = local(m, x, y, z, (i * Math.PI) / 2 + 0.38);
    a.shaft(1.22, 0.78, 0, 0.34, 0.81, 0.36, light, 14);
    a.shaft(1.22, 1.14, 0, 0.82, 0.78, 0.065, gold, 14);
    a.shaft(1.22, 1.205, 0, 0.73, 0.73, 0.018, pool, 14);
    a.shaft(1.29, 1.19, 0, 0.27, 0.19, 0.55, bronze);
    a.shaft(1.29, 1.74, 0, 0.17, 0.145, 0.28, bronze);
    a.shaft(1.32, 1.93, 0, 0.17, 0.105, 0.13, bronze, 8);
    a.bar([1.27, 1.48, -0.13], [1.59, 1.21, -0.42], 0.12, light, 0.045);
    a.bar([1.27, 1.48, 0.13], [1.59, 1.21, 0.42], 0.12, light, 0.045);
    a.bar([1.14, 1.67, 0], [1.39, 1.52, 0.16], 0.075, bronze);
    a.bar([1.31, 1.62, 0.15], [1.64, 1.52, 0.15], 0.175, gold, 0.105);
    a.bar([1.64, 1.52, 0.15], [1.76, 1.22, 0.15], 0.047, spray);
    a.bar([2, 1.21, 0], [2.19, 0.5, 0], 0.068, spray);
    a.shaft(0.75, 2.8, 0, 0.45, 0.3, 0.76, light);
    a.shaft(0.86, 3.5, 0, 0.27, 0.32, 0.56, teal);
    a.shaft(0.86, 4.06, 0, 0.195, 0.15, 0.32, bronze);
    for (const side of [-1, 1]) {
      a.bar([0.82, 3.33, side * 0.15], [1.19, 3.14, side * 0.19], 0.19, light);
      a.bar([0.78, 3.96, side * 0.29], [1.14, 3.57, side * 0.22], 0.088, bronze);
    }
    a.bar([1.09, 3.55, 0], [1.12, 3.89, 0.12], 0.102, gold);
    a.shaft(0.83, 4.33, 0, 0.18, 0.12, 0.13, bronze, 8);
    a.shaft(1.63, 2.48, 0, 0.18, 0.19, 0.13, gold, 8);
    for (let j = -2; j <= 2; j++) {
      const t = j * 0.3;
      a.shaft(1.68 * Math.cos(t), 2.4, 1.68 * Math.sin(t), 0.09, 0.14, 0.18, gold, 6);
      const start: V = [1.85 * Math.cos(t), 2.7, 1.85 * Math.sin(t)];
      a.bar(start, [start[0] * 1.17, 0.5, start[2] * 1.17], 0.016, spray, 0.026);
    }
  }
  f.shaft(0, 5.04, 0, 0.35, 0.19, 0.73, bronze);
  f.shaft(0, 5.77, 0, 0.19, 0.255, 0.49, bronze);
  f.shaft(0, 6.26, 0, 0.153, 0.13, 0.26, bronze);
  f.bar([-0.18, 6.15, 0], [-0.4, 6.45, 0], 0.074, bronze);
  f.bar([0.18, 6.15, 0], [0.45, 6.03, 0], 0.076, bronze);
  f.bar([0.47, 5.99, 0], [0.22, 6.63, 0], 0.089, gold, 0.22);
  f.shaft(0, 6.53, 0, 0.036, 0.012, 0.35, spray);
  return m.finish();
}
