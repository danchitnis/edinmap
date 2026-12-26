import { blenderRoot, cityInputs, pythonEnv, webStage } from '../../../tools/paths.ts';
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

import lamps from './lamps.json' with { type: 'json' };
import blender from './blender.json' with { type: 'json' };
import previews from './previews.json' with { type: 'json' };
import { city } from '../index.ts';
import { validateWebManifest as validate } from './manifest.ts';
import type { Manifest } from '../../../shared/manifest.ts';
const target = 'public' + city.webPath.slice(0, -1);
const cache = resolve(cityInputs);
const manifest = 'manifest.json';

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
function indexAssets(dir: string) {
  const names = readdirSync(dir)
    .filter((name) => /\.(bin|mesh|dat)$/.test(name))
    .sort();
  return validate(
    Object.fromEntries(names.map((name) => [name, digest(readFileSync(join(dir, name)))])),
  );
}

function missing(files: Manifest, folder: string) {
  return Object.keys(files).filter((name) => {
    const file = join(folder, name);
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
  const venv = resolve(pythonEnv);
  const python = join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  if (!existsSync(python)) run(process.env.PYTHON || 'python3', ['-m', 'venv', venv]);
  run(python, [
    '-m',
    'pip',
    'install',
    '--disable-pip-version-check',
    '-q',
    '-r',
    'cities/edinburgh/pipeline/requirements.txt',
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
  return [...Object.keys(files), 'coverage.json', 'sources.json', 'estates.json', manifest];
}

async function download(work: string, host: string | undefined) {
  const files = validate(JSON.parse(readFileSync(join(target, manifest), 'utf8')));
  const remote = host && /^https?:\/\//.test(host);
  // The archive has v1/, views/ and the generated lamp sidecar.
  const plan = (hashes: Manifest, folder: string, relative: string) =>
    missing(hashes, folder).map((name) => ({
      name,
      path: join(folder, name),
      expected: hashes[name],
      source: remote
        ? new URL(
            folder === 'public' ? '/' + name : '/' + folder.slice('public/'.length) + '/' + name,
            host,
          )
        : join(host ?? '', relative, name),
    }));
  const names = [...plan(files, target, '.'), ...plan(previews, 'public/views', '../views')];
  // Release archives carry the original pair beside v1/. The live site
  // serves only the compressed, profile-specific browser payloads.
  if (host && !remote && existsSync(join(host, '../blender'))) {
    names.push(...plan(blender, blenderRoot, '../blender'));
  }
  // Restore the sidecar from matching releases. A local desktop installation
  // can also supply it without downloading any survey inputs.
  if (missing(lamps, 'public').length) {
    const viewer = join('build', 'desktop', 'target', 'release', 'edinmap');
    const pack = join('build', 'desktop', 'edinburgh');
    if (!host && existsSync(viewer) && existsSync(join(pack, 'kit.bin'))) {
      mkdirSync(join(work, 'public'), { recursive: true });
      run(viewer, [pack, '--export-lights', join(work, 'public', 'lamps.bin')]);
      if (missing(lamps, join(work, 'public')).length)
        throw Error(
          'Lamp export differs from the approved city pack. Check the pack and lamps.json.',
        );
      if (!names.length) return ['public/lamps.bin'];
    } else if (host) {
      names.push(...plan(lamps, 'public', '..'));
    }
  }
  if (!names.length) return [];
  if (!host)
    throw Error(
      names.length +
        ' city files or previews missing or stale. Extract web-v1.tar and run npm run city:download -- /path/to/v1 or supply a matching site URL.',
    );
  console.log('Restoring ' + names.length + ' city assets.');
  for (const folder of [target, 'public/views', blenderRoot])
    mkdirSync(join(work, folder), { recursive: true });
  // Trust the hashes in this checkout, not a manifest returned by the host.
  for (let i = 0; i < names.length; i += 6) {
    const results = await Promise.allSettled(
      names.slice(i, i + 6).map(async ({ name, path, source, expected }) => {
        const response =
          source instanceof URL
            ? await fetch(source, { signal: AbortSignal.timeout(30000) })
            : undefined;
        if (response && !response.ok) throw Error(name + ' returned HTTP ' + response.status);
        const bytes = response ? Buffer.from(await response.arrayBuffer()) : readFileSync(source);
        if (digest(bytes) !== expected)
          throw Error('Wrong release or corrupt response for ' + name);
        writeFileSync(join(work, path), bytes);
      }),
    );
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }
  return names.map((item) => item.path);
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
  mkdirSync(webStage, { recursive: true });
  const work = mkdtempSync(resolve(webStage, 'build-'));
  try {
    const ready =
      operation === 'generate'
        ? generate(work, argument === '--fresh', argument === '--pilot').map((name) =>
            join(target, name),
          )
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
        renameSync(join(work, report), join(webStage, report));
    }
    mkdirSync(target, { recursive: true });
    mkdirSync('public/views', { recursive: true });
    if (ready.some((path) => path.startsWith(blenderRoot + '/')))
      mkdirSync(blenderRoot, { recursive: true });
    for (const path of ready) renameSync(join(work, path), path);
    console.log('City assets ready in ' + target);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
