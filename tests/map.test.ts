import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PageCache } from '../shared/cache.ts';
import { bounds, children, key, rasterWindow, roots, urlFor, type Patch } from '../cities/edinburgh/grid.ts';
import { localPoint } from '../apps/web/map/streets.ts';

await test('15 tiles per layer cover 25 × 15 km with a north-up grid', () => {
  const patches = [...roots('dtm'), ...roots('dsm')];
  assert.equal(new Set(patches.map(urlFor)).size, 30);
  assert.deepEqual(bounds(patches[0]!), { x: -12500, z: -7500, size: 5000 });
  assert.deepEqual(bounds(patches[14]!), { x: 7500, z: 2500, size: 5000 });
  assert.match(urlFor(patches[8]!), /NT27SE_50CM_DTM_PHASE5.tif$/);
  assert.notEqual(key(patches[8]!), key(patches[23]!));
});

await test('all quadtree windows cover their parent with a slope sampling margin', () => {
  let level: Patch[] = [roots('dtm')[8]!];
  for (let depth = 0; depth <= 5; depth++) {
    assert.equal(level.length, 4 ** depth);
    for (const patch of level) {
      const { left, right, top, bottom, u, v, span } = rasterWindow(patch);
      assert.ok(u >= 0 && v >= 0 && u + span <= right - left && v + span <= bottom - top);
      assert.ok(right - left <= 335 && bottom - top <= 335);
      if (depth === 5) assert.equal(bounds(patch).size / span, 0.5);
      const kids = children(patch);
      if (kids.length) {
        assert.equal(bounds(kids[0]!).x + bounds(kids[0]!).size, bounds(kids[1]!).x);
        assert.equal(bounds(kids[0]!).z + bounds(kids[0]!).size, bounds(kids[2]!).z);
      }
    }
    level = level.flatMap(children);
  }
  assert.equal(level.length, 0);
});

await test('cache retains visible entries and discards the least recently used offscreen resource', () => {
  const evicted: string[] = [];
  const cache = new PageCache<{ dispose(): void }>(3);
  for (const id of ['visible', 'castle', 'airport', 'leith'])
    cache.set(id, {
      dispose() {
        evicted.push(id);
      },
    });
  cache.get('castle');
  cache.trim(new Set(['visible']));
  assert.deepEqual(evicted, ['airport']);
  assert.ok(cache.has('castle') && cache.has('visible'));
});

await test('street coordinates at the castle align with the Scottish survey grid', () => {
  const [x, z] = localPoint(-3.2003, 55.9486);
  assert.ok(Math.hypot(x - 2630, z + 1000) < 100);
});

await test('every internal full-resolution edge has ten samples of ground on both sides', () => {
  const window = rasterWindow({ ...roots('dtm')[8]!, row: 8, col: 9, depth: 5 });
  assert.ok(window.u >= 10 && window.v >= 10);
  assert.ok(window.right - window.left - window.u - window.span >= 10);
  assert.ok(window.bottom - window.top - window.v - window.span >= 10);
});
