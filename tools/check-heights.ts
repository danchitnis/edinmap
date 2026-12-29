import { webForPack, cityInputs, desktopPack } from './paths.ts';
// Compare a 3 × 3 set of sample centres per cell, including both sides
// of each shared edge, against the local web survey and its grade overrides.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fromFile } from 'geotiff';
import assert from 'node:assert/strict';
import { city } from '#city/index.ts';
import { decode, origin, span } from '#city/data.ts';
import { castleCell, prepareCastle, type Castle } from '#city/castle.ts';
import { localDecks, prepareDecks, deanCell, type DeanData } from '#city/dean.ts';
import { fittedHeight } from '#city/grades.ts';
import { tiles } from '#city/grid.ts';
const folder = process.argv[2] ?? desktopPack;
const width = span * 2;
const cityWeb = webForPack(folder);
const web = (name: string) => readFileSync(join(cityWeb, name));
const read = <T>(name: string) => JSON.parse(gunzipSync(web(name)).toString()) as T;
let samples = 0,
  voids = 0,
  streetSamples = 0;
for (const [area, name] of tiles.entries()) {
  const tif = await fromFile(join(cityInputs, name + '_50CM_DTM_PHASE5.tif'));
  const image = await tif.getImage();
  const heights = await image.readRasters({ interleave: true });
  const step = image.getWidth() / width;
  const across = city.grid.cols / step;
  for (let r = 0; r < step; r++)
    for (let c = 0; c < step; c++) {
      const id =
        (Math.floor(area / across) * step + r) * city.grid.cols + (area % across) * step + c;
      const tile = await decode(new Response(web(id + '.bin')), id);
      const street = tile.grade?.street;
      if (localDecks.has(id))
        prepareDecks(tile, id, id === deanCell ? read<DeanData>('dean.dat') : undefined);
      if (id === castleCell) prepareCastle(tile, read<Castle>('castle.dat'));
      const bytes = gunzipSync(readFileSync(join(folder, id + '.tile')));
      const start = 8 + bytes.readUInt32LE(4);
      const { x, z } = origin(id);
      // Custom bridge and castle grades must retain the tile's survey repairs.
      assert.equal(tile.grade?.street, street);
      const regular = new Set([0, width / 2, width - 1]);
      const rows = new Set(regular);
      if (street) for (const k of street.samples.keys()) rows.add(Math.floor(k / width));
      for (const j of rows) {
        let h = 0;
        for (let i = 0; i < width; i++) {
          h = (h + bytes.readUInt16LE(start + 2 * (j * width + i))) & 0xffff;
          const probe = regular.has(j) && regular.has(i);
          if (street?.samples.has(j * width + i)) streetSamples++;
          else if (!probe) continue;
          const raw = heights[(r * width + j) * image.getWidth() + c * width + i]!;
          if (raw < -100) {
            assert.equal(h, 0);
            assert.ok(probe, 'Street repair on a void in ' + id);
            voids++;
            continue;
          }
          const value = tile.grade
            ? fittedHeight(tile.grade, x + i * 0.5 + 0.25, z + j * 0.5 + 0.25, raw)
            : raw;
          const cm = h > 55535 ? h - 65536 : h;
          assert.ok(Math.abs(value - cm / 100) <= 0.005001, 'Wrong ground height in ' + id);
          if (probe) samples++;
        }
      }
    }
  await tif.close();
}
assert.equal(samples + voids, 9 * city.grid.count);
console.log({ samples, voids, streetSamples });
