import { seatAngle, streetModel } from '#city/streetscape.ts';
import { catalogue, isFurnitureOrTree } from '#city/kit.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Colours, areaAt } from '#city/districts.ts';
import { buildKit, checkKit, tally } from '../tools/districts.ts';
import { SpatialIndex } from '../shared/spatial.ts';
import type { Building } from '#city/data.ts';
function house(x: number, z: number, id = 1): Building {
  return [
    id,
    100,
    120,
    2,
    1,
    '',
    [[x * 10, z * 10, x * 10 + 80, z * 10, x * 10 + 80, z * 10 + 80, x * 10, z * 10 + 80]],
  ];
}
await test('Nearby evidence crosses tile edges but respects kind, height and explicit colour', () => {
  const s = new Colours(),
    b = house(625, -200);
  s.add(house(608, -200, 2), { c: 0xa36450 });
  assert.equal(s.describe(b)?.source, 'estimated');
  s.add(house(595, -210, 3), { c: 0xa36450 });
  assert.equal(s.describe(b)?.source, 'nearby');
  assert.equal(s.describe(b)?.family, 'brick');
  assert.equal(s.describe(b, { c: 0xffff00 })?.color, 0xffff00);
  b[2] = 190;
  assert.equal(s.describe(b)?.source, 'estimated');
  b[2] = 120;
  b[3] = 1;
  assert.equal(s.describe(b)?.source, 'estimated');
  assert.equal(s.describe(house(1020, -200))?.source, 'estimated');
});
await test('Equivalent footprints use distinct local designs, special models are left alone', () => {
  const c = new Colours();
  assert.equal(c.describe(house(2500, -1750))?.family, 'ashlar');
  assert.equal(c.describe(house(4276, -4527), { r: [1, 120, 0, 0, 0] })?.family, 'modern');
  assert.equal(areaAt(8080, -1731), 'seaside');
  const b = house(3250, -1040);
  b[5] = 'castle';
  assert.equal(c.describe(b), undefined);
});
await test('Geometry library, instance bounds and cross-bucket path queries', () => {
  checkKit(buildKit());
  assert.throws(() => tally([[999, 0, 0, 0, 0, 1, 1, 1]]));
  const p = new SpatialIndex<number>();
  p.insert(-90, 1, 10, 3, 5, 1);
  assert.deepEqual(p.at(-43, -2), [1]);
  assert.deepEqual(p.at(80, 0), []);
});

await test('Street designs follow local use and retain physical obstacles across the catalogue', () => {
  for (const [area, light, seat, bin] of [
    ['terrace', 'lantern', 'ironSeat', 'bin'],
    ['shore', 'harbour', 'quaySeat', 'quayBin'],
    ['docks', 'twinColumn', 'bench', 'squareBin'],
    ['suburb', 'column', 'bench', 'squareBin'],
  ] as const) {
    const names = (['lamp', 'bench', 'bin'] as const).map((kind) => streetModel(kind, area, true));
    assert.deepEqual(names, [light, seat, bin]);
    for (const name of names) assert.ok(isFurnitureOrTree(catalogue.indexOf(name)));
  }
  assert.equal(streetModel('lamp', 'estate', false), 'parkLamp');
  assert.equal(isFurnitureOrTree(catalogue.indexOf('bay')), false);
});

await test('Benches face away from boundary walls and cannot cut through corners', () => {
  const wall: [number, number, number, number, number, number] = [-20, 0, 20, 0, 800, 800];
  assert.equal(seatAngle([wall], 0, 7, 1.94), 0);
  assert.equal(Math.abs(seatAngle([wall], 0, -7, 0)!), Math.PI);
  assert.equal(seatAngle([wall], 0, 2, 0), undefined);
  assert.equal(seatAngle([wall, [9, 0, 9, 20, 800, 800]], 0, 7, 0), undefined);
  assert.equal(seatAngle([wall], 0, 26, 1.94), 1.94);
  const angle = seatAngle([[22639, 11768, 22599, 11770, 834, 836]], 22626, 11776, -1.941);
  assert.ok(angle !== undefined && Math.abs(angle) < 0.06);
});
