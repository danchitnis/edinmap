import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Batch } from '../shared/geometry.ts';
import { decode, tileAt, type Tile } from '#city/data.ts';
import { streetscape } from '#city/streetscape.ts';
import { observations } from '#city/survey/index.ts';
import validation from '#city/survey/validation.json' with { type: 'json' };
import { campusBuilding } from '#city/survey/campus.ts';
import { StreetSurvey, streetSources, notes, surfacePass } from '#city/survey/streets.ts';

const sources = [...observations, ...streetSources];
const sight = { ...streetSources[0]!, id: 1, camera: [-4, 0], subject: [180, 0] };
const field = new StreetSurvey(
  [sight, { ...sight, id: 2, camera: [2, 3], subject: [2, 3] }],
  [
    { id: 1, surface: 'dark', trees: 'garden' },
    { id: 2, lamp: 'short' },
  ],
);
await test('Street evidence is independent per layer, bounded and continuous across cell borders', () => {
  for (const x of [-1, 1]) {
    assert.ok(field.active(tileAt(x, 0)));
    assert.equal(field.near('surface', x, 0)?.note.id, 1);
    assert.equal(field.near('lamp', x, 0)?.note.id, 2);
    assert.equal(field.near('bench', x, 0), undefined);
  }
  assert.equal(field.near('trees', 180, 0), undefined);
  assert.throws(() => new StreetSurvey([], [{ id: 1 }]), /Invalid street/);
});
await test('Surface adjustments respect material masks, edge coverage, water and paint', () => {
  const pixels = new Uint8ClampedArray([
    80, 85, 90, 255, 80, 85, 90, 250, 83, 118, 139, 255, 213, 185, 84, 255,
  ]);
  const map = new Uint16Array([0, 1, 2, 3]),
    changes = new Map();
  const raw = pixels.slice();
  surfacePass(field, changes, map, pixels, 0, 0, 2);
  assert.notEqual(map[0], 0);
  assert.deepEqual([...map.slice(1)], [1, 2, 3]);
  assert.deepEqual(pixels, raw);
  assert.deepEqual(changes.get(1), [1, 0, 0, 0, 0, 0]);
});
await test('Crown and lamp adjustments preserve conifers and collision positions', async () => {
  const t = await decode(new Response(readFileSync('public/city/v1/465.bin')), 465);
  const empty: Tile = { ...t, b: [], p: [], s: [], d: [] };
  const place = (f?: StreetSurvey) => {
    const scene = streetscape(empty, 0, f);
    scene.populate(
      [
        [0, 0, 0, 80, 25, 1, 0, 2, 1],
        [35, 0, 0, 80, 25, 1, 0, 1, 2],
      ],
      [[100, 0, 'lamp', 1]],
      () => 10,
      () => false,
    );
    return scene;
  };
  const prev = place(),
    now = place(field);
  assert.deepEqual(prev.circles, now.circles);
  assert.equal(now.items.length, 3);
  assert.deepEqual(prev.items[0], now.items[0]);
  assert.ok(now.items[1]![5] < prev.items[1]![5]);
  assert.equal(now.items[2]![6], 0.76);
});
await test('Each architectural study resolves to its mapped part and stays within a shared geometry budget', async () => {
  const survey = new StreetSurvey(sources, notes);
  for (const k of ['page', 'id', 'sha256'] as const) {
    const all = [...sources, ...validation];
    assert.equal(new Set(all.map((s) => s[k])).size, all.length);
  }
  const mesh = new Batch();
  for (const { campus: c, id } of notes) {
    if (!c) continue;
    const t = await decode(new Response(readFileSync('public/city/v1/' + c.cell + '.bin')), c.cell);
    const b = t.b[c.part]!;
    assert.equal(survey.campus(b, c.cell, c.part)?.id, id);
    assert.throws(() => survey.campus(b, c.cell, c.part + 1), /Moved/);
    assert.throws(() => campusBuilding(mesh, b, undefined, { ...c, id: 0 }), /Invalid campus/);
    campusBuilding(mesh, b, t.f?.[c.part], c);
  }
  const { positions, attributes } = mesh.finish();
  assert.ok(positions.every(Number.isFinite) && attributes.every(Number.isFinite));
  assert.ok(positions.length > 0 && positions.length / 9 < 50000, String(positions.length / 9));
});
