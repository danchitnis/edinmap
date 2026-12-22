import { city } from '../index.ts';
/** Exercise both geometry paths for the whole dataset, outside the normal build. */
import { readFileSync } from 'node:fs';
import { decode } from '../data.ts';
import { geometry } from '../mesh.ts';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
const landmarks = new Set<string>();
for (const detail of [false, true]) {
  let largest = 0,
    id = -1;
  for (let i = 0; i < city.grid.count; i++) {
    const tile = await decode(new Response(readFileSync('public/city/v1/' + i + '.bin')), i);
    for (const [, , , , , model] of tile.b) {
      if (!model || landmarks.has(model)) continue;
      landmarks.add(model);
      const bytes = gunzipSync(readFileSync('public/city/v1/' + model + '.mesh'));
      assert.ok(bytes.length > 0 && bytes.length % (3 * 8 * 4) === 0, model);
      assert.ok(
        new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4).every(Number.isFinite),
        model,
      );
    }
    const { positions, attributes } = geometry(tile, detail);
    const size = positions.byteLength + attributes.byteLength;
    if (size > largest) {
      largest = size;
      id = i;
    }
    assert.ok(positions.length % 9 === 0 && positions.length * 5 === attributes.length * 3);
    for (const values of [positions, attributes])
      for (let v = 0; v < values.length; v++) {
        if (!Number.isFinite(values[v])) throw Error('Non-finite coordinate in cell ' + i);
      }
  }
  console.log({ detail, largest, id });
}
assert.equal(landmarks.size, 20, 'All landmark meshes must have owners');
