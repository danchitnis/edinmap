// Compare the reviewed EFA1 export with the original evidence, independently of wall colour.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '#city/index.ts';
import { decode, origin, span } from '#city/data.ts';
import type { Frontages } from '#city/frontages.ts';
import { observations } from '#city/survey/index.ts';
import { openingSurvey } from '#city/survey/joinery.ts';
import { blenderRoot, checkDir } from './paths.ts';
import { districtColours, openingDesign } from './districts.ts';

const output = process.argv[2] ?? checkDir;
const bytes = readFileSync(join(blenderRoot, 'facades.bin'));
assert.equal(bytes.toString('ascii', 0, 4), 'EFA1');
const cells = JSON.parse(bytes.toString('utf8', 4)) as Frontages[];
assert.equal(cells.length, city.grid.count);
assert.deepEqual(new Set(openingSurvey.keys()), new Set(observations.map((p) => p.id)));
const colours = await districtColours();
const rows = [
  'Cell,Centre easting (m),Centre northing (m),Building parts,Direct windows,Local window estimates,No window reading,Direct doors or shutters,Local door estimates,No door reading',
];
const count = () => ({
  parts: 0,
  directWindows: 0,
  localWindows: 0,
  unknownWindows: 0,
  directDoors: 0,
  localDoors: 0,
  unknownDoors: 0,
});
const total = count();
for (const [id, plans] of cells.entries()) {
  const tile = await decode(
    new Response(readFileSync(join('public', city.webPath, id + '.bin'))),
    id,
  );
  const { x, z } = origin(id),
    cell = count();
  for (const [key, plan] of Object.entries(plans)) {
    const part = Number(key),
      b = tile.b[part]!;
    const e = colours.describe(b, tile.f?.[part], id, part)!.evidence;
    const design = plan[5] >> 2;
    assert.equal(
      design,
      openingDesign(b, e),
      'Stale opening design in cell ' + id + ' part ' + part,
    );
    const direct = e?.kind === 'observed';
    if (direct && (design || e.entrance)) assert.equal(plan[6]?.[0], e.edge);
    if (e?.entrance) assert.deepEqual(plan[6]?.slice(1, 3), [e.entrance.bay, e.entrance.paint]);
    const win = design % 10 !== 0 && design !== 9;
    const door = design >= 10 || design === 9 || !!e?.entrance;
    for (const c of [cell, total]) {
      c.parts++;
      c[win ? (direct ? 'directWindows' : 'localWindows') : 'unknownWindows']++;
      c[door ? (direct ? 'directDoors' : 'localDoors') : 'unknownDoors']++;
    }
  }
  rows.push(
    [id, city.centre[0] + x + span / 2, city.centre[1] - z - span / 2, ...Object.values(cell)].join(
      ',',
    ),
  );
}
const credits = ['Photo ID,Title,Scope,Window appearance,Door appearance,Author,Licence,Source'];
for (const p of observations) {
  const [window, paint] = openingSurvey.get(p.id)!;
  const door =
    p.id === 165092705
      ? 'red roller shutter'
      : paint === 'lightSlits'
        ? 'light with narrow glazing'
        : (paint ?? 'unclear');
  const row = [
    p.id,
    p.title,
    p.wall ? 'matched frontage' : p.housing ? 'housing group' : 'local reference',
    window === 'darkFrame' ? 'dark frame' : window,
    door,
    p.author,
    p.license,
    p.page,
  ];
  credits.push(
    row
      .map(
        (v) =>
          '"' +
          String(v)
            .replace(/^[=+@-]/, "'$&")
            .replaceAll('"', '""') +
          '"',
      )
      .join(','),
  );
}
mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'opening-coverage.csv'), rows.join('\n') + '\n');
writeFileSync(join(output, 'opening-sources.csv'), credits.join('\n') + '\n');
console.log(observations.length, 'views', total);
