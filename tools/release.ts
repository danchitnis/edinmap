import { backupInfo, latest, publishWithBackup, verifyBackup } from './release-backup.ts';
import { releaseDir } from './paths.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import pkg from '../package.json' with { type: 'json' };
import {
  checkRemoteTag,
  ensureReleaseTag,
  inspect,
  selectRelease,
  syncDraft,
  preparationTag,
  project,
  releaseTag,
} from './release-plan.ts';

function read(command: string, ...args: string[]) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
}
const git = (...args: string[]) => read('git', ...args);
function run(command: string, ...args: string[]) {
  execFileSync(command, args, { stdio: 'inherit' });
}
function checkout() {
  if (git('status', '--porcelain'))
    throw Error(
      'Commit or set aside local changes first. Release files must match a clean commit.',
    );
  return git('rev-parse', '--verify', 'HEAD');
}

async function main() {
  const [action, input, ...extra] = process.argv.slice(2);
  if (
    !action ||
    !['prepare', 'verify', 'local', 'tag', 'draft', 'publish'].includes(action) ||
    extra.length
  )
    throw Error(
      'Expected prepare [major|minor|patch|vX.Y.Z] or verify|local|tag|draft|publish vX.Y.Z.',
    );
  if (action === 'verify' && input === 'latest') {
    const info = await verifyBackup();
    console.log('Verified ' + info.tag + ' at ' + info.commit + ' in ' + latest);
    return;
  }
  const backup = backupInfo();
  const automatic = !input && (action === 'draft' || action === 'publish');
  const entries = existsSync(releaseDir) ? readdirSync(releaseDir) : [];
  const tag =
    action === 'prepare'
      ? preparationTag(
          [...git('tag', '--list', 'v*').split('\n'), backup?.tag ?? ''],
          pkg.version,
          entries,
          input,
        )
      : automatic
        ? selectRelease([...entries, backup?.tag ?? ''])
        : releaseTag(input ?? '');
  const root = releaseDir;
  // A published backup pins its own source even after development moves on.
  const saved = backup?.tag === tag ? backup : undefined;
  const dir = saved ? join(latest, 'assets') : join(root, tag);
  const commit = saved?.commit ?? checkout();
  run(process.execPath, 'tools/check-text.ts');
  if (action === 'prepare') {
    const work = dir + '.partial';
    if (existsSync(dir) || existsSync(work))
      throw Error(
        'Release or partial package already exists for ' +
          tag +
          '. Choose an unused version or run npm run release:prepare without a version.',
      );
    mkdirSync(root, { recursive: true });
    console.log('Preparing ' + tag + ' from ' + commit + ' locally.');
    delete process.env.SOURCE_SHA256;
    run('bash', 'tools/release.sh', work, tag);
    await inspect(work, commit, tag);
    if (checkout() !== commit) throw Error('Checkout changed while packaging.');
    renameSync(work, dir);
    console.log(
      'Prepared ' +
        dir +
        '\nVerify the package, then choose local publication or the manual GitHub steps:\n' +
        [
          'npm run release:verify -- ' + tag,
          '# Local only: npm run release:local -- ' + tag,
          '# GitHub (manual):',
          'npm run release:tag -- ' + tag,
          'git push origin refs/tags/' + tag,
          '# Optional draft only: npm run release:draft -- ' + tag,
          'npm run release:publish -- ' + tag,
        ].join('\n'),
    );
    return;
  }
  const assets = await inspect(dir, commit, tag, !!saved);
  console.log('Verified ' + assets.length + ' local files for ' + tag + ' at ' + commit);
  if (action === 'verify') return;
  if (action === 'local') {
    await publishWithBackup(dir, commit, tag, () => {});
    console.log('Published ' + tag + ' locally in ' + latest + '. No remote changes.');
    return;
  }
  function tagPackage() {
    const result = ensureReleaseTag(tag, commit, git);
    console.log(result + ' local tag ' + tag + ' at ' + commit);
  }
  if (action === 'tag') {
    tagPackage();
    console.log('To push the tag manually: git push origin refs/tags/' + tag);
    return;
  }
  if (process.env.EDINMAP_OFFLINE === '1')
    throw Error('GitHub release commands disabled in offline mode.');
  const repo = project(git('remote', 'get-url', '--push', 'origin'));
  if (project(git('remote', 'get-url', 'origin')) !== repo)
    throw Error('Origin fetch and push destinations differ.');
  tagPackage();
  const ref = 'refs/tags/' + tag;
  const verifyRemote = () =>
    checkRemoteTag(tag, commit, git('ls-remote', '--tags', 'origin', ref, ref + '^{}'));
  verifyRemote();
  if (action !== 'draft' && action !== 'publish') throw Error('Invalid release operation.');
  const api = (path: string, ...args: string[]) =>
    read('gh', 'api', '--hostname', 'github.com', 'repos/' + repo + '/releases' + path, ...args);
  const draft = await syncDraft(tag, assets, api, (id, name) => {
    console.log('Uploading ' + name + ' to draft ' + id);
    run(
      'gh',
      'api',
      '--hostname',
      'github.com',
      'https://uploads.github.com/repos/' +
        repo +
        '/releases/' +
        id +
        '/assets?name=' +
        encodeURIComponent(name),
      '--method',
      'POST',
      '--header',
      'Content-Type: application/octet-stream',
      '--input',
      join(dir, name),
      '--silent',
    );
  });
  const url = 'https://github.com/' + repo + '/releases';
  console.log(
    'Verified all ' +
      assets.length +
      ' assets for ' +
      tag +
      ' at ' +
      url +
      ' (draft ' +
      draft.id +
      ')',
  );
  if (action === 'draft') return;
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error(
      'Draft saved. Run npm run release:publish -- ' + tag + ' in a terminal to confirm.',
    );
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question('Publish ' + tag + ' on ' + repo + ' now? [y/N] ');
    if (!/^y(es)?$/i.test(answer.trim())) {
      console.log('Kept as a draft.');
      return;
    }
  } finally {
    prompt.close();
  }
  await publishWithBackup(dir, commit, tag, () => {
    verifyRemote();
    draft.publish();
  });
  console.log('Published at ' + url + '/tag/' + tag + '\nLocal backup: ' + latest);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
