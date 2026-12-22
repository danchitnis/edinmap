import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { visibility, walkingView } from '../apps/web/map/city/visibility.ts';
import { skyline } from '../cities/edinburgh/skyline.ts';
import { origin, type Tile } from '../cities/edinburgh/data.ts';
import { Batch } from '../shared/geometry.ts';

await test('Walking view loads the facing sector up to full fog, including partial tiles', () => {
  const camera = new PerspectiveCamera(71, 1.6, 0.05, 10500);
  camera.position.y = 250;
  camera.updateMatrixWorld();
  const initial = visibility.value;
  try {
    visibility.value = 500;
    assert.ok(walkingView(camera)(-100, -600, 200));
    assert.ok(!walkingView(camera)(-100, -2400, 200));
    visibility.value = 5000;
    const north = walkingView(camera);
    assert.ok(north(-100, -2400, 200));
    assert.ok(!north(-100, 2200, 200));
    assert.ok(!north(-100, -5300, 200));
    visibility.value = 10000;
    assert.ok(walkingView(camera)(-100, -9400, 200));
    assert.ok(!walkingView(camera)(-100, -10300, 200));
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    const south = walkingView(camera);
    assert.ok(!south(-100, -2400, 200));
    assert.ok(south(-100, 2200, 200));
  } finally {
    visibility.value = initial;
  }
});

await test('Skyline vertices preserve landmark positions and colour at both survey extremes', () => {
  const tile: Tile = { v: 1, b: [], t: [], w: [], p: [], d: [], land: new Uint8Array() };
  for (const id of [0, 959]) {
    const { x, z } = origin(id);
    const batch = new Batch();
    batch.tri([x - 4.3, 123.4, z + 626.2], [x, 10, z], [x + 40, 30, z + 2], 0xf88008);
    const { plain: vertices } = skyline(id, tile, [batch.finish()]);
    assert.equal(vertices.byteLength, 24);
    assert.deepEqual([...vertices.slice(0, 4)], [-43, 1234, 6262, 31 * 1024 + 16 * 32 + 1]);
  }
});

await test('Zoomed skyline walls keep storeys and mapped doors without texturing roofs or trees', () => {
  const id = 424;
  const { x, z } = origin(id);
  const ring = [0, 0, 120, 0, 120, 90, 0, 90].map((v, i) => v + 10 * (i % 2 ? z : x));
  const tile: Tile = {
    v: 1,
    b: [[11, 500, 100, 4, 1, '', [ring]]],
    f: { 0: { l: 3, d: [[0, 50]] } },
    t: [[0, 0, 0, 80, 20, 0, 0, 1, 0]],
    w: [],
    p: [],
    d: [],
    land: new Uint8Array(),
  };
  const { plain, facades } = skyline(id, tile, []);
  assert.ok(plain.length > 8 * 3 * 4);
  assert.equal(facades.length, 4 * 6 * 7);
  assert.deepEqual([...facades.slice(4, 7)], [24, 0, -195]);
  assert.deepEqual([...facades.slice(18, 21)], [24, 120, 98]);
});
