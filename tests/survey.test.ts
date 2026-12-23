import { Batch } from '../shared/geometry.ts';
import { building } from '#city/mesh.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observations, PhotoIndex, photoCredits } from '#city/survey/index.ts';
import { Colours, palettes } from '#city/districts.ts';
import type { Building } from '#city/data.ts';
import { wallSample, paletteFit } from '../shared/photometry.ts';
import { catalogue, isFurnitureOrTree } from '#city/kit.ts';

const first = observations.find((o) => o.wall?.basis === 'address-17')!;
const w = first.wall!;
const house: Building = [
  w.id,
  0,
  120,
  2,
  1,
  '',
  [[25844, -17867, 25886, -17717, 25969, -17741, 25922, -17904]],
];
await test('Survey source identities, reuse records and annotated patches are complete', () => {
  const credits = photoCredits();
  for (const field of ['id', 'sha256', 'page'] as const)
    assert.equal(new Set(observations.map((o) => o[field])).size, observations.length);
  for (const o of observations) {
    assert.ok(o.title.trim() && o.author.trim() && credits.includes(o.page));
    assert.equal(o.license, 'CC-BY-SA-2.0');
    assert.match(
      o.page,
      /^https:\/\/(?:commons\.wikimedia\.org\/wiki\/File:|www\.geograph\.org\.uk\/photo\/)/,
    );
    assert.match(o.download, /^https:\/\/(?:upload\.wikimedia\.org|s\d+\.geograph\.org\.uk)\//);
    assert.match(o.sha256, /^[a-f0-9]{64}$/);
    assert.equal(o.sample.length, 2);
    assert.ok(o.sample.every((n) => Number.isInteger(n) && n >= 20 && n <= 980));
    assert.ok(Number.isInteger(o.rgb) && o.rgb > 0 && o.rgb < 0xffffff);
    assert.ok(o.family in palettes && Number.isInteger(o.floors) && o.floors > 0);
    assert.ok([o.x, o.z, ...o.camera, ...o.subject].every(Number.isFinite));
    if (o.wall) assert.ok(o.wall.basis && Number.isInteger(o.wall.bays) && o.wall.bays >= 0);
  }
});
await test('Two views of one front resolve to one match. Reordered or moved footprints fail closed', () => {
  const index = new PhotoIndex(),
    c = new Colours(index);
  const a = c.describe(house, undefined, w.cell, w.part)!;
  assert.equal(a.source, 'observed');
  assert.equal(a.evidence?.refs.length, 2);
  assert.equal(a.evidence?.edge, 1);
  assert.equal(a.evidence?.bays, 3);
  assert.equal(a.evidence?.feature, 'iron');
  assert.deepEqual(a.evidence?.entrance, { bay: 0, paint: 0xb82c2e });
  assert.throws(
    () => new PhotoIndex([{ ...first, wall: { ...w, entrance: { bay: w.bays, paint: 0 } } }]),
    /Invalid entrance/,
  );
  const neighbour = structuredClone(house);
  neighbour[0]++;
  assert.equal(
    index.match(neighbour, undefined, first.x, first.z, 'ashlar', 0, 0)?.entrance,
    undefined,
  );
  assert.equal(c.describe(house, { c: 0xff9911 }, w.cell, w.part)?.color, 0xff9911);
  const other = structuredClone(house);
  other[0]++;
  assert.throws(() => c.describe(other, undefined, w.cell, w.part), /footprint/);
  other[0] = w.id;
  other[6][0]![2] = 0;
  assert.throws(() => c.describe(other, undefined, w.cell, w.part), /footprint/);
  assert.throws(() => new PhotoIndex([first, { ...first, floors: 5 }]), /Conflicting/);
  assert.equal(isFurnitureOrTree(catalogue.indexOf('ironGuard')), false);
});
await test('Local estimates need compatible independent subjects, never cascade and respect gaps', () => {
  const a = { ...first, x: 0, z: 0 };
  delete a.wall;
  const b = { ...a, id: 2, x: 30 };
  const one = new PhotoIndex([a]),
    pair = new PhotoIndex([a, b]);
  assert.equal(one.match(house, undefined, 20, 0, 'ashlar', 1, 1)?.kind, 'local');
  assert.equal(one.match(house, undefined, 96, 0, 'ashlar', 1, 1), undefined);
  assert.equal(one.match(house, undefined, 20, 0, 'villa', 1, 1), undefined);
  assert.equal(pair.match(house, undefined, 20, 0, 'villa', 1, 1)?.family, 'ashlar');
  assert.equal(
    new PhotoIndex([a, { ...b, x: 5 }]).match(house, undefined, 20, 0, 'villa', 1, 1),
    undefined,
  );
  assert.equal(pair.match(house, undefined, 20, 0, 'modern', 1, 1), undefined);
  assert.equal(pair.match(house, { l: 6 }, 20, 0, 'ashlar', 1, 1), undefined);
  assert.equal(pair.match(house, undefined, 291, 0, 'ashlar', 1, 1), undefined);
  assert.deepEqual(new Colours(pair).describe(house), new Colours().describe(house));
});
await test('A single outlier cannot change patch medians. Colour fitting is independent of view order', () => {
  const p = new Uint8ClampedArray(100 * 100 * 4).fill(120);
  p.fill(0, 5050 * 4, 5051 * 4);
  assert.equal(wallSample(p, 100, 100, [500, 500]), 0x787878);
  assert.throws(() => wallSample(p, 100, 100, [0, 0]));
  assert.equal(
    paletteFit([0x464653, 0xd4ad99], 0xa09080, 0.9),
    paletteFit([0xd4ad99, 0x464653], 0xa09080, 0.9),
  );
});
await test('A mapped entrance on the opposite edge does not hide the surveyed entrance', () => {
  const c = new Colours(new PhotoIndex());
  function painted(doors: [number, number][]) {
    const m = new Batch();
    const info = { d: doors };
    const a = c.describe(house, info, w.cell, w.part)!;
    building(m, house, [], true, info, undefined, undefined, { ...a, edge() {} });
    const mesh = m.finish();
    return mesh.attributes.some((v, i) => i % 5 === 1 && v === w.entrance!.paint);
  }
  assert.ok(painted([]));
  assert.ok(painted([[0, 70]]));
  assert.ok(!painted([[1, 17]]));
});
