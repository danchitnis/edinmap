import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { visibility, walkingView } from '../src/map/city/visibility.ts';
import { skyline } from '../src/map/city/skyline.ts';
import { origin, type Tile } from '../src/map/city/data.ts';
import { Batch } from '../src/map/city/geometry.ts';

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
    const vertices = skyline(id, tile, [batch.finish()]);
    assert.equal(vertices.byteLength, 24);
    assert.deepEqual([...vertices.slice(0, 4)], [-43, 1234, 6262, 31 * 1024 + 16 * 32 + 1]);
  }
});
