import { fuelScene } from './survey/fuel.ts';
import { origin, type Tile } from './data.ts';
import { Batch, type Buffers, type V } from '../../shared/geometry.ts';
import { building, type BuildingOverride } from './mesh.ts';
import { surface, type Frontages } from './frontages.ts';
import { crownOffset } from './crown.ts';

// Reuse the surveyed roofs and landmarks. At skyline distances the street
// furniture, tree trunks and collision data can stay in the worker.
export function skyline(
  id: number,
  tile: Tile,
  landmarks: Buffers[],
  override?: BuildingOverride,
  plans?: Frontages,
) {
  const batch = new Batch();
  for (const [i, b] of tile.b.entries())
    if (!override?.(batch, b, tile.f?.[i], i))
      building(batch, b, [], false, tile.f?.[i], tile.grade, undefined, surface(plans?.[i]));
  for (const tree of tile.t) {
    if (tree[9] === 0) continue;
    const [tx, tz, y, h, r, , , form] = tree;
    const [dx, dz] = crownOffset(tree);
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
  // Keep ordinary surfaces at 8 bytes/vertex. Only walls need a style and
  // two signed coordinates for the phone. Separate batches let the GPU skip
  // the façade shader entirely for roofs, trees and unadorned surfaces.
  const { x, z } = origin(id);
  const buffers = [batch.finish(), ...landmarks];
  const station = fuelScene(id, false);
  if (station) buffers.push(station);
  let count = 0,
    walls = 0;
  for (const { attributes } of buffers) {
    count += attributes.length / 5;
    for (let j = 2; j < attributes.length; j += 5) if (attributes[j]! > 0) walls++;
  }
  const plain = new Int16Array((count - walls) * 4);
  const facades = new Int16Array(walls * 7);
  let a = 0,
    b = 0;
  for (const { positions, attributes } of buffers) {
    for (let i = 0, j = 1; i < positions.length; i += 3, j += 5) {
      const rgb = attributes[j]!,
        style = attributes[j + 1]!;
      const out = style > 0 ? facades : plain;
      let k = style > 0 ? b : a;
      out[k++] = Math.round((positions[i]! - x) * 10);
      out[k++] = Math.round(positions[i + 1]! * 10);
      out[k++] = Math.round((positions[i + 2]! - z) * 10);
      out[k++] = ((rgb >> 9) & 0x7c00) | ((rgb >> 6) & 0x3e0) | ((rgb >> 3) & 31);
      if (style > 0) {
        out[k++] = style;
        out[k++] = Math.round(attributes[j + 2]! * 10);
        out[k++] = Math.round(attributes[j + 3]! * 10);
        b = k;
      } else a = k;
    }
  }
  return { plain, facades };
}
