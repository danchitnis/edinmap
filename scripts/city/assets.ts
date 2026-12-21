// Run from the project root. A clean checkout needs only Node to restore an
// existing release. Source regeneration additionally uses Python and curl.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const target = 'public/city/v1';
const cache = resolve(process.env.CITY_CACHE || '.city-cache');
const manifest = 'manifest.json';
type Manifest = Record<string, string>;
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const tiles = Array.from({ length: 960 }, (_, n) => n + '.bin');

function validate(input: unknown): Manifest {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw Error('Invalid city manifest.');
  const files = input as Record<string, unknown>;
  const names = Object.keys(files);
  if (
    names.length !== 980 ||
    !tiles.every((name) => Object.hasOwn(files, name)) ||
    !names.every(
      (name) =>
        /^(?:\d+\.bin|[a-z]+\.mesh)$/.test(name) &&
        typeof files[name] === 'string' &&
        /^[a-f0-9]{64}$/.test(files[name]),
    ) ||
    names.filter((name) => name.endsWith('.mesh')).length !== 20
  )
    throw Error('Expected checksums for all 960 city cells and 20 landmarks.');
  return files as Manifest;
}

function indexAssets(dir: string) {
  const names = readdirSync(dir)
    .filter((name) => /\.(bin|mesh)$/.test(name))
    .sort();
  return validate(
    Object.fromEntries(names.map((name) => [name, digest(readFileSync(join(dir, name)))])),
  );
}

function missing(files: Manifest) {
  return Object.keys(files).filter((name) => {
    const file = join(target, name);
    return !existsSync(file) || digest(readFileSync(file)) !== files[name];
  });
}

function run(command: string, args: string[], cwd?: string) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: 'inherit',
    env: { ...process.env, CITY_CACHE: cache },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error('Failed to run ' + command + ' ' + args.join(' '));
}

function generate(work: string, fresh: boolean, pilot: boolean) {
  const venv = join(cache, 'venv');
  const python = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (!existsSync(python)) run(process.env.PYTHON || 'python3', ['-m', 'venv', venv]);
  run(python, [
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '-q',
    '-r',
    'scripts/city/requirements.txt',
  ]);
  for (const step of [
    'fetch.py',
    'survey.py',
    'council.py',
    'extract.py',
    'details.py',
    'build.py',
    'streets.py',
    'network.py',
    'adopted.py',
    'spans.py',
    'dean.py',
    'castle.py',
    'refine.py',
    'estates.py',
    'landmarks.ts',
    'validate.py',
    'check.ts',
  ]) {
    console.log('Running ' + step);
    const args = [join(import.meta.dirname, step)];
    if (fresh && ['fetch.py', 'survey.py', 'council.py', 'adopted.py'].includes(step))
      args.push('--fresh');
    if (step === 'validate.py') args.push('--publish');
    if (pilot && step === 'survey.py') args.push('--mode', 'pilot');
    if (pilot && ['refine.py', 'validate.py'].includes(step)) args.push('--pilot');
    run(step.endsWith('.ts') ? process.execPath : python, args, work);
  }
  const dir = join(work, target);
  const files = indexAssets(dir);
  writeFileSync(join(dir, manifest), JSON.stringify(files, null, 2) + '\n');
  return [
    ...Object.keys(files),
    'coverage.json',
    'sources.json',
    'estates.json',
    'water.dat',
    'tracks.dat',
    'dean.dat',
    'castle.dat',
    'spans.dat',
    ...Array.from({ length: 60 }, (_, i) => 'streets-' + i + '.dat'),
    manifest,
  ];
}

async function download(work: string, host: string | undefined) {
  const files = validate(JSON.parse(readFileSync(join(target, manifest), 'utf8')));
  const names = missing(files);
  if (!names.length) return names;
  if (!host)
    throw Error(
      names.length +
        ' city files missing or stale. Run npm run city:generate or npm run city:download -- https://your-map-host before continuing.',
    );
  console.log('Restoring ' + names.length + ' city assets.');
  const base = new URL('/city/v1/', host);
  if (!['https:', 'http:'].includes(base.protocol)) throw Error('Expected a website URL.');
  const dir = join(work, target);
  mkdirSync(dir, { recursive: true });
  // Trust the hashes in this checkout, not a manifest returned by the host.
  for (let i = 0; i < names.length; i += 6) {
    const results = await Promise.allSettled(
      names.slice(i, i + 6).map(async (name) => {
        const response = await fetch(new URL(name, base), { signal: AbortSignal.timeout(30000) });
        if (!response.ok) throw Error(name + ' returned HTTP ' + response.status);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (digest(bytes) !== files[name])
          throw Error('Wrong release or corrupt response for ' + name);
        writeFileSync(join(dir, name), bytes);
      }),
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
  return names;
}

async function main() {
  const [operation, argument] = process.argv.slice(2);
  const host = operation === 'download' && argument ? argument : process.env.CITY_ASSET_HOST;
  if (!operation || !['ensure', 'download', 'generate'].includes(operation))
    throw Error('Expected ensure, download or generate.');
  if (operation === 'generate' && argument && !['--fresh', '--pilot', '--stage'].includes(argument))
    throw Error('Expected --fresh, --stage or --pilot.');
  if (operation === 'download' && !host)
    throw Error('Pass the EdinMap site URL or set CITY_ASSET_HOST.');
  // Build apart from both the public directory and the raw input cache. A
  // failed fetch or invalid generation leaves the existing map unchanged.
  mkdirSync('.city-cache', { recursive: true });
  const work = mkdtempSync(resolve('.city-cache', 'build-'));
  try {
    const ready =
      operation === 'generate'
        ? generate(work, argument === '--fresh', argument === '--pilot')
        : await download(work, host);
    if (!ready.length) return;
    if (operation === 'generate') {
      if (argument === '--pilot' || argument === '--stage') {
        const folder = work.replace(
          /build-([^/]+)$/,
          (argument === '--pilot' ? 'pilot-' : 'stage-') + '$1',
        );
        renameSync(work, folder);
        console.log('Preview ready in ' + folder);
        return;
      }
      for (const report of ['refinement.json', 'fits.jsonl'])
        renameSync(join(work, report), join('.city-cache', report));
    }
    mkdirSync(target, { recursive: true });
    for (const name of ready) renameSync(join(work, target, name), join(target, name));
    console.log('City assets ready in ' + target);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
