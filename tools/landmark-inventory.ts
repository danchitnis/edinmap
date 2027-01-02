import { kingsParts, gateWalls } from '#city/survey/architecture.ts';
// Assemble the actual runtime shells, including mapped openings. Data files
// under .survey-input are short-lived interchange files, never release assets.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Batch, type Buffers } from '../shared/geometry.ts';
import { decode } from '#city/data.ts';
import { webBuilding } from '#city/rendering.ts';
import { building } from '#city/mesh.ts';
import { surveyPhotos } from '#city/survey/register.ts';
import { royalSites } from '#city/survey/studySites.ts';
import { quarterPart, podium } from '#city/survey/quarter.ts';
import { rossFountain } from '#city/survey/gardens.ts';
import { airportScene } from '#city/survey/airside.ts';
import field from '#city/survey/airfield.json' with { type: 'json' };
import { city } from '#city/index.ts';

const out = '.survey-input/',
  source = 'public/city/v1/';
mkdirSync(out, { recursive: true });
for (const name of ['Forth.blend', 'landmarks.blend', 'landmarks.json'])
  copyFileSync('data/edinburgh/blender/' + name, out + name);
const photos = surveyPhotos().filter((p) => p.tags.includes('Landmarks') && p.site);
const titles = new Map(photos.map((p) => [p.site!, p.title]));
// Two of the 22 original overlays are on otherwise ordinary buildings.
const overlayShells = new Map([
  [108954506, 'Edinburgh Futures Institute'],
  [53129758, "Surgeons' Hall"],
]);
const names = new Map<number, string>([
  ...overlayShells,
  [934453366, 'National Museum of Scotland • Chambers Street'],
  [3186066754, 'National Museum of Scotland • modern wing'],
  [579457452, 'Scotsman Hotel'],
  [577848354, 'Scotsman Hotel • turret'],
  [47629872, 'Engineering workshops'],
  [261399754, 'Engineering block'],
  [12351298, 'Engineering Forum'],
  [1994071024, 'Nucleus Building'],
  [47629842, 'Scottish Microelectronics Centre'],
  [197929214, 'Ocean Mist'],
  [199944828, 'Tangible'],
  [210524754, 'La Belle Esperance'],
  [687800498, 'John Lewis'],
  [1525307852, 'Roomzzz and Everyman'],
  [1525307854, 'St James Square west'],
  [1525307856, 'New Eidyn north'],
  [1708873394, 'W Edinburgh'],
  [2574644776, 'St James Quarter south'],
]);
const footprints: Record<number, number[]> = {};
const groups: {
  id: number;
  site: number;
  name: string;
  cell: number;
  part: number;
  kind: string;
  model: string;
  count: number;
}[] = [];

const buffers: Buffer[] = [];
function add(
  geo: Buffers,
  id: number,
  site: number,
  name: string,
  cell: number,
  kind: string,
  model = '',
  part = -1,
) {
  if (
    !geo.positions.length ||
    !geo.positions.every(Number.isFinite) ||
    !geo.attributes.every(Number.isFinite)
  )
    throw Error('Invalid ' + name);
  groups.push({ id, site, name, cell, part, kind, model, count: geo.positions.length / 9 });
  buffers.push(Buffer.from(geo.positions.buffer), Buffer.from(geo.attributes.buffer));
}
for (let cell = 0; cell < city.grid.count; cell++) {
  const data = readFileSync(source + cell + '.bin');
  const bytes = gunzipSync(data);
  const { b: buildings } = JSON.parse(bytes.toString('utf8', 4, 4 + bytes.readUInt32LE())) as {
    b: [number, number, number, number, number, string][];
  };
  if (
    !buildings.some(
      ([id, , , , , model]) => model || titles.has(id) || names.has(id) || royalSites.has(id),
    )
  )
    continue;
  const t = await decode(new Response(data), cell);
  for (const [part, b] of t.b.entries()) {
    const [id, , , , , model] = b,
      study = royalSites.get(id);
    if (!model && !titles.has(id) && !names.has(id) && !study) continue;

    const batch = new Batch(),
      name = names.get(id) ?? study?.name ?? titles.get(id) ?? model;
    if (kingsParts.has(id)) {
      if (part !== kingsParts.get(id) || b[6].length !== 1 || footprints[part])
        throw Error('Unexpected campus footprint ' + id);
      footprints[part] = b[6][0]!;
      groups.push({ id, site: id, name, cell, part, kind: 'survey', model, count: 0 });
      continue;
    }
    const quarter = quarterPart(b, cell, part);
    if (quarter) podium(batch, b, part, true);
    else if (!webBuilding(cell)(batch, b, t.f?.[part], part, t.openings?.[part])) {
      if (!model && id !== 82599952 && !overlayShells.has(id))
        throw Error('Missing landmark ' + id);
      building(batch, b, t.p, true, t.f?.[part], t.grade, undefined, undefined, t.openings?.[part]);
      if (model) {
        const mesh = gunzipSync(readFileSync(source + model + '.mesh')),
          n = mesh.length / 32;
        if (n)
          add(
            {
              positions: new Float32Array(mesh.buffer, mesh.byteOffset, n * 3).slice(),
              attributes: new Float32Array(mesh.buffer, mesh.byteOffset + n * 12, n * 5).slice(),
            },
            id,
            id,
            name + ' roof',
            cell,
            'profile',
            model,
            part,
          );
      }
    }
    const geometry = batch.finish();
    if (geometry.positions.length)
      add(
        geometry,
        id,
        study?.id ?? id,
        name,
        cell,
        quarter ? 'quarter' : study || (!model && !overlayShells.has(id)) ? 'survey' : 'shell',
        model,
        part,
      );
  }
}

add(rossFountain(), 124133434, 124133434, 'Ross Fountain', 423, 'survey');
for (let i = 0; i < city.grid.count; i++) {
  const g = airportScene(i, true);
  if (g) add(g, 4147210, 4147210, 'Airport • stands and lights ' + i, i, 'airfield');
}
// Check the castle shell separately from the photo-matched north wall.
const covered = new Set(groups.map((g) => g.site));
if (!covered.has(581223964)) throw Error('Castle absent');
for (const id of [...titles.keys(), ...names.keys()])
  if (!covered.has(id)) throw Error('Missing ' + id);
writeFileSync(out + 'sites.raw', Buffer.concat(buffers));
writeFileSync(
  out + 'sites.json',
  JSON.stringify({ groups, field, footprints, gateWalls }, null, 2),
);
console.log(
  groups.length,
  'pieces',
  covered.size,
  'sites',
  titles.size,
  'photo IDs including Castle wall',
  buffers.reduce((n, b) => n + b.length, 0),
  'bytes',
);
