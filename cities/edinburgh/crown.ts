import type { Tree } from './data.ts';

// Surveyed canopy centres can belong to an adjoining tree. Bound the
// displacement in the crown's own axes and relative to the stem height.
// All three meshes use this same offset in decimetres, without moving roots.
export function crownOffset(tree: Tree) {
  const [, , , height, radius, x, z, form, , aspect = 10] = tree;
  if (!radius || !aspect || (!x && !z)) return [0, 0] as const;
  const lean = Math.hypot(x, z);
  const spread = Math.hypot((10 * x) / aspect, (z * aspect) / 10);
  const scale = Math.min(1, (height * 0.12) / lean, (radius * (form === 2 ? 0.2 : 0.42)) / spread);
  return [x * scale, z * scale] as const;
}
