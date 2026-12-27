import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Frustum, Matrix4 } from 'three';
import {
  coveredByCity,
  terrainSegments,
  gridIndices,
  drawGround,
} from '../apps/web/map/terrainDetail.ts';
import { drawRanges, triangleBounds } from '../apps/web/map/city/ranges.ts';
import { city } from '#city/index.ts';

await test('only suppress raised survey geometry when all overlapping cells are loaded', () => {
  const { west, north, span, cols, count } = city.grid;
  const mask = new Uint8Array(count);
  mask[0] = 255;
  assert.ok(coveredByCity(mask, west, north, span));
  assert.ok(coveredByCity(mask, west + span / 2, north, span / 2));
  assert.ok(!coveredByCity(mask, west, north, span * 2));
  mask[cols] = mask[cols + 1] = mask[1] = 255;
  assert.ok(coveredByCity(mask, west, north, span * 2));
  assert.ok(!coveredByCity(mask, west - 1, north, span));
});

await test('survey meshes preserve close detail and use nested grids at distance', () => {
  assert.equal(terrainSegments(100, 5, true), 312);
  assert.equal(terrainSegments(1000, 800, false), 156);
  assert.equal(terrainSegments(400, 800, true), 156);
  assert.equal(terrainSegments(250, 800, true), 78);
  assert.equal(terrainSegments(100, 800, false), 39);
});

await test('visible runs omit complete hidden triangles and preserve the final partial batch', () => {
  const n = 384 * 3;
  const p = new Float32Array((n * 3 + 3) * 3);
  p.fill(100, 6 * n, 9 * n);
  const view = new Frustum().setFromProjectionMatrix(new Matrix4());
  const calls: number[][] = [];
  drawRanges(triangleBounds(p), p.length / 3, view, (start, size) => calls.push([start, size]));
  assert.deepEqual(calls, [
    [0, n * 2],
    [n * 3, 3],
  ]);
});

await test('survey blocks preserve each original cell and retain skirts outside the view', () => {
  for (const n of [39, 78, 156, 312]) {
    const indices = gridIndices(n);
    const cells = new Set<number>();
    for (let i = 0; i < indices.length; i += 6) {
      const a = indices[i]!;
      const b = a + n + 1;
      assert.ok(a % (n + 1) < n && a < n * (n + 1));
      assert.deepEqual(indices.slice(i, i + 6), [a, b, a + 1, b, b + 1, a + 1]);
      cells.add(a);
    }
    assert.equal(cells.size, n * n);
    if (n < 156) continue;
    const view = new Frustum().setFromProjectionMatrix(new Matrix4());
    const calls: number[][] = [];
    drawGround(new Float32Array([50, 50, 100]), 10, indices.length + 24 * n, view, (a, b) =>
      calls.push([a, b]),
    );
    assert.deepEqual(calls, [[indices.length, 24 * n]]);
  }
});
