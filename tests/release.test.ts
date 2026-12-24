import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  renameSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { publishWithBackup, verifyBackup } from '../tools/release-backup.ts';
import { githubRelease, inspect, nextTag, project, releaseTag } from '../tools/release-plan.ts';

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

function packageFixture(dir: string, commit: string, tag: string) {
  const files = [
    'edinburgh-v1.tar.aaa',
    'edinburgh-v1.tar.aab',
    'web-v1.tar',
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

await test('preflight checks the exact files, source, tag, checksums and part sequence', async (t) => {
  const dir = mkdtempSync('.release-test-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  packageFixture(dir, 'revision', 'v0.1.0');
  const check = () => inspect(dir, 'revision', 'v0.1.0');
  assert.equal((await check()).length, 9);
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

function mockRelease() {
  const assets = ['web-v1.tar', 'edinburgh-v1.tar.aaa'].map((name, i) => ({
    name,
    size: i + 1,
    digest: 'sha256:' + i,
    state: 'uploaded',
  }));
  const state = {
    exists: false,
    draft: true,
    remote: assets.slice(0, 0),
    commands: [] as string[][],
  };
  function api(path: string) {
    if (path.startsWith('?')) return state.exists ? '27' : '';
    if (path === '/27') return String(state.draft);
    assert.equal(path, '/27/assets?per_page=100');
    return JSON.stringify([state.remote]);
  }
  function gh(...args: string[]) {
    state.commands.push(args);
    if (args[0] === 'create') state.exists = true;
    if (args[0] === 'upload') state.remote = assets.slice();
  }
  const run = (action: 'draft' | 'publish') =>
    githubRelease(action, 'v1.0.0', 'release', assets, api, gh);
  return { assets, state, run };
}

await test('only an explicit publish makes a complete draft public', () => {
  const { state, run } = mockRelease();
  assert.throws(() => run('publish'), /No draft/);
  run('draft');
  assert.ok(state.commands[0]?.includes('--draft'));
  assert.ok(state.commands[0]?.includes('--verify-tag'));
  assert.equal(state.commands[1]?.[0], 'upload');
  run('draft');
  assert.equal(state.commands.length, 2);
  run('publish');
  assert.deepEqual(state.commands[2], ['edit', 'v1.0.0', '--draft=false']);
});
await test('resume uploads only missing assets and blocks partial publication', () => {
  const { assets, state, run } = mockRelease();
  state.exists = true;
  state.remote = [assets[0]!];
  assert.throws(() => run('publish'), /Incomplete/);
  run('draft');
  assert.deepEqual(state.commands, [['upload', 'v1.0.0', 'release/edinburgh-v1.tar.aaa']]);
});
await test('mismatched files and published releases cannot be overwritten', () => {
  const { assets, state, run } = mockRelease();
  state.exists = true;
  for (const change of [
    { digest: 'wrong' },
    { name: 'extra' },
    { size: 3 },
    { state: 'starter' },
  ]) {
    state.remote = [{ ...assets[0]!, ...change }];
    for (const op of ['draft', 'publish'] as const) assert.throws(() => run(op), /mismatched/);
  }
  state.draft = false;
  assert.throws(() => run('draft'), /unpublished/);
  assert.deepEqual(state.commands, []);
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
