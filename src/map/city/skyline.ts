import { origin, type Tile } from './data.ts';
import { Batch, type Buffers, type V } from './geometry.ts';
import { building } from './mesh.ts';

// Reuse the surveyed roofs and landmarks. At skyline distances the street
// furniture, façade UVs, tree trunks and collision data can stay in the worker.
export function skyline(id: number, tile: Tile, landmarks: Buffers[]) {
  const batch = new Batch();
  for (const [i, b] of tile.b.entries()) building(batch, b, [], false, tile.f?.[i]);
  for (const tree of tile.t) {
    if (tree[9] === 0) continue;
    const [tx, tz, y, h, r, dx, dz, form] = tree;
    const x = (tx + dx) / 10,
      z = (tz + dz) / 10;
    const top: V = [x, (y + h) / 10, z];
    const base: V = [x, (y + h * 0.22) / 10, z];
    const colour = form === 2 ? 0x345a44 : 0x657838;
    const sides: V[] = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ].map(([u, v]) => [x + (u! * r) / 10, (y + h * 0.65) / 10, z + (v! * r) / 10]);
    for (const [i, a] of sides.entries()) {
      const b = sides[(i + 1) % 4]!;
      batch.tri(a, b, top, colour);
      batch.tri(a, b, base, colour);
    }
  }
  // 8 bytes per vertex in place of 32. Decimetres relative to the cell
  // origin keep the entire survey in range even at its western/eastern edges.
  const { x, z } = origin(id);
  const buffers = [batch.finish(), ...landmarks];
  const count = buffers.reduce((sum, b) => sum + b.positions.length / 3, 0);
  const out = new Int16Array(count * 4);
  let k = 0;
  for (const { positions, attributes } of buffers) {
    for (let i = 0, j = 1; i < positions.length; i += 3, j += 5) {
      const rgb = attributes[j]!;
      out[k++] = Math.round((positions[i]! - x) * 10);
      out[k++] = Math.round(positions[i + 1]! * 10);
      out[k++] = Math.round((positions[i + 2]! - z) * 10);
      out[k++] = ((rgb >> 9) & 0x7c00) | ((rgb >> 6) & 0x3e0) | ((rgb >> 3) & 31);
    }
  }
  return out;
}
