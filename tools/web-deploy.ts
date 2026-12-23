import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '../cities/edinburgh/index.ts';
import { validateWebManifest } from '../cities/edinburgh/pipeline/manifest.ts';

const prefix = city.webPath.slice(1);
const webFiles = [
  'github.svg',
  'mark.svg',
  'views/buildings.jpg',
  'views/slope.jpg',
  'views/terrain.jpg',
  'city/credits.txt',
  ...['manifest', 'sources', 'coverage', 'estates'].map((name) => prefix + name + '.json'),
];

function webManifest() {
  const raw: unknown = JSON.parse(readFileSync(join('public', prefix, 'manifest.json'), 'utf8'));
  return validateWebManifest(raw);
}

// Public files are copied verbatim by Astro, even when Git ignores them.
export function checkAssets(root: string, built: boolean, manifest = webManifest()) {
  const expected = new Set([...webFiles, ...Object.keys(manifest).map((name) => prefix + name)]);
  if (built) {
    expected.add('index.html');
    expected.add('photo-survey.json');
  }
  let total = 0;
  let bytes = 0;
  function visit(name: string) {
    const path = join(root, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const entry of readdirSync(path)) visit(name ? name + '/' + entry : entry);
      return;
    }
    if (!stat.isFile()) throw Error('Expected a regular web file at ' + path);
    const generated =
      built && (name === '_headers' || /^_astro\/[\w.-]+[.-][\w-]{8}\.(js|css|woff2?)$/.test(name));
    if (!generated && !expected.delete(name)) throw Error('Unexpected web asset ' + path);
    const sha = name.startsWith(prefix) && manifest[name.slice(prefix.length)];
    if (built && sha && createHash('sha256').update(readFileSync(path)).digest('hex') !== sha)
      throw Error('Web city checksum mismatch for ' + path);
    total++;
    bytes += stat.size;
  }
  visit('');
  if (expected.size) throw Error('Missing web asset ' + expected.values().next().value);
  return { total, bytes };
}

export function checkPublic() {
  checkAssets('public', false);
}

export function checkWorker() {
  const worker = '.cloudflare/output/v1/workers/default';
  // This app is prerendered. A server bundle needs a separate review before shipping.
  if (
    !lstatSync(worker).isDirectory() ||
    readdirSync(worker).some((name) => !['assets', 'worker.config.json'].includes(name)) ||
    !lstatSync(join(worker, 'worker.config.json')).isFile()
  )
    throw Error('Unexpected Cloudflare Worker output');
  const { total, bytes } = checkAssets(join(worker, 'assets'), true);
  console.log('Checked web assets:', total, 'files,', bytes, 'bytes');
}
