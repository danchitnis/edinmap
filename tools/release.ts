import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import pkg from '../package.json' with { type: 'json' };
import { releaseDir } from './paths.ts';
import { backupInfo, latest, publishWithBackup } from './release-backup.ts';
import { prepare } from './release-pack.ts';
import {
  checkRemoteTag,
  ensureReleaseTag,
  inspect,
  selectRelease,
  syncDraft,
  preparationTag,
  project,
  releaseTag,
  type Asset,
} from './release-plan.ts';
import { bar, ReleaseUI, size } from './release-ui.ts';

const args = process.argv.slice(2);
const ui = new ReleaseUI(args);
const commands = {
  prepare: 'Prepare a release',
  verify: 'Verify a package',
  local: 'Save a local backup',
  tag: 'Create a local tag',
  draft: 'Upload a GitHub draft',
  publish: 'Publish on GitHub',
};

function read(command: string, ...args: string[]) {
  return execFileSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }).trim();
}
const git = (...args: string[]) => read('git', ...args);
function checkout() {
  if (git('status', '--porcelain'))
    throw Error(
      'Commit or set aside local changes first. Release files must match a clean commit.',
    );
  return git('rev-parse', '--verify', 'HEAD');
}

function guide() {
  ui.title('Release guide');
  ui.line('  npm run release -- <command> [version] [options]');
  ui.line('  npm run release:<command> -- [version] [options]');
  ui.step('Local commands');
  ui.field('prepare', 'Build the next patch, or specify major, minor, patch or vX.Y.Z');
  ui.field('verify', 'Check a version or the latest backup');
  ui.field('local', 'Replace the local backup with a verified version');
  ui.field('tag', 'Create a local tag and print the manual push command');
  ui.step('GitHub commands');
  ui.field('draft', 'Upload missing files to an unpublished draft');
  ui.field('publish', 'Verify the draft and ask before publishing');
  ui.step('Display');
  ui.field('--no-color', 'Keep progress bars without colour');
  ui.field('--plain', 'Use static text for logs and screen readers');
  ui.line('  Example  npm run release:verify -- latest');
}

function summary(assets: Asset[]) {
  ui.clear();
  for (const file of assets)
    ui.line('  ' + ui.paint(size(file.size).padStart(10)) + '  ' + file.name);
  const total = assets.reduce((sum, file) => sum + file.size, 0);
  ui.success(assets.length + ' files verified  /  ' + size(total));
}

async function main() {
  const [action, input, ...extra] = args.filter((arg) => arg !== '--plain' && arg !== '--no-color');
  if (args.includes('--help') || args.includes('-h')) return guide();
  if (extra.length || (action && !Object.hasOwn(commands, action)))
    throw Error('Unknown command or extra arguments. Run npm run release -- --help for usage.');

  const backup = backupInfo();
  const entries = existsSync(releaseDir) ? readdirSync(releaseDir) : [];
  const next = (choice?: string) =>
    preparationTag(
      [...git('tag', '--list', 'v*').split('\n'), backup?.tag ?? ''],
      pkg.version,
      entries,
      choice,
    );
  if (!action) {
    ui.title('Local releases');
    ui.field('Backup', backup ? backup.tag + '  /  ' + backup.commit.slice(0, 10) : 'None');
    ui.field(
      'Candidates',
      entries.filter((name) => /^v\d+\.\d+\.\d+$/.test(name)).join(', ') || 'None',
    );
    for (const name of entries.filter((name) => name.endsWith('.partial')))
      ui.field('Incomplete', join(releaseDir, name));
    ui.field('Next patch', next());
    guide();
    return;
  }

  ui.title(commands[action as keyof typeof commands]);
  const verifyingBackup = action === 'verify' && input === 'latest';
  if (verifyingBackup && !backup) throw Error('No published backup in ' + latest);
  const automatic = !input && (action === 'draft' || action === 'publish');
  const tag =
    action === 'prepare'
      ? next(input)
      : verifyingBackup
        ? backup!.tag
        : automatic
          ? selectRelease([...entries, backup?.tag ?? ''])
          : releaseTag(input ?? '');
  const saved = backup?.tag === tag ? backup : undefined;
  const dir = saved ? join(latest, 'assets') : join(releaseDir, tag);
  ui.field('Version', tag);
  ui.field('Folder', dir);
  if (action !== 'prepare' && !existsSync(dir))
    throw Error(
      'No local package for ' + tag + '. Run npm run release to list available versions.',
    );
  const commit = saved?.commit ?? checkout();
  ui.field('Commit', commit);
  if (!verifyingBackup) {
    ui.step('Check Git index and history');
    await ui.run(process.execPath, ['tools/check-text.ts']);
    ui.success('Git checks passed');
  }
  if (action === 'prepare') {
    const work = dir + '.partial';
    if (existsSync(dir) || existsSync(work))
      throw Error(
        'Release or partial package already exists for ' + tag + '. Choose an unused version.',
      );
    mkdirSync(releaseDir, { recursive: true });
    await prepare(work, 'git ' + commit, tag, ui);
    ui.step('Verify release files');
    summary(await inspect(work, commit, tag, false, ui.progress));
    if (checkout() !== commit) throw Error('Checkout changed while packaging.');
    renameSync(work, dir);
    ui.finish('Prepared ' + tag + ' in ' + dir);
    ui.field('Verify', 'npm run release:verify -- ' + tag);
    ui.field('Local only', 'npm run release:local -- ' + tag);
    ui.field('GitHub', 'npm run release:tag -- ' + tag);
    return;
  }
  ui.step('Check files and SHA-256 digests');
  const assets = await inspect(dir, commit, tag, !!saved, ui.progress);
  summary(assets);
  if (action === 'verify') return ui.finish('Verified ' + tag);
  const backupRelease = (publish: () => void) =>
    publishWithBackup(dir, commit, tag, publish, latest, undefined, (phase) => {
      ui.step(phase);
      return ui.progress;
    });
  if (action === 'local') {
    await backupRelease(() => {});
    ui.finish('Saved ' + tag + ' in ' + latest + '. No remote changes.');
    return;
  }
  function tagPackage() {
    const result = ensureReleaseTag(tag, commit, git);
    ui.success(result + ' local tag ' + tag + ' at ' + commit.slice(0, 10));
  }
  const ref = 'refs/tags/' + tag;
  if (action === 'tag') {
    tagPackage();
    ui.field('Manual push', 'git push origin ' + ref);
    ui.field('Then draft', 'npm run release:draft -- ' + tag);
    return;
  }
  if (process.env.EDINMAP_OFFLINE === '1')
    throw Error('GitHub release commands disabled in offline mode.');
  const repo = project(git('remote', 'get-url', '--push', 'origin'));
  if (project(git('remote', 'get-url', 'origin')) !== repo)
    throw Error('Origin fetch and push destinations differ.');
  ui.step('Check GitHub tag on ' + repo);
  tagPackage();
  const verifyRemote = () =>
    checkRemoteTag(tag, commit, git('ls-remote', '--tags', 'origin', ref, ref + '^{}'));
  verifyRemote();
  const api = (path: string, ...args: string[]) =>
    read('gh', 'api', '--hostname', 'github.com', 'repos/' + repo + '/releases' + path, ...args);
  ui.step('Find or create a draft and compare remote files');
  const draft = await syncDraft(tag, assets, api, async (id, name, index, count) => {
    const asset = assets.find((a) => a.name === name)!;
    if (index === 0) ui.step('Upload missing files');
    ui.line('  ' + (index + 1) + '/' + count + '  ' + name + '  ' + size(asset.size));
    await ui.run(
      'gh',
      [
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
      ],
      { status: (seconds) => bar(index, count, 18) + '  files uploaded  /  ' + seconds + 's' },
    );
    ui.completed(index + 1, count, 'uploads');
    if (index + 1 === count) ui.step('Verify GitHub asset digests');
  });
  const url = 'https://github.com/' + repo + '/releases';
  ui.success('Verified ' + assets.length + ' assets in draft ' + draft.id);
  ui.field('Review', url);
  if (action === 'draft') {
    ui.finish('Draft saved. The release remains unpublished.');
    ui.field('Publish', 'npm run release:publish -- ' + tag);
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error(
      'Draft saved. Run npm run release:publish -- ' + tag + ' in a terminal to confirm.',
    );
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await prompt.question(
      ui.paint('\nPublish ' + tag + ' on ' + repo + ' now? [y/N] ', '1;33'),
    );
    if (!/^y(es)?$/i.test(answer.trim())) return ui.finish('Kept as a draft.');
  } finally {
    prompt.close();
  }
  await backupRelease(() => {
    ui.step('Recheck the tag and publish the verified draft');
    verifyRemote();
    draft.publish();
  });
  ui.finish('Published ' + tag);
  ui.field('Release', url + '/tag/' + tag);
  ui.field('Backup', latest);
}

main().catch((e: unknown) => {
  ui.fail(e);
  process.exitCode = 1;
});
