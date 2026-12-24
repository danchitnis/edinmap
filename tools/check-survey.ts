import { cityInputs } from './paths.ts';
import { streetSources } from '#city/survey/streets.ts';
import validation from '#city/survey/validation.json' with { type: 'json' };
// Offline reproduction from locally cached, individually credited originals.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { observations } from '#city/survey/index.ts';
import { wallSample } from '../shared/photometry.ts';
const measure = process.argv.includes('--measure');
function checkedBytes(item: { id: number; sha256: string }) {
  const bytes = readFileSync(join(cityInputs, 'frontages', item.id + '.jpg'));
  if (createHash('sha256').update(bytes).digest('hex') !== item.sha256)
    throw Error('Changed source ' + item.id);
  return bytes;
}
for (const s of streetSources) checkedBytes(s);
for (const item of [...observations, ...validation]) {
  const bytes = checkedBytes(item);
  const img = await loadImage(bytes);
  const ctx = createCanvas(img.width, img.height).getContext('2d');
  ctx.drawImage(img, 0, 0);
  const rgb = wallSample(
    ctx.getImageData(0, 0, img.width, img.height).data,
    img.width,
    img.height,
    item.sample,
  );
  if (measure) item.rgb = rgb;
  if (item.rgb !== rgb) throw Error('Changed measurement ' + item.id);
}
if (measure)
  writeFileSync(
    new URL('../cities/edinburgh/survey/observations.json', import.meta.url),
    JSON.stringify(observations, null, 2) + '\n',
  );
if (measure)
  writeFileSync(
    new URL('../cities/edinburgh/survey/validation.json', import.meta.url),
    JSON.stringify(validation, null, 2) + '\n',
  );
console.log(observations.length, 'survey and', validation.length, 'validation photographs checked');

console.log(streetSources.length, 'additional streetscape photograph hashes checked');
