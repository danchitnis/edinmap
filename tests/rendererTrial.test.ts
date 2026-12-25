import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { matrix } from '../tools/trial.ts';
import { extras, presets, routes } from '../apps/web/trial/scenarios.ts';

await test('renderer trial has three rounds with isolated WebGPU extras', () => {
  const jobs = matrix();
  assert.equal(jobs.length, 123);
  assert.equal(new Set(jobs.map((j) => JSON.stringify(j))).size, jobs.length);
  for (const profile of presets)
    for (const route of routes)
      for (let repeat = 0; repeat < 3; repeat++) {
        const group = jobs.filter(
          (j) => !j.extra && j.profile === profile && j.route === route && j.repeat === repeat,
        );
        assert.deepEqual(
          group.map((j) => j.api),
          ['webgpu'],
        );
        assert.ok(group.every((j) => j.seconds === (route === 'sustained' ? 20 : 4)));
      }
  const variants = jobs.filter((j) => j.extra);
  assert.equal(variants.length, 42);
  assert.ok(variants.every((j) => j.api === 'webgpu' && j.profile === 'Ultra'));
  assert.deepEqual(new Set(variants.map((j) => j.extra)), new Set(Object.keys(extras)));
  const smoke = matrix(true);
  assert.deepEqual(
    smoke.map((j) => j.api),
    ['webgpu'],
  );
  assert.ok(smoke.every((j) => j.seconds === 1 && j.profile === 'Ultra' && j.route === 'mile'));
});

await test('desktop and browser use the same city shader source', () => {
  const shared = 'shared/shaders/city.wgsl';
  assert.ok(readFileSync('apps/desktop/src/render.rs', 'utf8').includes(shared));
  assert.ok(readFileSync('apps/web/map/gpu/renderer.ts', 'utf8').includes(shared + '?raw'));
  const shader = readFileSync(shared, 'utf8');
  for (const fn of ['facade', 'brdf']) {
    const declaration = 'fn ' + fn + '(';
    assert.ok(shader.includes(declaration));
    for (const file of ['apps/desktop/src/scene.wgsl', 'apps/web/map/gpu/map.wgsl'])
      assert.ok(!readFileSync(file, 'utf8').includes(declaration));
  }
});

await test('light grids keep overlapping sources at zero and across wrapped negative coordinates', async () => {
  const { markLight, lampSide, siteSide } = await import('../apps/web/map/gpu/lightGrid.ts');
  const lamps = new Uint32Array(lampSide ** 2);
  markLight(lamps, lampSide, 16, 31, -15, -15, 15, 15);
  markLight(lamps, lampSide, 16, 0, -17, -17, 1, 1);
  for (const cell of [0, 31, 31 * 32, 32 * 32 - 1]) assert.equal(lamps[cell], 0x80000001);
  assert.equal(lamps[30], 1);
  assert.equal(lamps[1], 0);
  const { siteGrid, installations } = await import('../apps/web/map/floodlights.ts');
  for (let offset = 0; offset < installations.length; offset += 16) {
    const [x, , z, , east, , south] = installations.subarray(offset, offset + 8);
    for (const u of [x!, east!])
      for (const v of [z!, south!]) {
        const index = (Math.floor(v / 128) & 255) * siteSide + (Math.floor(u / 128) & 255);
        assert.ok(siteGrid[index]! & (1 << (offset / 16)));
      }
  }
});
