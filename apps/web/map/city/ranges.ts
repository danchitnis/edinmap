import { Box3, type Frustum } from 'three';

// Keep triangle order and vertex buffers intact. The worker computes
// conservative bounds once, including expansion of distant signal lenses.
const vertices = 384 * 3;
export function triangleBounds(p: Float32Array) {
  const stride = vertices * 3;
  const ranges = new Float32Array(6 * Math.ceil(p.length / stride));
  for (let i = 0, j = 0; i < p.length; i += stride, j += 6) {
    const end = Math.min(i + stride, p.length);
    for (let axis = 0; axis < 3; axis++) {
      let low = Infinity,
        high = -Infinity;
      for (let k = i + axis; k < end; k += 3) {
        low = Math.min(low, p[k]!);
        high = Math.max(high, p[k]!);
      }
      ranges[j + axis] = low - 1.5;
      ranges[j + axis + 3] = high + 1.5;
    }
  }
  return ranges;
}

const box = new Box3();
export function drawRanges(
  bounds: Float32Array,
  count: number,
  view: Frustum,
  draw: (start: number, size: number) => void,
) {
  let first = 0;
  for (let i = 0, at = 0; i < bounds.length; i += 6, at += vertices) {
    box.min.fromArray(bounds, i);
    box.max.fromArray(bounds, i + 3);
    if (view.intersectsBox(box)) continue;
    if (at > first) draw(first, at - first);
    first = at + vertices;
  }
  if (first < count) draw(first, count - first);
}
