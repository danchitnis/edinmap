// Only the bundle action installs a stage into the local desktop launcher.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cityPython, desktopPack, installedStage, webStage } from './paths.ts';
import { createHash } from 'node:crypto';
import { merchantStreet, streetRoutes, streetSamples } from '#city/streetRoutes.ts';

const [mode, name, archive] = process.argv.slice(2);
if (!mode || !name || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(name))
  throw Error('Supply an action and a local stage name.');
const root = join('build', 'staging'),
  web = join(webStage, name),
  stagedPack = join(root, 'desktop', name),
  work = join(root, 'checks', name),
  exe = join('build', 'desktop', 'target', 'release', 'edinmap');
// Once installed, the staged desktop copy can be retired. Only read-only
// actions may reuse the launcher's pack, and only after checking the stage.
const pack =
  ['check', 'walk', 'mac'].includes(mode) && !existsSync(stagedPack) && installedStage() === web
    ? desktopPack
    : stagedPack;
const env = { ...process.env, CITY_STREET_STAGE: web };
function run(command: string, ...args: string[]) {
  const r = spawnSync(command, args, { stdio: 'inherit', env });
  if (r.error) throw r.error;
  if (r.status !== 0) throw Error('Failed ' + command + ' ' + args.join(' '));
}
const pipeline = (script: string, ...args: string[]) =>
  run(cityPython, 'cities/edinburgh/pipeline/' + script + '.py', ...args);
const viewer = (...args: string[]) => run(exe, pack, ...args);
function matching() {
  const webRevision = createHash('sha256')
    .update(readFileSync(join(web, 'public', 'city', 'v1', 'manifest.json')))
    .digest('hex');
  const city = JSON.parse(readFileSync(join(pack, 'city.json'), 'utf8')) as { revision: string };
  if (city.revision !== webRevision)
    throw Error('Web and desktop packs must be from the same map release.');
}
function routes() {
  mkdirSync(work, { recursive: true });
  const file = join(work, 'replay.json');
  run(process.execPath, 'tools/routes.ts', file);
  viewer('--replay', file);
  for (const [i, route] of streetRoutes.entries()) {
    const samples = streetSamples(route);
    const path = join(work, 'route-' + i + '.json');
    // A continuous round trip tests the actual controller and both directions.
    writeFileSync(path, JSON.stringify([samples[0], samples.at(-1), samples[0]]));
    viewer('--walk-route', path);
  }
  const merchant = join(work, 'merchant.json');
  writeFileSync(
    merchant,
    JSON.stringify([merchantStreet(0), merchantStreet(50), merchantStreet(0)]),
  );
  viewer('--walk-route', merchant);
}
switch (mode) {
  case 'fetch':
    process.env.CITY_PUBLIC_INPUTS = join(root, 'inputs', name);
    Object.assign(env, { CITY_PUBLIC_INPUTS: process.env.CITY_PUBLIC_INPUTS });
    if (existsSync(join(process.env.CITY_PUBLIC_INPUTS, 'inventory.json')))
      throw Error('Use a fresh snapshot name.');
    pipeline('public_fetch');
    break;
  case 'stage': {
    if (existsSync(web) || existsSync(pack) || existsSync(work))
      throw Error('Use a fresh stage name.');
    const raw = join(work, 'whole'),
      layers = join(work, 'layers'),
      schedule = join(work, 'timetable');
    mkdirSync(work, { recursive: true });
    pipeline('street_observations');
    if (archive) pipeline('timetable', archive, schedule);
    pipeline('public_model', layers, ...(archive ? ['--local-schedule', schedule] : []));
    pipeline('street_city', raw);
    pipeline('public_model', layers, '--attach', raw);
    pipeline('street_stream', raw, web);
    pipeline('street_detail', web);
    pipeline('align_stops', web);
    break;
  }
  case 'pack':
    if (existsSync(pack)) throw Error('Use a fresh desktop destination.');
    run(process.execPath, 'tools/pack.ts', pack, '--relief=data/edinburgh/prepared/relief');
    break;
  case 'check':
    matching();
    run('tools/cargo.sh', 'build', '--release', '--offline', '--locked');
    run(process.execPath, 'tools/verify.ts', pack);
    viewer('--verify');
    run(process.execPath, 'tools/street-audit.ts');
    routes();
    run(process.execPath, 'tools/check-heights.ts', pack);
    viewer('--walk-route', 'cities/edinburgh/mile/route.json');
    run(process.execPath, 'tools/check-districts.ts', pack);
    break;
  case 'walk':
    matching();
    routes();
    break;
  case 'web':
    if (!existsSync(join(web, 'street-report.json'))) throw Error('Missing street preview');
    run('npm', 'run', 'dev', '--', '--host', '127.0.0.1');
    break;
  case 'mac':
    matching();
    viewer();
    break;
  case 'bundle':
    matching();
    run('sh', 'tools/local-app.sh', name);
    break;
  default:
    throw Error('Expected fetch, stage, pack, check, walk, web, mac or bundle.');
}
