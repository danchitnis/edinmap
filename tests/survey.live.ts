import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterWindow } from '../cities/edinburgh/grid.ts';
import { readPatch } from '../apps/web/map/source.ts';

if (process.env.EDINMAP_OFFLINE === '1') {
  const { rangeResponse } = await import('./offline/survey.ts');
  globalThis.fetch = async (input, init) => {
    const body = rangeResponse(
      input instanceof Request ? input.url : input.toString(),
      new Headers(init?.headers).get('range') ?? '',
    );
    return new Response(body, { status: 206 });
  };
}

// Measurements checked independently with libtiff via Pillow. Coordinates in metres.
const points = [
  ['Airport', 5, 314200, 673900, 30.419, 30.438],
  ['Castle', 8, 325130, 673500, 130.424, 137.881],
  ['Arthur’s Seat', 8, 327530, 672950, 248.373, 248.411],
  ['Dalkeith', 14, 333300, 667400, 54.93428, 67.249],
  ['Leith', 3, 326900, 675900, 9.632, 9.648],
] as const;
for (const [name, tile, e, n, dtm, dsm] of points) {
  await test(name + ' matches the source at 50 cm', async () => {
    const x = (e % 5000) * 2,
      y = (5000 - (n % 5000)) * 2;
    for (const layer of ['dtm', 'dsm'] as const) {
      const patch = {
        layer,
        tile,
        col: Math.floor(x / 312.5),
        row: Math.floor(y / 312.5),
        depth: 5,
      };
      const { left, top, right } = rasterWindow(patch);
      const data = await readPatch(patch);
      const actual = data[(y - top) * (right - left) + x - left]!;
      assert.ok(
        Math.abs(actual - (layer === 'dtm' ? dtm : dsm)) < 0.001,
        name + ' ' + layer + ' ' + actual,
      );
    }
  });
}
