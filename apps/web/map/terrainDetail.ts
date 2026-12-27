import { Box3, type Frustum } from 'three';
import { city } from '#city/index.ts';

// The four nested grids share vertices and edge skirts. Keep the native
// grid underfoot, then aim for at most four CSS pixels per interval.
export function terrainSegments(projected: number, near: number, fine: boolean) {
  if (near < 105 || projected > 624) return fine ? 312 : 156;
  if (near < 200 || projected > 312) return 156;
  return projected > 156 ? 78 : 39;
}

// Raster patches and city tiles are aligned but have different sizes.
// A partial overlap must keep the survey fallback for unloaded neighbours.
export function coveredByCity(mask: Uint8Array, x: number, z: number, size: number) {
  const { west, north, cols, rows, span } = city.grid;
  const right = Math.ceil((x + size - west) / span);
  const bottom = Math.ceil((z + size - north) / span);
  if (x < west || z < north || right > cols || bottom > rows) return false;
  for (let row = Math.floor((z - north) / span); row < bottom; row++)
    for (let col = Math.floor((x - west) / span); col < right; col++)
      if (mask[row * cols + col] !== 255) return false;
  return true;
}

// The same diagonals as the survey raster, reordered into 39 x 39 blocks.
// This divides all four grids exactly. Edge skirts follow all interior faces.
const side = 39;
const block = side * side * 6;
export function gridIndices(segments: number) {
  const indices: number[] = [];
  for (let row = 0; row < segments; row += side)
    for (let col = 0; col < segments; col += side)
      for (let j = row; j < row + side; j++)
        for (let i = col; i < col + side; i++) {
          const a = j * (segments + 1) + i;
          const b = a + segments + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
  return indices;
}

const box = new Box3();
export function drawGround(
  area: Float32Array,
  ceiling: number,
  count: number,
  view: Frustum,
  draw: (start: number, size: number) => void,
) {
  // Index count includes 4 strips of skirt triangles.
  const across = count > 156 * 160 * 6 ? 8 : 4;
  const width = area[2]! / across;
  let first = 0,
    at = 0;
  for (let row = 0; row < across; row++) {
    for (let col = 0; col < across; col++, at += block) {
      const x = area[0]! + width * col,
        z = area[1]! + width * row;
      box.min.set(x - 0.01, -400, z - 0.01);
      box.max.set(x + width + 0.01, ceiling + 0.1, z + width + 0.01);
      if (view.intersectsBox(box)) continue;
      if (first < at) draw(first, at - first);
      first = at + block;
    }
  }
  // Keep all skirts to cover transitions between neighbouring grids.
  draw(first, count - first);
}
