import { cityInputs } from './paths.ts';
// Isolate image decoding and fitting from packing. Only geometry and numeric
// measurements can cross the boundary, bound to the source building and recipe.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import recipe from '#city/castle-photo.json' with { type: 'json' };
import { city } from '#city/index.ts';
import { decode } from '#city/data.ts';
import { castleCell, prepareCastle, type Castle } from '#city/castle.ts';
import { castleRelief } from '#city/facades.ts';
import { vertices } from '../shared/vertices.ts';
import { validatePhoto } from './validate-photo.ts';
import { measure, type Measurements } from './measure.ts';

const sha = (input: Uint8Array) => createHash('sha256').update(input).digest('hex');
const source = (file: string) => readFileSync(join('public', city.webPath, file));
const inputs = () => ({
  footprint: sha(source(castleCell + '.bin')),
  grade: sha(source('castle.dat')),
  algorithm: sha(readFileSync(new URL(import.meta.resolve('#city/facades.ts')))),
  decoder: sha(readFileSync(new URL('./measure.ts', import.meta.url))),
  dependencies: sha(readFileSync('package-lock.json')),
});
type RecordFile = { photo: Measurements; inputs: ReturnType<typeof inputs>; sha256: string };
export async function loadRelief(folder: string) {
  const record = JSON.parse(readFileSync(join(folder, 'record.json'), 'utf8')) as RecordFile;
  assert.deepEqual(record.inputs, inputs(), 'Stale façade inputs');
  validatePhoto(record.photo);
  const mesh = readFileSync(join(folder, 'relief.mesh'));
  assert.equal(sha(mesh), record.sha256, 'Damaged façade mesh');
  assert.ok(mesh.length > 0 && mesh.length % 72 === 0, 'Invalid triangle count');
  const rebuilt = await fit(record.photo);
  assert.ok(mesh.equals(rebuilt.mesh), 'Geometry does not match measurements');
  return { mesh, photo: record.photo };
}
export async function reconstruct() {
  const photo = await measure(join(cityInputs, basename(recipe.url)));
  validatePhoto(photo);
  return fit(photo);
}
async function fit(photo: Measurements) {
  const tile = await decode(new Response(source(castleCell + '.bin')), castleCell);
  prepareCastle(tile, JSON.parse(gunzipSync(source('castle.dat')).toString()) as Castle);
  const index = tile.b.findIndex((b) => b[0] === recipe.id);
  assert.ok(index >= 0);
  const building = tile.b[index]!;
  const relief = castleRelief(tile, index, photo.rows);
  // The wall sits above access height. Verify the new geometry stays within
  // the survey envelope and leaves the base building and passages unchanged.
  const base = building[1] / 10,
    roof = base + building[2] / 10;
  let min = Infinity,
    max = -Infinity;
  for (let i = 1; i < relief.positions.length; i += 3) {
    const y = relief.positions[i]!;
    min = Math.min(min, y);
    max = Math.max(max, y);
  }
  assert.ok(min > base + 2.5 && max <= roof, 'Façade exceeds vertical envelope');
  const mesh = vertices(relief);
  return {
    mesh,
    photo,
    record: {
      photo,
      inputs: inputs(),
      sha256: sha(mesh),
      node: process.version,
      clearance: min - base,
      roofMargin: roof - max,
    },
  };
}
if (import.meta.main) {
  const folder = process.argv[2];
  if (!folder) throw Error('Supply a new directory under data/edinburgh/prepared');
  const { mesh, record } = await reconstruct();
  mkdirSync(dirname(folder), { recursive: true });
  mkdirSync(folder);
  writeFileSync(join(folder, 'relief.mesh'), mesh);
  writeFileSync(join(folder, 'record.json'), JSON.stringify(record, null, 2) + '\n');
  console.log({
    vertices: mesh.length / 24,
    sha256: record.sha256,
    clearance: record.clearance,
    roofMargin: record.roofMargin,
  });
}
