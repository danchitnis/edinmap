import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createReadStream, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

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

// Completed candidates and interrupted preparations both reserve their version.
// Explicit requests still go through the existing no-overwrite check.
export function preparationTag(
  tags: string[],
  initial: string,
  entries: string[],
  choice?: string,
) {
  if (choice?.startsWith('v')) return nextTag(tags, initial, choice);
  const reserved = entries.map((entry) => entry.replace(/\.partial$/, ''));
  return nextTag([...tags, ...reserved], initial, choice);
}

// Only call after inspecting the assets against their exact source commit.
export function ensureReleaseTag(tag: string, commit: string, git: (...args: string[]) => string) {
  const ref = 'refs/tags/' + releaseTag(tag);
  if (!/^[a-f0-9]{40}$/.test(commit)) throw Error('Expected the full source commit.');
  const exists = git('tag', '--list', '--format=%(refname)', tag) === ref;
  if (!exists) git('tag', tag, commit);
  if (git('rev-parse', '--verify', ref + '^{commit}') !== commit)
    throw Error('Local tag ' + tag + ' points to another commit. It was left unchanged.');
  return exists ? 'Verified' : 'Created';
}

export function checkRemoteTag(tag: string, commit: string, listing: string) {
  const ref = 'refs/tags/' + releaseTag(tag);
  const refs = new Map(
    listing.split('\n').map((row) => {
      const [sha, name] = row.split('\t');
      return [name, sha];
    }),
  );
  const remote = refs.get(ref + '^{}') ?? refs.get(ref);
  if (!remote)
    throw Error(
      'The tag is local only. Push it yourself, then create or resume the draft:\n' +
        'git push origin ' +
        ref +
        '\nnpm run release:draft -- ' +
        tag,
    );
  if (remote !== commit)
    throw Error('The tag ' + tag + ' on origin points to another commit. Do not force-push it.');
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

export type Progress = (done: number, total: number, name: string) => void;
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
export async function hashFiles(dir: string, names: string[], progress?: Progress) {
  const files = names.map((name) => {
    const path = join(dir, name);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.size === 0 || stat.size >= 2 ** 31)
      throw Error('Invalid asset: ' + name);
    return { name, path, size: stat.size };
  });
  const total = files.reduce((sum, file) => sum + file.size, 0);
  let done = 0;
  const assets: Asset[] = [];
  for (const { name, path, size } of files) {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path, { highWaterMark: 1024 * 1024 })) {
      hash.update(chunk as Buffer);
      done += (chunk as Buffer).length;
      progress?.(done, total, name);
    }
    assets.push({ name, size, digest: 'sha256:' + hash.digest('hex') });
  }
  return assets;
}

export async function inspect(
  dir: string,
  commit: string,
  tag: string,
  archived = false,
  progress?: Progress,
): Promise<Asset[]> {
  if (!lstatSync(dir).isDirectory()) throw Error('Expected a release directory.');
  // Finder may write metadata when the maintainer inspects a release.
  const names = readdirSync(dir)
    .filter((name) => name !== '.DS_Store' || !lstatSync(join(dir, name)).isFile())
    .sort();
  // Backups predating the editable scenes remain verifiable.
  const expected =
    archived && !names.includes('blender-sources.zip')
      ? required
      : [...required, 'blender-sources.zip'];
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
    names.length !== parts.length + expected.length ||
    expected.some((n) => !names.includes(n))
  )
    throw Error('Unexpected or missing release files.');
  const assets = await hashFiles(dir, names, progress);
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

export function selectRelease(tags: string[]) {
  const choices = [...new Set(tags.filter((tag) => stable.test(tag)))];
  if (choices.length === 1) return choices[0]!;
  if (!choices.length) throw Error('No local package. Run npm run release:prepare first.');
  throw Error('Multiple packages (' + choices.join(', ') + '). Specify one with -- vX.Y.Z.');
}

// Always upload and publish by the verified release ID. A newly created draft
// can be readable by ID before it appears in the repository release list.
export async function syncDraft(
  tag: string,
  assets: Asset[],
  api: (path: string, ...args: string[]) => string,
  upload: (id: string, name: string, index: number, count: number) => void | Promise<void>,
  wait: (ms: number) => Promise<void> = delay,
) {
  releaseTag(tag);
  const lookup = () =>
    api('?per_page=100', '--paginate', '--jq', '.[] | select(.tag_name == "' + tag + '") | .id');
  let id = lookup();
  if (!id) {
    await wait(1000);
    id = lookup();
  }
  if (!id) {
    id = api(
      '',
      '--method',
      'POST',
      '-f',
      'tag_name=' + tag,
      '-F',
      'draft=true',
      '-f',
      'name=Edinburgh Map ' + tag,
      '-f',
      'body=Download all edinburgh-v1.tar.* parts for the offline Mac viewer or web-v1.tar for the web app. The separate blender-sources.zip contains editable scenes and is optional for both viewers. Verify downloads with SHA256SUMS. See docs/desktop.md and README.md in this tag for setup. Derived city database under ODbL 1.0. See credits.txt for attribution and source terms.',
      '--jq',
      '.id',
    );
  }
  if (!/^[1-9]\d*$/.test(id)) throw Error('Missing or ambiguous GitHub release ID for ' + tag);
  const path = '/' + id;
  const matches = '.tag_name == "' + tag + '" and .id == ' + id;
  function check() {
    if (api(path, '--jq', '.draft and ' + matches) !== 'true')
      throw Error('Expected an unpublished draft for ' + tag);
    const data: unknown = JSON.parse(api(path + '/assets?per_page=100', '--paginate', '--slurp'));
    if (!Array.isArray(data) || !data.every(Array.isArray))
      throw Error('Invalid GitHub asset listing.');
    return missingAssets(assets, data.flat());
  }
  const missing = check();
  for (const [index, name] of missing.entries()) await upload(id, name, index, missing.length);
  if (missing.length) {
    let remaining = check();
    for (const ms of [1000, 2000, 4000]) {
      if (!remaining.length) break;
      await wait(ms);
      remaining = check();
    }
    if (remaining.length)
      throw Error('Incomplete upload. Resume with npm run release:draft -- ' + tag);
  }
  return {
    id,
    publish() {
      if (check().length) throw Error('Draft changed. Recheck the release before publishing.');
      if (
        api(
          path,
          '--method',
          'PATCH',
          '-F',
          'draft=false',
          '--jq',
          '.draft == false and ' + matches,
        ) !== 'true'
      )
        throw Error('Could not confirm publication. Inspect the release on GitHub.');
    },
  };
}
