import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { cityGrid } from '../shared/grid.ts';
import { validateAssets } from '../shared/manifest.ts';

await test('different city origin, extent and tile size, including negative coordinates', () => {
  const g = cityGrid({ cols: 3, rows: 2, west: -6, north: 7, span: 9 });
  for (let i = 0; i < g.count; i++) {
    const { x, z } = g.origin(i);
    assert.equal(g.tileAt(x, z), i);
    assert.equal(g.tileAt(x + 8.9, z + 8.9), i);
  }
  assert.equal(g.tileAt(21, 7), -1);
  assert.equal(g.tileAt(-6, 25), -1);
  assert.throws(() => cityGrid({ ...g, cols: 0 }));
});
await test('a city without landmarks still requires every tile and safe asset names', () => {
  const hash = 'a'.repeat(64),
    good = { '0.bin': hash, '1.bin': hash, 'water.dat': hash };
  const check = (obj: unknown) => validateAssets(obj, 2, 0, ['water.dat']);
  assert.equal(check(good), good);
  assert.throws(() => check({ ...good, '1.bin': 'incorrect' }));
  assert.throws(() => check({ '0.bin': hash, 'water.dat': hash }));
  assert.throws(() => check({ ...good, '../file': hash }));
});
await test('shared modules are independent of cities, modes and applications', () => {
  for (const file of readdirSync('shared', { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts')) continue;
    assert.doesNotMatch(
      readFileSync('shared/' + file, 'utf8'),
      /['"](?:#city|[^'"]*\/(?:cities|modes|apps))\//,
    );
  }
});

import { walkingInput } from '../controllers/keyboard.ts';
await test('walking combines a virtual stick and keys without duplicating equivalent controls', () => {
  const keys = new Set(['KeyW', 'ArrowUp', 'KeyA', 'ShiftRight']);
  assert.deepEqual(walkingInput(keys, 0, 0.25), { f: 1, s: -0.75, sprint: true });
  keys.clear();
  assert.deepEqual(walkingInput(keys), { f: 0, s: 0, sprint: false });
});

import grades from '../shared/walking.json' with { type: 'json' };
import { paceFactor } from '../modes/walking/walkProfile.ts';
import { measure } from '../tools/measure.ts';
await test('desktop and browser share the same grade response', () => {
  for (const [grade, expected] of grades) assert.ok(Math.abs(paceFactor(grade) - expected!) < 1e-5);
});
await test('reconstruction rejects unknown bytes before decoding', async () => {
  await assert.rejects(measure('README.md'), /Unreviewed image/);
});

import { gzipSync } from 'node:zlib';
import { readTile } from '../shared/tile.ts';
import { spatialIndex, surfaceHeight } from '../shared/surface.ts';
await test('a second city decodes and resolves a path, wall, bridge, water and cell edge', async () => {
  const grid = cityGrid({ cols: 2, rows: 1, span: 8, west: -8, north: 0 });
  const metadata = Buffer.from(
    JSON.stringify({
      v: 1,
      b: [[1, 0, 80, 1, 1, '', [[-70, 10, -20, 10, -20, 60, -70, 60]]]],
      t: [],
      p: [[-80, 30, -10, 30, 0, 0]],
      w: [[-10, 0, -10, 80, 30, 30]],
      d: [[-70, 70, 10, 70, 40, 40, 5]],
    }),
  );
  const len = Buffer.alloc(4);
  len.writeUInt32LE(metadata.length);
  const cells = Buffer.alloc(64);
  cells[0] = 2;
  const encoded = gzipSync(Buffer.concat([len, metadata, cells]));
  const data = await readTile(new Response(encoded), grid.span);
  const loaded = [{ near: spatialIndex(data) }];
  const floor = (x: number, z: number, last?: number) => {
    const id = grid.tileAt(x, z);
    return surfaceHeight(
      loaded,
      id === 0 ? data.land : new Uint8Array(64),
      grid.span,
      grid.origin(id),
      x,
      z,
      0,
      last,
    );
  };
  assert.equal(floor(-7.9, 0.1), undefined);
  assert.equal(floor(-6, 1.2), undefined);
  assert.equal(floor(-6, 3), 0);
  assert.equal(floor(-1, 3), undefined);
  assert.equal(floor(-4, 7), 4);
  assert.equal(floor(-4, 7, 0), 0);
  assert.equal(floor(0.1, 7, 4), 4);
  await assert.rejects(readTile(new Response(encoded), 9), /dimensions/);
  await assert.rejects(readTile(new Response(null, { status: 404 }), grid.span), /unavailable/);
});

import { validatePhoto } from '../tools/validate-photo.ts';
import recipe from '#city/castle-photo.json' with { type: 'json' };
await test('a cached reconstruction accepts only measured rows and known metadata', () => {
  const rows = recipe.rows.map(() =>
    recipe.bays.map((x) => ({
      offset: (x - recipe.wall[0]!) / (recipe.wall[1]! - recipe.wall[0]!),
      width: 0.03,
    })),
  );
  const photo = { recipe, rows };
  validatePhoto(photo);
  const extra = { ...photo, image: 'unexpected' };
  assert.throws(() => validatePhoto(extra));
  rows[0]![0]!.offset = NaN;
  assert.throws(() => validatePhoto(photo));
});

import { facing, estimate, type Point } from '../shared/frontages.ts';
import type { Building } from '../shared/tile.ts';
await test('street estimates exclude rear walls, distant examples, other types and self', () => {
  const block: Building = [22, 0, 100, 7, 1, '', [[0, 0, 80, 0, 80, -60, 0, -60]]];
  const path: Point[] = [
    [-20, 7],
    [30, 7],
  ];
  const face = facing(block, 0, path)!;
  assert.equal(face.length, 8);
  assert.equal(face.side, 1);
  assert.equal(facing(block, 2, path), undefined);
  assert.equal(facing(block, 1, path), undefined);
  assert.equal(
    estimate(face, [
      { face, bays: 2 },
      { face: { ...face, id: 33, kind: 6 }, bays: 3 },
      { face: { ...face, id: 44, station: 300 }, bays: 3 },
    ]),
    undefined,
  );
  const a = { face: { ...face, id: 23, station: 25 }, bays: 4 };
  const b = { face: { ...face, id: 24, station: 210 }, bays: 2 };
  assert.deepEqual(estimate(face, [b, a]), { bays: 4, neighbors: [23, 24] });
  assert.deepEqual(estimate(face, [b, a]), estimate(face, [a, b]));
});
