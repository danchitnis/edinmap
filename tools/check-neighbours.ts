// Leave each manually matched building and any coincident context views out.
// This checks local style transfer, not the correctness of the manual labels.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '#city/index.ts';
import { observations, PhotoIndex } from '#city/survey/index.ts';
import { Colours } from '#city/districts.ts';
import { decode, type Building, type Detail } from '#city/data.ts';

const walls = observations.filter((s) => s.wall);
const subjects = new Map(walls.map((s) => [s.wall!.id, s]));
const cells = new Set(walls.map((s) => s.wall!.cell));
const examples: [Building, Detail][] = [];
const buildings = new Map<string, [Building, Detail | undefined]>();
for (let cell = 0; cell < city.grid.count; cell++) {
  const file = join('public', city.webPath, cell + '.bin');
  const t = await decode(new Response(readFileSync(file)), cell);
  for (const [part, b] of t.b.entries()) {
    const info = t.f?.[part];
    if (info?.c !== undefined) examples.push([b, info]);
    if (cells.has(cell) && subjects.has(b[0])) buildings.set(cell + '/' + part, [b, info]);
  }
}
function model(index?: PhotoIndex) {
  const c = new Colours(index);
  for (const [b, info] of examples) c.add(b, info);
  return c;
}
const base = model();
let eligible = 0,
  correct = 0,
  previous = 0;
for (const [id, s] of subjects) {
  const { cell, part } = s.wall!;
  const [b, info] = buildings.get(cell + '/' + part)!;
  const rest = observations.filter(
    (o) => o.wall?.id !== id && Math.hypot(o.x - s.x, o.z - s.z) > 14,
  );
  const check = model(new PhotoIndex(rest)).describe(b, info, cell, part);
  if (!check?.evidence) continue;
  const before = base.describe(b, info)!.family;
  eligible++;
  correct += Number(check.family === s.family);
  previous += Number(before === s.family);
  console.log(s.title, '· observed', s.family, '· baseline', before, '· estimated', check.family);
}
console.log({ subjects: subjects.size, eligible, previous, correct });
