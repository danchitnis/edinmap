// Inspect actual Git objects, including the index, even if a file was added with -f.
import { execFileSync } from 'node:child_process';
import { isUtf8 } from 'node:buffer';

const git = (...args: string[]) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const objects = new Map<string, string>();
function add(id: string, name: string) {
  if (/\.(?:dat|mesh|tile|bin|tar(?:\.[a-z]+)?|zip|bundle|blend\d*)$/i.test(name))
    throw Error('Generated asset in Git: ' + name);
  objects.set(id, name);
}
if (!process.argv.includes('--index-only')) {
  if (git('rev-parse', '--is-shallow-repository').trim() === 'true')
    throw Error('Use a full clone to check Git history.');
  for (const line of git('rev-list', '--all', '--objects').trimEnd().split('\n')) {
    const i = line.indexOf(' ');
    if (i > 0) add(line.slice(0, i), line.slice(i + 1));
  }
}
for (const record of git('ls-files', '--stage', '-z').split('\0')) {
  if (!record) continue;
  const match = /^\d+ ([0-9a-f]+) 0\t(.+)$/s.exec(record);
  if (!match) throw Error('Resolve index conflicts before checking files.');
  if (
    /^(?:build|backups|data|dist|\.review|\.survey-input|\.city-cache|test-results|playwright-report)\//.test(
      match[2]!,
    )
  )
    throw Error('Local output or input in Git index: ' + match[2]);
  add(match[1]!, match[2]!);
}
// Batches keep memory bounded even when checking large histories.
const ids = [...objects.keys()];
for (let i = 0; i < ids.length; i += 48) {
  const bytes = execFileSync('git', ['cat-file', '--batch'], {
    input: ids.slice(i, i + 48).join('\n') + '\n',
    maxBuffer: 64 * 1024 * 1024,
  });
  let offset = 0;
  while (offset < bytes.length) {
    const end = bytes.indexOf(10, offset);
    const [id, kind, size] = bytes.toString('ascii', offset, end).split(' ');
    if (!size || !id || end < 0) throw Error('Missing Git object ' + id);
    const content = bytes.subarray(end + 1, end + 1 + Number(size));
    offset = end + 2 + Number(size);
    if (kind === 'blob' && (content.includes(0) || !isUtf8(content)))
      throw Error('Binary data in Git: ' + objects.get(id) + ' (' + id.slice(0, 8) + ')');
  }
}
console.log(
  'Git text check passed for ' +
    (process.argv.includes('--index-only') ? 'the index' : 'the index and reachable history') +
    '.',
);
