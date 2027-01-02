import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { checksumList } from '../tools/release-pack.ts';
import { writeTar } from '../tools/release-archives.ts';
import { ReleaseUI, bar, size } from '../tools/release-ui.ts';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { publishWithBackup, verifyBackup } from '../tools/release-backup.ts';
import {
  checkRemoteTag,
  ensureReleaseTag,
  syncDraft,
  selectRelease,
  inspect,
  nextTag,
  preparationTag,
  project,
  releaseTag,
} from '../tools/release-plan.ts';

import scenes from '../cities/edinburgh/pipeline/blender-sources.json' with { type: 'json' };

await test('the separate Blender archive includes all reviewed city and travel scenes', () => {
  assert.deepEqual(Object.keys(scenes).sort(), [
    'Cyclist.blend',
    'Forth.blend',
    'Motorbike.blend',
    'Nucleus.blend',
    'cityLandmarks.blend',
    'facades.blend',
    'foliage.blend',
    'joinery.blend',
    'landmarks.blend',
    'mineral.blend',
    'sections.blend',
  ]);
  for (const digest of Object.values(scenes)) assert.match(digest, /^[a-f0-9]{64}$/);
});

await test('stable releases start with the package version and increment numerically', () => {
  const tags = ['v1.9.9', 'v1.10.1', 'v2.0.0-beta', 'data-v5'];
  assert.equal(nextTag([], '0.1.0'), 'v0.1.0');
  assert.equal(nextTag(tags, '0.1.0'), 'v1.10.2');
  assert.equal(nextTag(tags, '0.1.0', 'minor'), 'v1.11.0');
  assert.equal(nextTag(tags, '0.1.0', 'major'), 'v2.0.0');
  assert.equal(nextTag(tags, '0.1.0', 'v2.4.1'), 'v2.4.1');
  assert.throws(() => nextTag(tags, '0.1.0', 'v1.9.9'));
  for (const v of ['v01.0.0', 'v2.3', '../v0.0.1', 'v0.1.0/deploy', '--help'])
    assert.throws(() => releaseTag(v));
});
await test('preparation skips local candidates and partial packages without changing explicit requests', () => {
  const tags = ['v0.1.0'];
  const entries = ['v0.1.1', 'v0.1.2.partial', 'v8.0.0.tmp', '.DS_Store'];
  assert.equal(preparationTag(tags, '0.1.0', entries.slice(0, 1)), 'v0.1.2');
  assert.equal(preparationTag(tags, '0.1.0', entries), 'v0.1.3');
  assert.equal(preparationTag(tags, '0.1.0', entries, 'minor'), 'v0.2.0');
  assert.equal(preparationTag(tags, '0.1.0', entries, 'v0.1.1'), 'v0.1.1');
  assert.throws(() => preparationTag(tags, '0.1.0', entries, 'v0.1.0'));
});
await test('release destination follows the GitHub origin', () => {
  for (const url of [
    'https://github.com/example/map.git',
    'git@github.com:example/map',
    'ssh://git@github.com/example/map.git',
  ])
    assert.equal(project(url), 'example/map');
  for (const bad of [
    'https://example.org/example/map',
    'https://name@github.com/example/map',
    '../map',
  ])
    assert.throws(() => project(bad));
});

await test('local tags pin the package commit, are reusable and never move', () => {
  const tag = 'v0.1.0',
    ref = 'refs/tags/' + tag,
    commit = 'a'.repeat(40);
  let target = '',
    writes = 0;
  function git(...args: string[]) {
    if (args[0] === 'rev-parse') {
      assert.deepEqual(args, ['rev-parse', '--verify', ref + '^{commit}']);
      return target;
    }
    if (args[1] === '--list') {
      assert.deepEqual(args, ['tag', '--list', '--format=%(refname)', tag]);
      return target ? ref : '';
    }
    assert.deepEqual(args, ['tag', tag, commit]);
    writes++;
    target = commit;
    return '';
  }
  assert.throws(() => ensureReleaseTag('--force', commit, git));
  assert.throws(() => ensureReleaseTag(tag, 'HEAD', git));
  assert.equal(ensureReleaseTag(tag, commit, git), 'Created');
  assert.equal(ensureReleaseTag(tag, commit, git), 'Verified');
  target = 'b'.repeat(40);
  assert.throws(() => ensureReleaseTag(tag, commit, git), /left unchanged/);
  assert.equal(writes, 1);
});

await test('remote tag checks explain manual pushes and handle annotated tags', () => {
  const tag = 'v0.1.0',
    ref = 'refs/tags/' + tag,
    commit = 'a'.repeat(40);
  const other = 'b'.repeat(40) + '\t' + ref;
  assert.throws(() => checkRemoteTag(tag, commit, ''), /git push origin refs\/tags\/v0\.1\.0/);
  assert.throws(() => checkRemoteTag(tag, commit, other), /another commit/);
  checkRemoteTag(tag, commit, commit + '\t' + ref);
  checkRemoteTag(tag, commit, other + '\n' + commit + '\t' + ref + '^{}');
});

function packageFixture(dir: string, commit: string, tag: string) {
  const files = [
    'edinburgh-v1.tar.aaa',
    'edinburgh-v1.tar.aab',
    'web-v1.tar',
    'blender-sources.zip',
    'credits.txt',
    'database-files.txt',
    'sizes.txt',
    'city.json',
    'source.txt',
  ];
  const checks = files.map((name) => {
    const value = name === 'source.txt' ? 'git ' + commit + '\nrelease ' + tag + '\n' : name;
    writeFileSync(join(dir, name), value);
    return createHash('sha256').update(value).digest('hex') + '  ' + name;
  });
  writeFileSync(join(dir, 'SHA256SUMS'), checks.join('\n') + '\n');
}

await test('snapshot checksums match when the size inventory is written last', async (t) => {
  const dir = mkdtempSync('.release-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const names = ['source.txt', 'web-v1.tar', 'sizes.txt'];
  for (const name of names) writeFileSync(join(dir, name), name);
  const sums = await checksumList(dir, names);
  assert.equal(sums, await checksumList(dir, [...names].sort()));
  writeFileSync(join(dir, 'sizes.txt'), 'changed');
  assert.notEqual(sums, await checksumList(dir, names));
});

await test('preflight checks the exact files, source, tag, checksums and part sequence', async (t) => {
  const dir = mkdtempSync('.release-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  packageFixture(dir, 'revision', 'v0.1.0');
  const progress: [number, number, string][] = [];
  const check = () => inspect(dir, 'revision', 'v0.1.0', false, (...row) => progress.push(row));
  const assets = await check();
  assert.equal(assets.length, 10);
  const bytes = assets.reduce((sum, file) => sum + file.size, 0);
  assert.ok(
    progress.every(([done, total], i) => total === bytes && done > (progress[i - 1]?.[0] ?? 0)),
  );
  assert.deepEqual(progress.at(-1), [bytes, bytes, 'web-v1.tar']);
  await assert.rejects(inspect(dir, 'other', 'v0.1.0'), /checkout/);
  await assert.rejects(inspect(dir, 'revision', 'v0.2.0'), /checkout/);
  const b = join(dir, 'edinburgh-v1.tar.aab'),
    c = join(dir, 'edinburgh-v1.tar.aac');
  renameSync(b, c);
  await assert.rejects(check(), /missing/);
  renameSync(c, b);
  writeFileSync(b, 'corrupt');
  await assert.rejects(check(), /Checksum/);
  rmSync(b);
  symlinkSync('credits.txt', b);
  await assert.rejects(check(), /Invalid asset/);
  writeFileSync(join(dir, 'private.txt'), 'extra');
  await assert.rejects(check(), /Unexpected/);
});

await test('automatic selection requires one identifiable package', () => {
  assert.equal(selectRelease(['v0.1.0.partial', 'v1.0.0']), 'v1.0.0');
  assert.throws(() => selectRelease([]), /prepare/);
  assert.throws(() => selectRelease(['v1.0.0', 'v1.0.1']), /Multiple/);
});

function mockRelease() {
  const assets = ['web-v1.tar', 'edinburgh-v1.tar.aaa'].map((name, i) => ({
    name,
    size: i + 1,
    digest: 'sha256:' + i,
    state: 'uploaded',
  }));
  const state = {
    listing: '',
    creates: 0,
    draft: true,
    remote: assets.slice(0, 0),
    uploads: [] as string[],
    delayed: false,
  };
  function api(path: string, ...args: string[]) {
    if (path.startsWith('?')) return state.listing;
    if (path === '') {
      assert.ok(
        args.includes('POST') && args.includes('draft=true') && args.includes('tag_name=v1.0.0'),
      );
      state.creates++;
      return '27';
    }
    if (path === '/27') {
      if (args.includes('PATCH')) {
        assert.ok(args.includes('draft=false'));
        state.draft = false;
        return 'true';
      }
      return String(state.draft);
    }
    assert.equal(path, '/27/assets?per_page=100');
    if (state.delayed && state.uploads.length) {
      state.delayed = false;
      return '[[]]';
    }
    return JSON.stringify([state.remote]);
  }
  function upload(id: string, name: string) {
    assert.equal(id, '27');
    state.uploads.push(name);
    state.remote.push(assets.find((asset) => asset.name === name)!);
  }
  const run = () => syncDraft('v1.0.0', assets, api, upload, async () => {});
  return { assets, state, run, api, upload };
}

await test('use the POST response ID even when the release list stays empty', async () => {
  const { state, run } = mockRelease();
  state.delayed = true;
  const draft = await run();
  assert.equal(draft.id, '27');
  assert.equal(state.creates, 1);
  assert.deepEqual(state.uploads, ['web-v1.tar', 'edinburgh-v1.tar.aaa']);
  assert.ok(state.draft);
  draft.publish();
  assert.ok(!state.draft);
});

await test('resume an empty or partial draft and recheck all assets after review', async () => {
  for (const count of [0, 1, 2]) {
    const { assets, state, run } = mockRelease();
    state.listing = '27';
    state.remote = assets.slice(0, count);
    await run();
    const draft = await run();
    assert.equal(state.creates, 0);
    assert.deepEqual(
      state.uploads,
      assets.slice(count).map((a) => a.name),
    );
    state.remote.pop();
    assert.throws(() => draft.publish(), /changed/);
    assert.ok(state.draft);
  }
});

await test('ambiguous drafts, mismatched files and published releases block uploads', async () => {
  const { assets, state, run } = mockRelease();
  state.listing = '27\n28';
  await assert.rejects(run(), /ambiguous/);
  state.listing = '27';
  for (const change of [
    { digest: 'wrong' },
    { name: 'extra' },
    { size: 3 },
    { state: 'starter' },
  ]) {
    state.remote = [{ ...assets[0]!, ...change }];
    await assert.rejects(run(), /mismatched/);
  }
  state.draft = false;
  await assert.rejects(run(), /unpublished/);
  assert.deepEqual(state.uploads, []);
  assert.equal(state.creates, 0);
});

await test('publication keeps a single verified source and data snapshot', async (t) => {
  const root = mkdtempSync('.release-test-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const folder = join(root, 'latest-release');
  const dir = join(root, 'candidate');
  const archive = (path: string, commit: string) => writeFileSync(path, commit);
  const first = { commit: 'a'.repeat(40), tag: 'v1.0.9' };
  const second = { commit: 'b'.repeat(40), tag: 'v1.0.10' };
  function prepare({ commit, tag }: typeof first) {
    mkdirSync(dir);
    packageFixture(dir, commit, tag);
  }
  const publish = ({ commit, tag }: typeof first, callback: () => void = () => {}, from = dir) =>
    publishWithBackup(from, commit, tag, callback, folder, archive);
  prepare(first);
  await publish(first);
  assert.deepEqual(readdirSync(root), ['latest-release']);
  writeFileSync(join(folder, '.DS_Store'), 'metadata');
  writeFileSync(join(folder, 'assets', '.DS_Store'), 'metadata');
  assert.deepEqual(await verifyBackup(folder), first);
  let calls = 0;
  await publish(
    first,
    () => {
      calls++;
    },
    join(folder, 'assets'),
  );
  assert.equal(calls, 1);
  prepare(second);
  assert.deepEqual(await verifyBackup(folder), first);
  await assert.rejects(
    publish(second, () => {
      throw Error('publish failed');
    }),
    /publish failed/,
  );
  assert.deepEqual(await verifyBackup(folder), first);
  await assert.rejects(
    publish(second, () => writeFileSync(join(dir, 'web-v1.tar'), 'damaged')),
    /Checksum/,
  );
  assert.deepEqual(await verifyBackup(folder), first);
  assert.deepEqual(readdirSync(root).sort(), ['candidate', 'latest-release']);
  await assert.rejects(
    publish(second, () => {
      calls++;
    }),
    /Checksum/,
  );
  assert.equal(calls, 1);
  packageFixture(dir, second.commit, second.tag);
  const publishing = publish(second);
  await assert.rejects(publish(second), /Interrupted/);
  await publishing;
  assert.deepEqual(await verifyBackup(folder), second);
  assert.deepEqual(readdirSync(root), ['latest-release']);
  prepare(first);
  await assert.rejects(publish(first), /older/);
  assert.deepEqual(await verifyBackup(folder), second);
  writeFileSync(join(folder, 'source.tar.gz'), 'damaged');
  await assert.rejects(verifyBackup(folder), /mismatch/);
  await assert.rejects(publish(first), /mismatch/);
});

function output(env: NodeJS.ProcessEnv, flags: string[] = [], isTTY = true) {
  const log: string[] = [];
  const stream = { isTTY, columns: 80, hasColors: () => true, write: (s: string) => log.push(s) };
  const ui = new ReleaseUI(flags, stream, env);
  ui.title('Verify');
  ui.step('Read data');
  ui.progress(1, 2, 'one.tar');
  stream.columns = 22;
  ui.progress(2, 2, 'two.tar');
  ui.success('Verified');
  return log;
}

await test('live progress uses bounded ASCII bars and adapts to a narrow terminal', () => {
  assert.equal(size(5 * 1024 ** 3), '5.0 GiB');
  assert.equal(bar(3, 6, 6), '[===   ]  50%');
  assert.match(bar(9, 6, 6), /100%$/);
  const coloured = output({ TERM: 'xterm-256color' }).join('');
  assert.ok(coloured.includes('\x1b[1;36m'));
  for (const lines of [
    output({ NO_COLOR: '1' }),
    output({}, ['--no-color']),
    output({ FORCE_COLOR: '0' }),
  ]) {
    assert.ok(!lines.join('').includes('\x1b'));
    assert.ok(lines.some((line) => line.startsWith('\r') && line.includes('50%')));
    const last = lines.find((line) => line.includes('100%'));
    assert.ok(last && last.length <= 22);
  }
});

await test('pipes, CI, plain output and dumb terminals have no terminal controls', () => {
  for (const lines of [
    output({}, [], false),
    output({ CI: 'true' }),
    output({ TERM: 'dumb' }),
    output({}, ['--plain']),
  ]) {
    assert.ok(!lines.join('').includes('\x1b') && !lines.join('').includes('\r'));
    assert.match(lines.join(''), /OK +Verified/);
  }
});

await test('release help is read-only and invalid commands fail before any release action', () => {
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['tools/release.ts', ...args], {
      env: { ...process.env, EDINMAP_OFFLINE: '1' },
      encoding: 'utf8',
    });
  const help = run('publish', '--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /--plain/);
  assert.match(help.stdout, /ask before publishing/);
  assert.ok(!help.stdout.includes('\x1b') && !help.stdout.includes('\r'));
  const wrong = run('publish', '--typo');
  assert.equal(wrong.status, 1);
  assert.match(wrong.stderr, /Expected a release tag/);
});

await test('a failed asynchronous upload stops the batch and only missing files resume', async () => {
  const { assets, state, api, upload, run } = mockRelease();
  const calls: string[] = [];
  await assert.rejects(
    syncDraft(
      'v1.0.0',
      assets,
      api,
      async (id, name, i, total) => {
        assert.equal(total, 2);
        assert.equal(i, calls.length);
        calls.push(name);
        await Promise.resolve();
        if (i === 1) throw Error('Interrupted');
        upload(id, name);
      },
      async () => {},
    ),
    /Interrupted/,
  );
  assert.equal(state.draft, true);
  assert.equal(state.uploads.length, 1);
  state.listing = '27';
  await run();
  assert.deepEqual(state.uploads, calls);
});

await test('portable TAR parts join exactly across headers, data and padding', (t) => {
  const dir = mkdtempSync('.release-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'input with spaces');
  const data = Buffer.alloc(513, 42);
  writeFileSync(path, data);
  const entries = [{ name: 'edinburgh/0.tile', path }];
  const target = join(dir, 'pack.tar');
  const progress: number[] = [];
  writeTar(target, entries, (done) => progress.push(done), 700);
  assert.deepEqual(progress, [513]);
  const parts = ['aaa', 'aab', 'aac', 'aad'].map((suffix) => readFileSync(target + '.' + suffix));
  assert.deepEqual(
    parts.map((p) => p.length),
    [700, 700, 700, 460],
  );
  const tar = Buffer.concat(parts);
  assert.equal(tar.toString('ascii', 0, 16), 'edinburgh/0.tile');
  assert.equal(tar.toString('ascii', 257, 262), 'ustar');
  assert.equal(parseInt(tar.toString('ascii', 124, 135), 8), 513);
  const header = Buffer.from(tar.subarray(0, 512));
  const checksum = parseInt(header.toString('ascii', 148, 154), 8);
  header.fill(32, 148, 156);
  assert.equal(
    checksum,
    header.reduce((n, b) => n + b, 0),
  );
  assert.deepEqual(tar.subarray(512, 1025), data);
  assert.ok(tar.subarray(1025).every((n) => n === 0));
  assert.throws(() => writeTar(target, entries, () => {}, 700), /EEXIST/);
  assert.throws(() => writeTar(target, [{ name: '../outside', path }], () => {}), /Unsupported/);
});
