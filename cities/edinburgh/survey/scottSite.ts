import type { Grade } from '../grades.ts';

// Both pairs of piers follow the rotated axes of OSM way 78089638.
export const scott = {
  x: 3085.85,
  z: -1402.2,
  axis: -0.251,
  deck: 5.7,
  tread: 0.35,
  rise: 0.175,
  steps: 12,
};
export const monument: [number, number, number][] = [[scott.x * 10, scott.z * 10, 21]];
const c = Math.cos(scott.axis),
  s = Math.sin(scott.axis);
for (const i of [-1, 1])
  for (const j of [-1, 1])
    for (const [offset, radius] of [
      [4.9, 30],
      [6.87, 21],
    ] as const)
      monument.push([
        10 * (scott.x + offset * (c * i - s * j)),
        10 * (scott.z + offset * (s * i + c * j)),
        radius,
      ]);

// Bare earth interpolates an asymmetric grass mound through the archways.
// Resolve the plinth only within its footprint. Follow the tread nosings
// continuously for walking and leave the source terrain and Measure intact.
export function scottGrade(base: number): Grade {
  const cols = 57,
    step = 0.5,
    x = scott.x - 14,
    z = scott.z - 14;
  const nodes = new Int32Array(cols * cols);
  for (let j = 0; j < cols; j++)
    for (let i = 0; i < cols; i++) {
      const u = i * step - 14,
        v = j * step - 14;
      const d = Math.max(Math.abs(c * u + s * v), Math.abs(c * v - s * u));
      const end = scott.deck + scott.tread * scott.steps;
      if (d > end + 1.25) continue;
      const drop = Math.min(scott.steps, Math.max(0, (d - scott.deck) / scott.tread));
      const weight = Math.round(100 * Math.min(1, (end + 1.25 - d) / 1.25));
      nodes[j * cols + i] = (Math.round((base - 0.08 - scott.rise * drop) * 100) << 7) | weight;
    }
  return { x, z, cols, rows: cols, step, nodes };
}
