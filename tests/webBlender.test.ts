import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { blenderRoot } from '../tools/paths.ts';
import { Batch } from '../shared/geometry.ts';
import { placements, crown } from '../apps/web/map/gpu/placements.ts';
import { geometryDigest, webBlender } from '../tools/web-blender.ts';

await test('Blender profiles follow complete rotated walls and leave entrances clear', () => {
  const mesh = new Batch();
  mesh.quad(
    [128, 22, -800],
    [128, 22, -794.2],
    [128, 48.5, -794.2],
    [128, 48.5, -800],
    0xaa9988,
    1,
    5.8,
    6.5,
    -20,
  );
  const { positions: p, attributes: a } = mesh.finish();
  const { groups, data } = placements(p, a, []);
  assert.equal(groups.find((g) => g.slot === 4)?.count, 3);
  assert.equal(groups.find((g) => g.slot === 5)?.count, 1);
  assert.deepEqual(
    [...data.slice(3, 8)].map((x) => +x.toFixed(3)),
    [0, 5.8, 1, 1, 1],
  );
  assert.equal(placements(p.slice(0, 9), a, []).groups.length, 0);
  p[16] = 55;
  assert.equal(placements(p, a, []).groups.length, 0);
});

await test('tree placement preserves lean, crown aspect and duplicate suppression', () => {
  const { groups, data } = placements(
    [],
    [],
    [
      [200, 300, 740, 170, 42, 8, -9, 1, 1, 12],
      [0, 0, 0, 120, 35, 0, 0, 2, 2, 0],
    ],
  );
  assert.equal(groups.length, 1);
  assert.deepEqual(
    [...data].map((x) => +x.toFixed(2)),
    [20, 74, 30, 0.8, 5.04, 17, 3.5, -0.9],
  );
  for (const pine of [false, true]) {
    const v = crown(pine);
    assert.equal(v.filter((x, i) => i % 6 === 5 && Math.abs(x) > 1).length, 18 * 6);
    assert.ok(v.every(Number.isFinite));
  }
});

await test('a timetable change preserves the landmark match, a geometry change invalidates it', () => {
  const manifest = { '425.bin': 'a', 'layers.dat': 'b' };
  assert.equal(geometryDigest(manifest), geometryDigest({ 'calendar.dat': 'c', '425.bin': 'a' }));
  assert.notEqual(geometryDigest(manifest), geometryDigest({ ...manifest, '425.bin': 'd' }));
});

await test('reviewed web export preserves every mip level and all 22 landmarks', (t) => {
  const path = blenderRoot + '/materials.bin';
  const models = blenderRoot + '/landmarks.bin';
  if (!existsSync(path) || !existsSync(models)) return t.skip('Requires local Blender bakes');
  const raw = readFileSync(path);
  const manifest = JSON.parse(readFileSync('public/city/v1/manifest.json', 'utf8')) as Record<
    string,
    string
  >;
  const { files, inventory } = webBlender(manifest);
  const get = (name: string) => gunzipSync(files.get(inventory[name]!)!);
  const base = get('base'),
    fine = get('fine');
  let offset = 0,
    source = 4;
  for (let side = 512; side >= 1; side /= 2) {
    const n = side * side * 4;
    for (let layer = 0; layer < 24; layer++) {
      const p = source + layer * 1398100;
      const start = offset + layer * n;
      assert.ok(
        raw.subarray(p, p + n).equals((side === 512 ? fine : base).subarray(start, start + n)),
      );
    }
    source += n;
    if (side !== 512) offset += 24 * n;
  }
  assert.equal(base.toString('ascii', offset, offset + 4), 'KIT1');
  let sites = 0,
    triangles = 0;
  for (const key of Object.keys(inventory).filter((k) => /^\d+$/.test(k))) {
    const data = get(key);
    let i = 0;
    while (i < data.length) {
      const n = data.readUInt32LE(i);
      assert.ok(n > 0 && n % 3 === 0);
      sites++;
      triangles += n / 3;
      i += 28 + n * 16;
    }
    assert.equal(i, data.length);
  }
  assert.equal(sites, 22);
  assert.equal(triangles, 153940);
});
