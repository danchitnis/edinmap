import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { checkAssets, exportSite, checkRenderer } from '../tools/web-deploy.ts';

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
  return { root, write, manifest, check: (built = false) => checkAssets(root, built, manifest) };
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
    'city-overview.webp',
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
    'city-overview.webp',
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

await test('a web export leaves sibling city packs and releases intact on success and failure', (t) => {
  const { root, write, manifest } = fixture(t);
  const build = mkdtempSync('.web-test-');
  t.after(() => rmSync(build, { recursive: true, force: true }));
  const destination = join(build, 'web');
  const others = ['desktop/edinburgh/city.json', 'releases/v0.1.0/source.txt'];
  for (const name of others) {
    mkdirSync(dirname(join(build, name)), { recursive: true });
    writeFileSync(join(build, name), 'retain');
  }
  write('index.html', 'first');
  write('photo-survey.json', '{}');
  exportSite(root, destination, manifest);
  write('index.html', 'second');
  write('unknown.bin', 'extra');
  assert.throws(() => exportSite(root, destination, manifest), /Unexpected web asset/);
  assert.equal(readFileSync(join(destination, 'index.html'), 'utf8'), 'first');
  for (const name of others) assert.equal(readFileSync(join(build, name), 'utf8'), 'retain');
});

await test('all production chunks must be free of legacy renderers and include shared WGSL', (t) => {
  const { root, write } = fixture(t);
  write('_astro/map.12345678.js', '');
  assert.throws(() => checkRenderer(root), /Missing shared/);
  write('_astro/map.12345678.js', 'fn facade( fn brdf(');
  checkRenderer(root);
  for (const signature of ['WebGLRenderer', 'gl_Position', 'getContext("webgl2")']) {
    write('_astro/lazy.12345678.js', signature);
    assert.throws(() => checkRenderer(root), /Legacy renderer in lazy/);
  }
});
