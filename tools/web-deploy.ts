import { createHash } from 'node:crypto';
import {
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import lamps from '../cities/edinburgh/pipeline/lamps.json' with { type: 'json' };
import { publicRoot, webBuild } from './paths.ts';
import { city } from '../cities/edinburgh/index.ts';
import { validateWebManifest } from '../cities/edinburgh/pipeline/manifest.ts';

// A compiled street edition exports its own heads from the matching EDM1 pack.
// Keep release inputs pinned to their separately reviewed checksum.
const stageLights = join(dirname(publicRoot), 'lamps.sha256');
const lampHash =
  publicRoot !== 'public' && existsSync(stageLights)
    ? readFileSync(stageLights, 'utf8').trim()
    : lamps['lamps.bin'];
if (!/^[a-f0-9]{64}$/.test(lampHash)) throw Error('Invalid lamp export checksum');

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

function webManifest(root = publicRoot) {
  const raw: unknown = JSON.parse(readFileSync(join(root, prefix, 'manifest.json'), 'utf8'));
  return validateWebManifest(raw);
}

// Public files are copied verbatim by Astro, even when Git ignores them.
export function checkAssets(
  root: string,
  built: boolean,
  manifest = webManifest(),
  replacing = false,
) {
  const expected = new Set([...webFiles, ...Object.keys(manifest).map((name) => prefix + name)]);
  // KIT1 light heads are a generated sidecar. Older web builds predate it.
  if (existsSync(join(root, 'lamps.bin'))) expected.add('lamps.bin');
  if (built) {
    expected.add('index.html');
    expected.add('photo-survey.json');
    // Older sites are checked again before atomic replacement.
    if (existsSync(join(root, 'city-overview.webp'))) expected.add('city-overview.webp');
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
    const bake =
      built && /^(?:blender-(?:base|fine|\d{1,3})|district\d{1,2})-([0-9a-f]{64})\.dat$/.exec(name);
    if (!generated && !bake && !expected.delete(name)) throw Error('Unexpected web asset ' + path);
    const sha = bake
      ? bake[1]
      : name === 'lamps.bin'
        ? lampHash
        : name.startsWith(prefix) && manifest[name.slice(prefix.length)];
    if ((built || name === 'lamps.bin') && sha) {
      const actual = createHash('sha256').update(readFileSync(path)).digest('hex');
      // The outgoing static site may still have the previously approved
      // KIT1 export. Never accept this older checksum for new build inputs.
      const previous =
        replacing &&
        name === 'lamps.bin' &&
        [
          '80f9a4a149886ac77c5049243b1d6a805f6d546112ae582285673b6e0eb4b760',
          '311191864f3a602c25e2d76f22d645862635ed30c6a67259938a45210e1141e7',
          '3f4bece05faabdae67bc1385e23643e80d2b6fd03ed5426ff4803865e587c1f7',
          '95b92678d0ecdab09b4a05e21535135e71c6cfec42c97523051311c2f7c95645',
        ].includes(actual);
      if (actual !== sha && !previous) throw Error('Web city checksum mismatch for ' + path);
    }
    total++;
    bytes += stat.size;
  }
  visit('');
  if (expected.size) throw Error('Missing web asset ' + expected.values().next().value);
  return { total, bytes };
}

export function checkPublic() {
  checkAssets(publicRoot, false);
}

// Keep a standalone static site beside the desktop build. Cloudflare owns
// its separate Worker output and can clear that directory on the next run.
export function exportSite(source: string, destination: string, manifest = webManifest()) {
  const parent = dirname(destination);
  mkdirSync(parent, { recursive: true });
  const stage = mkdtempSync(join(parent, '.web-stage-'));
  const next = join(stage, 'site'),
    previous = join(stage, 'previous');
  try {
    cpSync(source, next, { recursive: true, mode: constants.COPYFILE_FICLONE });
    checkAssets(next, true, manifest);
    if (existsSync(destination)) {
      // Refuse to remove an unrelated directory or a symlink.
      if (!lstatSync(destination).isDirectory())
        throw Error('Unexpected existing web output: ' + destination);
      checkAssets(destination, true, webManifest(destination), true);
      renameSync(destination, previous);
    }
    try {
      renameSync(next, destination);
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, destination);
      throw error;
    }
    rmSync(previous, { recursive: true, force: true });
  } finally {
    if (!existsSync(previous)) rmSync(stage, { recursive: true, force: true });
  }
}
// Inspect the new output only. Older static releases must remain restorable.
export function checkRenderer(root: string) {
  const chunks = join(root, '_astro');
  let shared = false;
  for (const name of readdirSync(chunks)) {
    if (!name.endsWith('.js')) continue;
    const code = readFileSync(join(chunks, name), 'utf8');
    if (
      /WebGLRenderer|ShaderMaterial|gl_Position|gl_FragColor|gl_FragDepth|#version 300 es|EXT_disjoint_timer_query|['"`]webgl2?['"`]/.test(
        code,
      )
    )
      throw Error('Legacy renderer in ' + name);
    if (code.includes('fn facade(') && code.includes('fn brdf(')) shared = true;
  }
  if (!shared) throw Error('Missing shared city WGSL');
}

export function checkWorker(overview: Buffer, bakes = new Map<string, Buffer>()) {
  const worker = '.cloudflare/output/v1/workers/default';
  // This app is prerendered. A server bundle needs a separate review before shipping.
  if (
    !lstatSync(worker).isDirectory() ||
    readdirSync(worker).some((name) => !['assets', 'worker.config.json'].includes(name)) ||
    !lstatSync(join(worker, 'worker.config.json')).isFile()
  )
    throw Error('Unexpected Cloudflare Worker output');
  writeFileSync(join(worker, 'assets', 'city-overview.webp'), overview, { flag: 'wx' });
  for (const [name, bytes] of bakes)
    writeFileSync(join(worker, 'assets', name), bytes, { flag: 'wx' });
  const { total, bytes } = checkAssets(join(worker, 'assets'), true);
  checkRenderer(join(worker, 'assets'));
  exportSite(join(worker, 'assets'), webBuild);
  console.log('Checked web assets:', total, 'files,', bytes, 'bytes in', webBuild);
}
