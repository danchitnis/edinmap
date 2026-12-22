import assert from 'node:assert/strict';
import test from 'node:test';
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
