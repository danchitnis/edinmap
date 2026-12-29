import assert from 'node:assert/strict';
import test from 'node:test';
import { fittedHeight } from '#city/grades.ts';
import { recordStreets } from '../tools/street-plan.ts';

await test('The native street plan keeps paint order, line widths and metre coordinates', () => {
  const ops = recordStreets(
    [
      ['road', 'tar', 60, 2, [[0, 0, 200, 0]]],
      ['double', 'tar', 0, 0, [[0, 30, 200, 30]]],
      ['zebra', 'tar', 20, 0, [[100, -30, 100, 30]]],
      ['bay', 'tar', 1, 0, [[900, 900, 950, 950]]],
    ],
    0,
    0,
    25,
  );
  assert.deepEqual(
    ops.find(([c]) => c === 0xe5e3d6),
    [0xe5e3d6, 0.14, false, [2, 4], [[3, 0, 17, 0]]],
  );
  assert.deepEqual(
    ops.find(([c]) => c === 0xe6e4dc),
    [0xe6e4dc, 2.4, false, [0.45, 0.48], [[10, -3, 10, 3]]],
  );
  assert.deepEqual(
    ops.slice(-2).map(([c, w]) => [c, w]),
    [
      [0xd5b954, 0.33],
      [0x50555a, 0.11],
    ],
  );
  assert.equal(
    ops.some(([c]) => c === 0xdddcd0),
    false,
  );
});

await test('fitted paint replaces the survey stripe and marks a raised crossing', () => {
  const ops = recordStreets(
    [
      ['road', 'tar', 60, 2, [[0, 0, 200, 0]]],
      ['centre', 'tar', 60, 2, [[0, 23, 200, 23]]],
      [
        'hatch',
        'tar',
        2,
        0,
        [
          [90, 0, 110, 44],
          [90, 44, 110, 0],
        ],
      ],
      ['zebra', 'tar', 20, 0, [[100, -30, 100, 30]]],
    ],
    0,
    0,
    25,
  );
  assert.deepEqual(
    ops.filter(([c]) => c === 0xe5e3d6),
    [[0xe5e3d6, 0.14, false, [2, 4], [[3, 2.3, 17, 2.3]]]],
  );
  assert.deepEqual(
    ops.find(([c]) => c === 0xffcf24),
    [
      0xffcf24,
      0.135,
      false,
      [],
      [
        [9, 0, 11, 4.4],
        [9, 4.4, 11, 0],
      ],
    ],
  );
  assert.ok(ops.findIndex(([c]) => c === 0xffcf24) < ops.findIndex(([c]) => c === 0xe6e4dc));
});

await test('street ground repairs only change the specified half-metre samples', () => {
  const grade = {
    x: 0,
    z: 0,
    nodes: new Int32Array(0),
    street: { x: 0, z: 0, width: 1250, samples: new Map([[0, 4]]) },
  };
  assert.equal(fittedHeight(grade, 0.25, 0.25, 5), 4);
  assert.equal(fittedHeight(grade, 0.75, 0.25, 5), 5);
  assert.equal(fittedHeight(grade, 0, 0, 5), 5);
  assert.equal(fittedHeight(grade, 0.25, 0.25, -999), -999);
});
