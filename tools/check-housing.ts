// Compare identical footprints with and without local housing groups.
// Select targets using survey geometry only, before looking at either finish.
import { readFileSync } from 'node:fs';
import { city } from '#city/index.ts';
import { type Building, type Detail, decode } from '#city/data.ts';
import { Colours, centre } from '#city/districts.ts';
import { observations, PhotoIndex } from '#city/survey/index.ts';
import validation from '#city/survey/validation.json' with { type: 'json' };
const old = new Colours(new PhotoIndex(observations.filter((p) => !p.housing && !p.landmark)));
const photos = new PhotoIndex(),
  current = new Colours(photos);
type Target = {
  b: Building;
  info: Detail | undefined;
  cell: number;
  part: number;
  distance: number;
};
const targets = new Map<number, Target>();
for (let cell = 0; cell < city.grid.count; cell++) {
  const tile = await decode(
    new Response(readFileSync('public/' + city.webPath + '/' + cell + '.bin')),
    cell,
  );
  tile.b.forEach((b, part) => {
    const info = tile.f?.[part];
    current.add(b, info, cell, part);
    old.add(b, info, cell, part);
    if (![1, 2, 3, 7].includes(b[3]) || b[5] || info?.parts || info?.tower) return;
    const [x, z] = centre(b);
    for (const q of validation) {
      const h = (info?.r?.[1] ?? b[2]) / 10 / q.floors;
      if (h < 2.3 || h > 5.4) continue;
      const distance = Math.hypot(q.x - x, q.z - z);
      if (distance < (targets.get(q.id)?.distance ?? 32))
        targets.set(q.id, { b, info, cell, part, distance });
    }
  });
}
photos.housing.fit();
const material = (family: string) =>
  ['ashlar', 'villa', 'tenement', 'redstone'].includes(family) ? 'stone' : family;
let before = 0,
  after = 0,
  hit = 0,
  matched = 0;
for (const q of validation) {
  const t = targets.get(q.id);
  if (!t) {
    console.log(q.title, 'no suitable target');
    continue;
  }
  const { b, info, cell, part } = t;
  const a = old.describe(b, info, cell, part),
    d = current.describe(b, info, cell, part);
  if (!a || !d) throw Error('Missing finish');
  matched++;
  before += Number(material(q.family) === material(a.family));
  after += Number(material(q.family) === material(d.family));
  hit += Number(!!d.evidence?.cluster);
  console.log(
    q.title,
    cell + '/' + part,
    'expected',
    q.family,
    a.family,
    '->',
    d.family,
    d.evidence?.cluster ?? 'fallback',
  );
}
console.log({ photos: validation.length, matched, hit, before, after });
