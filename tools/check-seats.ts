// Check the complete street models, including the street paint used outside adopted roads.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { city, streetGroup } from '#city/index.ts';
import { decode } from '#city/data.ts';
import { prepareLocal } from '#city/rendering.ts';
import {
  attachStreets,
  type StreetGroup,
  benchConflict,
  loadSections,
  streetHeight,
} from '#city/streetModel.ts';
import { cityWeb } from './paths.ts';

const read = (name: string) => readFileSync(join(cityWeb, name));
const compressed = async <T>(name: string) => JSON.parse(gunzipSync(read(name)).toString()) as T;
const groups = new Map<number, StreetGroup>();
const ids = new Set<number>();
const counts: Record<string, number> = {};
const rows = ['Cell,OSM node,Easting (m),Northing (m),Base height (m),In street scene,Check'];
const signal = new AbortController().signal;
for (let id = 0; id < city.grid.count; id++) {
  const t = await decode(new Response(read(id + '.bin')), id);
  if (t.sections)
    t.streetModel = await loadSections(
      t.sections,
      async (name) => Uint8Array.from(read(name)).buffer,
      t.power,
    );
  const model = t.streetModel;
  if (!model?.objects.some((o) => o[1] === 'bench')) continue;
  const group = streetGroup(id);
  if (!groups.has(group)) groups.set(group, await compressed('streets-' + group + '.dat'));
  attachStreets(t, id, groups.get(group)!);
  const missing: string[] = [];
  await prepareLocal(id, t, signal, missing, compressed);
  if (missing.length) throw Error('Missing geometry ' + missing.join(', '));
  for (const obj of model.objects) {
    const [osm, kind, x, z, , , , base] = obj;
    if (kind !== 'bench') continue;
    if (ids.has(osm)) throw Error('Duplicate seat ' + osm);
    ids.add(osm);
    const result = benchConflict(model, obj);
    const reason = result ?? 'Clear';
    counts[reason] = (counts[reason] ?? 0) + 1;
    rows.push(
      [
        id,
        osm,
        (city.centre[0] + x).toFixed(2),
        (city.centre[1] - z).toFixed(2),
        (streetHeight(model, x, z) ?? base).toFixed(3),
        result ? 'No' : 'Yes',
        reason,
      ].join(','),
    );
  }
}
if (process.argv[2]) writeFileSync(process.argv[2], rows.join('\n') + '\n');
console.log(city.grid.count, 'cells,', ids.size, 'bench records', counts);
