import { cityInputs } from './paths.ts';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, basename } from 'node:path';
import assert from 'node:assert/strict';
import catalog from '#city/sources.json' with { type: 'json' };
import { city } from '#city/index.ts';
import survey from '#city/mile/survey.json' with { type: 'json' };
import recipe from '#city/castle-photo.json' with { type: 'json' };
const cache = cityInputs;
const root = join('public', city.webPath);
const { files } = JSON.parse(readFileSync(join(root, 'sources.json'), 'utf8')) as {
  files: Record<string, { url: string; license: string; bytes: number; sha256: string }>;
};
const credits = readFileSync(join(root, '../credits.txt'), 'utf8');
const counts = new Map(catalog.map((c) => [c.source, 0]));
async function digest(name: string) {
  assert.equal(basename(name), name);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(join(cache, name))) hash.update(chunk as Buffer);
  return hash.digest('hex');
}
for (const [name, record] of Object.entries(files)) {
  const url = new URL(record.url);
  const matching = catalog.filter(
    (item) => url.href.startsWith(item.prefix) && item.license === record.license,
  );
  assert.equal(matching.length, 1, name);
  const item = matching[0]!;
  assert.ok(
    item.outputs.length &&
      item.conditions &&
      item.processing === 'derived-data' &&
      item.allowSourceInPack === false,
    name,
  );
  assert.ok(credits.includes(item.attribution), item.attribution);
  assert.equal(statSync(join(cache, name)).size, record.bytes, name);
  assert.equal(await digest(name), record.sha256, name);
  counts.set(item.source, counts.get(item.source)! + 1);
}
for (const item of catalog) assert.equal(counts.get(item.source), item.records, item.source);
if (process.argv.includes('--castle-photo')) {
  assert.equal(recipe.license, 'CC0-1.0');
  assert.ok(credits.includes(recipe.page));
  assert.equal(await digest(basename(recipe.url)), recipe.sha256, recipe.title);
}
console.log('Verified cached sources', Object.fromEntries(counts));

if (process.argv.includes('--mile')) {
  const seen = new Set<string>();
  for (const { reference: r } of survey) {
    assert.equal(r.license, 'CC-BY-SA-2.0');
    assert.match(r.file, /^[0-9]+\.jpg$/);
    assert.equal(sha256(readFileSync(join(cache, 'mile', r.file))), r.sha256, r.page);
    seen.add(r.file);
  }
  console.log('Verified Royal Mile reference images', seen.size);
}
function sha256(file: Buffer) {
  return createHash('sha256').update(file).digest('hex');
}
