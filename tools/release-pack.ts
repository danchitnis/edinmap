import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { packCity } from './release-archives.ts';
import { hashFiles } from './release-plan.ts';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, dirname, join, resolve } from 'node:path';
import { desktopPack } from './paths.ts';
import { bar, ReleaseUI } from './release-ui.ts';

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
const windows = process.platform === 'win32';

// The size inventory is created last. Hash by name on both passes, regardless
// of the order in which the filesystem returns the finished assets.
export async function checksumList(out: string, names: string[], progress?: ReleaseUI['progress']) {
  const files = await hashFiles(out, [...names].sort(), progress);
  return files.map(({ name, digest }) => digest.slice(7) + '  ' + name + '\n').join('');
}

async function checksums(out: string, ui: ReleaseUI) {
  const names = readdirSync(out).sort();
  if (names.length + 2 > 1000) throw Error('Too many release assets');
  const sizes = names.map((name) => name + ' ' + lstatSync(join(out, name)).size + '\n').join('');
  writeFileSync(join(out, 'sizes.txt'), sizes);
  const sums = await checksumList(out, [...names, 'sizes.txt'], ui.progress);
  writeFileSync(join(out, 'SHA256SUMS'), sums);
  ui.success('Checksums written');
}

export async function prepare(out: string, source: string, tag: string, ui: ReleaseUI) {
  const pack = stat(desktopPack)?.isSymbolicLink()
    ? join(dirname(desktopPack), 'release', 'edinburgh')
    : desktopPack;
  if (
    !stat(pack)?.isDirectory() ||
    !stat(dirname(pack))?.isDirectory() ||
    !stat(join(pack, 'city.json'))?.isFile()
  )
    throw Error('Missing full release pack at ' + pack + '. See docs/releases.md.');
  if (
    process.env.CITY_STREET_STAGE ||
    existsSync('public/city/v1/calendar.dat') ||
    existsSync(join(pack, 'calendar.dat'))
  )
    throw Error('Exclude the provisional timetable and unset CITY_STREET_STAGE before packaging.');
  for (const layer of ['horizon.bin', 'streets.bin', 'map.bin', 'rails.bin', 'kit.bin'])
    if (!stat(join(pack, layer))?.size) throw Error('Rebuild the full city pack with ' + layer);
  mkdirSync(out);
  writeFileSync(join(out, 'source.txt'), source + '\n' + (tag ? 'release ' + tag + '\n' : ''));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CARGO_NET_OFFLINE: 'true',
    npm_config_offline: 'true',
  };
  delete env.CITY_ASSET_HOST;
  const target = resolve('build/desktop/target');
  const home = resolve('.city-cache/cargo');
  const cargo = join(home, 'bin', windows ? 'cargo.exe' : 'cargo');
  const rust = {
    ...env,
    CARGO_TARGET_DIR: target,
    CARGO_BUILD_TARGET_DIR: target,
    CARGO_BUILD_BUILD_DIR: target,
    ...(existsSync(home) && { CARGO_HOME: home }),
    ...(existsSync(cargo) && {
      RUSTUP_HOME: resolve('.city-cache/rustup'),
      PATH: dirname(cargo) + delimiter + process.env.PATH,
    }),
  };
  const viewer = join(target, 'release', windows ? 'edinmap.exe' : 'edinmap');
  const tasks = [
    {
      label: 'Build offline verifier',
      command: 'cargo',
      args: ['build', '--release', '--locked', '--offline'],
      cwd: 'apps/desktop',
      env: rust,
    },
    {
      label: 'Check city inputs',
      command: process.execPath,
      args: ['cities/edinburgh/pipeline/assets.ts', 'ensure'],
    },
    {
      label: 'Validate public files',
      command: process.execPath,
      args: [
        '--input-type=module',
        '-e',
        'import {checkPublic} from "./tools/web-deploy.ts"; checkPublic()',
      ],
    },
    {
      label: 'Compare native and web data',
      command: process.execPath,
      args: ['tools/verify.ts', pack],
    },
    {
      label: 'Check terrain and walkway elevations',
      command: process.execPath,
      args: ['tools/check-grounding.ts', pack],
    },
    {
      label: 'Decode native geometry',
      command: viewer,
      args: [pack, '--verify'],
    },
    {
      label: 'Verify and pack Blender sources',
      command: process.execPath,
      args: ['tools/blender-sources.ts', join(out, 'blender-sources.zip')],
    },
  ];
  for (const [index, task] of tasks.entries()) {
    ui.step(task.label);
    await ui.run(task.command, task.args, {
      env: task.env ?? env,
      ...(task.cwd && { cwd: task.cwd }),
      status: (seconds) => bar(index, tasks.length, 18) + '  ' + seconds + 's',
    });
    ui.completed(index + 1, tasks.length, 'steps');
  }
  ui.step('Compare web lamp positions and masks with the native pack');
  const heads = join(out, 'heads.gz');
  try {
    await ui.run(viewer, [pack, '--export-lights', heads], { env });
    if (!gunzipSync(readFileSync(heads)).equals(gunzipSync(readFileSync('public/lamps.bin'))))
      throw Error('Stale public/lamps.bin. Export the release pack lights and review lamps.json.');
  } finally {
    if (existsSync(heads)) unlinkSync(heads);
  }
  ui.step('Pack native and web archives');
  packCity(out, pack, ui.progress);
  ui.success('City archives written');
  ui.step('Write SHA-256 checksums');
  await checksums(out, ui);
}

// Support existing local snapshot builds through tools/release.sh.
if (import.meta.main) {
  const [, , out, tag] = process.argv;
  if (!out) throw Error('Pass a new package directory.');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  const sha = process.env.SOURCE_SHA256;
  const source = sha && /^[a-f0-9]{64}$/.test(sha) ? 'source archive sha256 ' + sha : undefined;
  if (!source && git('status', '--porcelain'))
    throw Error('Use clean source or supply SOURCE_SHA256.');
  const ui = new ReleaseUI([]);
  await prepare(out, source ?? 'git ' + git('rev-parse', '--verify', 'HEAD'), tag ?? '', ui);
  const checks = await checksumList(
    out,
    readdirSync(out).filter((f) => f !== 'SHA256SUMS'),
    ui.progress,
  );
  if (checks !== readFileSync(join(out, 'SHA256SUMS'), 'utf8')) throw Error('Checksum mismatch');
  ui.finish('Verified ' + out);
}
