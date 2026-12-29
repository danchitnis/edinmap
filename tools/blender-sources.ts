// Separate, opt-in artist download. Never archive the working directory.
import { zipSync, unzipSync } from 'fflate';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';
import { photoCredits } from '#city/survey/index.ts';
import sources from '../cities/edinburgh/pipeline/blender-sources.json' with { type: 'json' };
import { blenderRoot } from './paths.ts';

const out = resolve(process.argv[2] ?? '');
if (!out.endsWith('.zip') || lstatSync(out, { throwIfNoEntry: false }))
  throw Error('Pass a new .zip path');
const files: Record<string, Buffer> = {};
for (const [name, digest] of Object.entries(sources)) {
  const file = join(blenderRoot, name);
  if (!/^[A-Za-z]+\.blend$/.test(name) || !lstatSync(file).isFile())
    throw Error('Unexpected scene ' + name);
  const bytes = readFileSync(file);
  if (createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Unreviewed Blender scene ' + name);
  const scene = zstdDecompressSync(bytes);
  // Shorter paths can leave a previous directory in the unused field bytes.
  const renderPath = '//' + name.replace(/\.blend$/, '.png\0');
  const offset = scene.indexOf(renderPath);
  const tail = offset + Buffer.byteLength(renderPath);
  if (
    scene.toString('ascii', 0, 7) !== 'BLENDER' ||
    scene.includes('/Users/') ||
    scene.includes('/home/') ||
    scene.includes('/var/folders/') ||
    scene.includes('/private/') ||
    scene.includes('/tmp/') ||
    scene.includes('//\0ers/') ||
    offset < 0 ||
    scene.subarray(tail, tail + 64).some((b) => b !== 0 && b !== 32)
  )
    throw Error('Check scene format and local paths in ' + name);
  files[name] = bytes;
}
files['credits.txt'] = Buffer.from(
  readFileSync('public/city/credits.txt', 'utf8') + '\n' + photoCredits(),
);
// The reviewed projects already use Zstandard compression.
writeFileSync(out, zipSync(files, { level: 0 }), { flag: 'wx' });
const extracted = unzipSync(readFileSync(out));
for (const [name, bytes] of Object.entries(files)) {
  if (!extracted[name] || !bytes.equals(extracted[name])) throw Error('Failed to verify ' + name);
}
