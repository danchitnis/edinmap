// One published snapshot. Keep candidates separate until publication succeeds.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { inspect, releaseTag, type Progress } from './release-plan.ts';

export const latest = join('backups', 'latest-release');
const source = 'source.tar.gz';
const identity = 'release.json';
const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex');

export function backupInfo(folder = latest) {
  const info = stat(folder);
  if (!info) return;
  if (
    !info.isDirectory() ||
    readdirSync(folder)
      .filter((name) => name !== '.DS_Store' || !stat(join(folder, name))?.isFile())
      .sort()
      .join('|') !== ['assets', identity, source].join('|') ||
    !stat(join(folder, identity))?.isFile() ||
    !stat(join(folder, source))?.isFile() ||
    !stat(join(folder, 'assets'))?.isDirectory()
  )
    throw Error('Unrecognized release backup. Inspect ' + folder);
  const raw: unknown = JSON.parse(readFileSync(join(folder, identity), 'utf8'));
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('tag' in raw) ||
    typeof raw.tag !== 'string' ||
    !('commit' in raw) ||
    typeof raw.commit !== 'string' ||
    !/^[a-f0-9]{40}$/.test(raw.commit) ||
    !('sourceSHA256' in raw) ||
    raw.sourceSHA256 !== hash(join(folder, source)) ||
    !('checksumsSHA256' in raw) ||
    !stat(join(folder, 'assets', 'SHA256SUMS'))?.isFile() ||
    raw.checksumsSHA256 !== hash(join(folder, 'assets', 'SHA256SUMS'))
  )
    throw Error('Backup metadata or checksum mismatch in ' + folder);
  return { tag: releaseTag(raw.tag), commit: raw.commit };
}

export async function verifyBackup(folder = latest, progress?: Progress) {
  const info = backupInfo(folder);
  if (!info) throw Error('No published backup in ' + folder);
  await inspect(join(folder, 'assets'), info.commit, info.tag, true, progress);
  return info;
}

function archiveSource(path: string, commit: string, tag: string) {
  execFileSync('git', [
    'archive',
    '--format=tar.gz',
    '--prefix=edinmap-' + tag + '/',
    '--output=' + path,
    commit,
  ]);
}

// Rename on the same filesystem, so the city files never need a second copy.
// A failed upload or publication leaves both the candidate and previous backup intact.
export async function publishWithBackup(
  dir: string,
  commit: string,
  tag: string,
  publish: () => void | Promise<void>,
  folder = latest,
  archive = archiveSource,
  onCheck?: (phase: string) => Progress,
) {
  const next = folder + '.next',
    old = folder + '.previous';
  if (stat(next) || stat(old))
    throw Error('Interrupted release. Inspect ' + next + ' and ' + old + ' before continuing.');
  mkdirSync(dirname(folder), { recursive: true });
  // Reserve the staging directory before any asynchronous checks.
  mkdirSync(next);
  const assets = join(next, 'assets');
  let installed = false;
  try {
    const prior = stat(folder)
      ? await verifyBackup(folder, onCheck?.('Check previous backup'))
      : undefined;
    if (prior) {
      if (prior.tag === tag) {
        if (prior.commit !== commit || dir !== join(folder, 'assets'))
          throw Error('Release tag already backed up: ' + tag);
        await publish();
        return;
      }
      if (tag.localeCompare(prior.tag, 'en', { numeric: true }) <= 0)
        throw Error('Cannot replace the latest release with an older version.');
    }
    await inspect(dir, commit, tag, false, onCheck?.('Recheck candidate before backup'));
    archive(join(next, source), commit, tag);
    writeFileSync(
      join(next, identity),
      JSON.stringify(
        {
          tag,
          commit,
          sourceSHA256: hash(join(next, source)),
          checksumsSHA256: hash(join(dir, 'SHA256SUMS')),
        },
        null,
        2,
      ) + '\n',
    );
    await publish();
    renameSync(dir, assets);
    try {
      await verifyBackup(next, onCheck?.('Verify new backup'));
      if (prior) renameSync(folder, old);
      try {
        renameSync(next, folder);
        installed = true;
      } catch (error) {
        if (prior) renameSync(old, folder);
        throw error;
      }
    } catch (error) {
      renameSync(assets, dir);
      throw error;
    }
    if (prior) rmSync(old, { recursive: true });
  } finally {
    if (!installed && !stat(assets)) {
      for (const name of [identity, source]) rmSync(join(next, name), { force: true });
      rmdirSync(next);
    }
  }
}
