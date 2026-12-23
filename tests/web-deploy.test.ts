import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkAssets } from '../tools/web-deploy.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync('.web-test-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function write(name: string, text = '') {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  for (const name of [
    'mark.svg',
    'github.svg',
    'views/terrain.jpg',
    'views/slope.jpg',
    'views/buildings.jpg',
    'city/credits.txt',
    'city/v1/manifest.json',
    'city/v1/sources.json',
    'city/v1/estates.json',
    'city/v1/coverage.json',
  ])
    write(name);
  write('city/v1/0.bin', 'web');
  const manifest = { '0.bin': createHash('sha256').update('web').digest('hex') };
  return { root, write, check: (built = false) => checkAssets(root, built, manifest) };
}

await test('public cannot smuggle desktop packs, raw photos or generated-looking scripts into the build', (t) => {
  const { root, write, check } = fixture(t);
  check();
  for (const name of [
    'city/v1/kit.bin',
    'city/v1/survey.bin',
    'edinburgh-v1.tar.aaa',
    'apps/desktop/src/main.rs',
    'survey/photo.jpg',
    '_astro/extra.12345678.js',
  ]) {
    write(name);
    assert.throws(() => check(), /Unexpected web asset/);
    rmSync(join(root, name));
  }
  rmSync(join(root, 'mark.svg'));
  symlinkSync('github.svg', join(root, 'mark.svg'));
  assert.throws(() => check(), /regular web file/);
});

await test('Worker accepts web tiles and generated assets and rejects stale or extra data', (t) => {
  const { root, write, check } = fixture(t);
  assert.throws(() => check(true), /Missing web asset/);
  for (const name of [
    'index.html',
    'photo-survey.json',
    '_headers',
    '_astro/index.12345678.js',
    '_astro/index.12345678.css',
  ])
    write(name);
  check(true);
  write('_astro/desktop.12345678.tile');
  assert.throws(() => check(true), /Unexpected web asset/);
  rmSync(join(root, '_astro/desktop.12345678.tile'));
  write('city/v1/0.bin', 'desktop');
  assert.throws(() => check(true), /checksum mismatch/);
});
