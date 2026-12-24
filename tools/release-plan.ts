import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const stable = /^v(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;
export function releaseTag(value: string) {
  if (!stable.test(value)) throw Error('Expected a release tag such as v0.1.0.');
  return value;
}
export function nextTag(tags: string[], initial: string, choice?: string) {
  const latest = tags
    .filter((tag) => stable.test(tag))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1);
  if (choice?.startsWith('v')) {
    const tag = releaseTag(choice);
    if (tags.includes(tag)) throw Error('Tag already exists: ' + tag);
    return tag;
  }
  const bump = choice ?? 'patch';
  if (!['major', 'minor', 'patch'].includes(bump))
    throw Error('Use major, minor, patch or vX.Y.Z.');
  const seed = releaseTag('v' + initial);
  if (!latest && !choice) return seed;
  const [major = 0, minor = 0, patch = 0] = (latest ?? seed).slice(1).split('.').map(Number);
  return releaseTag(
    'v' +
      (bump === 'major'
        ? [major + 1, 0, 0]
        : bump === 'minor'
          ? [major, minor + 1, 0]
          : [major, minor, patch + 1]
      ).join('.'),
  );
}

export function project(remote: string) {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(
      remote,
    );
  if (!match || match[1]!.split('/').some((n) => n === '.' || n === '..'))
    throw Error('Expected one GitHub.com origin without embedded credentials.');
  return match[1]!;
}

export type Asset = { name: string; size: number; digest: string };
const required = [
  'web-v1.tar',
  'city.json',
  'credits.txt',
  'source.txt',
  'database-files.txt',
  'sizes.txt',
  'SHA256SUMS',
];
export async function inspect(dir: string, commit: string, tag: string): Promise<Asset[]> {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a release directory.');
  // Finder may write metadata when the maintainer inspects a release.
  const names = readdirSync(dir)
    .filter((name) => name !== '.DS_Store' || !lstatSync(join(dir, name)).isFile())
    .sort();
  const parts = names.filter((name) => /^edinburgh-v1\.tar\.[a-z]{3}$/.test(name));
  if (
    !parts.length ||
    parts.some(
      (name, i) =>
        name !==
        'edinburgh-v1.tar.' +
          String.fromCharCode(
            97 + Math.floor(i / 676),
            97 + (Math.floor(i / 26) % 26),
            97 + (i % 26),
          ),
    ) ||
    names.length > 1000 ||
    names.length !== parts.length + required.length ||
    required.some((n) => !names.includes(n))
  )
    throw Error('Unexpected or missing release files.');
  const assets: Asset[] = [];
  for (const name of names) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size === 0 || stat.size >= 2 ** 31)
      throw Error('Invalid asset: ' + name);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
    assets.push({ name, size: stat.size, digest: 'sha256:' + hash.digest('hex') });
  }
  if (readFileSync(join(dir, 'source.txt'), 'utf8') !== 'git ' + commit + '\nrelease ' + tag + '\n')
    throw Error('The package does not match this checkout.');
  const checksums = new Set(readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trimEnd().split('\n'));
  if (checksums.size !== names.length - 1) throw Error('Incomplete or unexpected checksums.');
  for (const { name, digest } of assets) {
    if (name !== 'SHA256SUMS' && !checksums.has(digest.slice(7) + '  ' + name))
      throw Error('Checksum mismatch: ' + name);
  }
  return assets;
}

export function missingAssets(local: Asset[], remote: unknown) {
  if (!Array.isArray(remote)) throw Error('Expected GitHub release assets.');
  const pending = new Map(local.map((a) => [a.name, a]));
  for (const item of remote as unknown[]) {
    if (!item || typeof item !== 'object' || !('name' in item) || typeof item.name !== 'string')
      throw Error('Invalid remote asset.');
    const file = pending.get(item.name);
    if (
      !file ||
      !('state' in item) ||
      item.state !== 'uploaded' ||
      !('size' in item) ||
      item.size !== file.size ||
      !('digest' in item) ||
      item.digest !== file.digest
    )
      throw Error(
        'Unexpected, incomplete or mismatched GitHub asset: ' +
          item.name +
          '. Inspect the draft before continuing.',
      );
    pending.delete(item.name);
  }
  return [...pending.keys()];
}

export function githubRelease(
  action: 'draft' | 'publish',
  tag: string,
  dir: string,
  assets: Asset[],
  api: (path: string, ...args: string[]) => string,
  gh: (...args: string[]) => void,
) {
  // Listing with write access includes drafts. Never interpret an API failure as a missing release.
  function find() {
    const ids = api(
      '?per_page=100',
      '--paginate',
      '--jq',
      '.[] | select(.tag_name == "' + tag + '") | .id',
    );
    if (ids && !/^\d+$/.test(ids)) throw Error('Ambiguous GitHub release for ' + tag);
    return ids;
  }
  let id = find();
  if (!id && action === 'draft') {
    gh(
      'create',
      tag,
      '--verify-tag',
      '--draft',
      '--title',
      'Edinburgh Map ' + tag,
      '--notes',
      'Download all edinburgh-v1.tar.* parts for the offline Mac viewer or web-v1.tar for the web app. Verify downloads with SHA256SUMS. See docs/desktop.md and README.md in this tag for setup. Derived city database under ODbL 1.0. See credits.txt for attribution and source terms.',
    );
    id = find();
  }
  if (!id) throw Error('No draft found. Run release:draft first.');
  function check() {
    if (api('/' + id, '--jq', '.draft and .tag_name == "' + tag + '"') !== 'true')
      throw Error('Expected an unpublished draft for ' + tag);
    const data: unknown = JSON.parse(
      api('/' + id + '/assets?per_page=100', '--paginate', '--slurp'),
    );
    if (!Array.isArray(data) || !data.every(Array.isArray))
      throw Error('Invalid GitHub asset listing.');
    return missingAssets(assets, data.flat());
  }
  let missing = check();
  if (action === 'draft' && missing.length) {
    gh('upload', tag, ...missing.map((file) => join(dir, file)));
    missing = check();
  }
  if (missing.length) throw Error('Incomplete upload. Run release:draft again to resume.');
  if (action === 'publish') {
    gh('edit', tag, '--draft=false');
  }
}
