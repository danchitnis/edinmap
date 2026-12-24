import { backupInfo, latest, publishWithBackup, verifyBackup } from './release-backup.ts';
import { releaseDir } from './paths.ts';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { inspect, githubRelease, nextTag, project, releaseTag } from './release-plan.ts';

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
    !['prepare', 'verify', 'local', 'draft', 'publish'].includes(action) ||
    extra.length
  )
    throw Error(
      'Expected prepare [major|minor|patch|vX.Y.Z] or verify|local|draft|publish vX.Y.Z.',
    );
  if (action === 'verify' && input === 'latest') {
    const info = await verifyBackup();
    console.log('Verified ' + info.tag + ' at ' + info.commit + ' in ' + latest);
    return;
  }
  const backup = backupInfo();
  const tag =
    action === 'prepare'
      ? nextTag([...git('tag', '--list', 'v*').split('\n'), backup?.tag ?? ''], pkg.version, input)
      : releaseTag(input ?? '');
  const root = releaseDir;
  const dir = backup?.tag === tag ? join(latest, 'assets') : join(root, tag);
  const commit = checkout();
  run(process.execPath, 'tools/check-text.ts');
  if (action === 'prepare') {
    const work = dir + '.partial';
    if (existsSync(dir) || existsSync(work))
      throw Error(
        'Release or partial package already exists for ' + tag + '. Move it aside before retrying.',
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
          'git tag ' + tag + ' ' + commit,
          'git push origin main refs/tags/' + tag,
          'npm run release:draft -- ' + tag,
          'npm run release:publish -- ' + tag,
        ].join('\n'),
    );
    return;
  }
  const assets = await inspect(dir, commit, tag);
  console.log('Verified ' + assets.length + ' local files for ' + tag + ' at ' + commit);
  if (action === 'verify') return;
  if (action === 'local') {
    await publishWithBackup(dir, commit, tag, () => {});
    console.log('Published ' + tag + ' locally in ' + latest + '. No remote changes.');
    return;
  }
  if (process.env.EDINMAP_OFFLINE === '1')
    throw Error('GitHub release commands disabled in offline mode.');
  const repo = project(git('remote', 'get-url', '--push', 'origin'));
  if (project(git('remote', 'get-url', 'origin')) !== repo)
    throw Error('Origin fetch and push destinations differ.');
  if (git('rev-parse', '--verify', 'refs/tags/' + tag + '^{commit}') !== commit)
    throw Error('Local tag does not match the package.');
  const ref = 'refs/tags/' + tag;
  const refs = new Map(
    git('ls-remote', '--tags', 'origin', ref, ref + '^{}')
      .split('\n')
      .map((row) => {
        const [sha, name] = row.split('\t');
        return [name, sha];
      }),
  );
  if ((refs.get(ref + '^{}') ?? refs.get(ref)) !== commit)
    throw Error('Push the matching tag yourself before uploading.');
  if (action !== 'draft' && action !== 'publish') throw Error('Invalid release operation.');
  const api = (path: string, ...args: string[]) =>
    read('gh', 'api', '--hostname', 'github.com', 'repos/' + repo + '/releases' + path, ...args);
  const gh = (...args: string[]) => run('gh', 'release', ...args, '--repo', 'github.com/' + repo);
  const remote = () => githubRelease(action, tag, dir, assets, api, gh);
  if (action === 'publish') {
    await publishWithBackup(dir, commit, tag, remote);
    console.log('Local backup: ' + latest);
  } else remote();
  console.log(
    (action === 'draft' ? 'Draft verified' : 'Published') +
      ' at https://github.com/' +
      repo +
      '/releases',
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
});
