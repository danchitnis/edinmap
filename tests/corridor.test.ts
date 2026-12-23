import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inCorridor, projectRoute } from '../shared/corridor.ts';
import { compare, rectify, openings } from '../shared/window-fit.ts';
import { census, pilotTrees } from '#city/mile/street.ts';
import { loadCorridor } from '../tools/mile.ts';
import { planMile, mileInventory } from '#city/mile/index.ts';
import type { Point } from '../shared/frontages.ts';

await test('A crossing footprint survives even when all corners lie outside the rounded buffer', () => {
  const line: Point[] = [
    [0, 0],
    [10, 0],
    [10, 0],
  ];
  assert.equal(inCorridor([30, -90, 40, -90, 40, 90, 30, 90], line, 2), true);
  assert.equal(inCorridor([116, 0, 161, 0, 161, 10, 116, 10], line, 2), true);
  assert.equal(inCorridor([125, 0, 161, 0, 161, 10, 125, 10], line, 2), false);
  assert.equal(inCorridor([-20, -20, 150, -20, 150, 20, -20, 20], line, 0.1), true);
  assert.deepEqual(projectRoute(4, 3, line), { distance: 3, station: 4 });
});
await test('Corridor records have a unique cell, footprint and wall with no chain of estimates', async () => {
  const tiles = await loadCorridor(),
    footprint = census(tiles);
  assert.equal(footprint.length, 617);
  assert.equal(new Set(footprint.map((r) => r.id)).size, 615);
  const data = mileInventory(planMile(tiles)),
    keys = new Set<string>();
  const observed = new Set(data.filter((x) => x.source === 'observed').map((x) => x.id));
  assert.equal(observed.size, 7);
  assert.ok(data.length > 103);
  for (const f of data) {
    const key = [f.cell, f.part, f.edge].join('/');
    assert.ok(!keys.has(key));
    keys.add(key);
    assert.ok(footprint.some((q) => q.cell === f.cell && q.part === f.part && q.id === f.id));
    assert.ok(f.neighbors.every((n) => observed.has(n) && n !== f.id));
  }
  assert.ok([...tiles.entries()].reduce((n, [id, t]) => n + pilotTrees(t, id).length, 0) > 200);
});
await test('A rectified window is counted once and a blank wall has no openings', () => {
  const uv = rectify([
    [0, 0],
    [100, 1],
    [150, 70],
    [0, 80],
  ]);
  const p = uv(1, 1);
  assert.ok(Math.abs(p[0] - 150) < 0.001 && Math.abs(p[1] - 70) < 0.001);
  assert.throws(() =>
    rectify([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]),
  );
  const signal = Array.from({ length: 512 }, (_, i) => (Math.abs(i - 256) < 26 ? 30 : 180));
  for (const m of ['classifier', 'gradient'] as const) {
    const hit = openings(signal, 10, m);
    assert.equal(hit.length, 1);
    assert.ok(Math.abs(hit[0]! - 0.5) < 0.035);
    assert.deepEqual(openings(Array<number>(512).fill(90), 10, m), []);
  }
  assert.deepEqual(compare([0.4], [0.4, 0.42], 10), {
    matched: 1,
    missing: 1,
    extra: 0,
    meanErrorMetres: 0,
  });
});
