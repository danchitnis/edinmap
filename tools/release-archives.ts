import { createHash } from 'node:crypto';
import {
  closeSync,
  copyFileSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { validateWebManifest } from '#city/pipeline/manifest.ts';
import renders from '../cities/edinburgh/pipeline/blender.json' with { type: 'json' };
import { blenderRoot } from './paths.ts';
import type { Progress } from './release-plan.ts';

type Entry = { name: string; path: string };

// The release contains only regular files with short ASCII names. Write a fixed
// POSIX ustar header without host-specific paths, permissions or owner names.
function header(name: string, size: number) {
  if (
    !/^[\w.-]+(?:\/[\w.-]+)*$/.test(name) ||
    name.length > 100 ||
    name.split('/').some((part) => part === '.' || part === '..') ||
    size >= 8 * 1024 ** 3
  )
    throw Error('Unsupported release entry ' + name);
  const block = Buffer.alloc(512);
  const octal = (n: number, digits: number) => n.toString(8).padStart(digits, '0');
  block.write(name);
  block.write('0000644\0' + '0000000\0' + '0000000\0', 100);
  block.write(octal(size, 11), 124);
  block.write(octal(0, 11), 136);
  block.fill(32, 148, 156);
  block.write('0', 156);
  block.write('ustar\0' + '00', 257);
  block.write('root', 265);
  block.write('wheel', 297);
  block.write(
    octal(
      block.reduce((sum, n) => sum + n, 0),
      6,
    ) + '\0 ',
    148,
  );
  return block;
}

// Stream directly into the final parts, including splits in the middle of a file.
// A part is never opened for overwrite and no second full-size tar is needed.
export function writeTar(
  destination: string,
  entries: Entry[],
  progress: Progress,
  partSize?: number,
) {
  const files = entries.map(({ name, path }) => {
    const stat = lstatSync(path);
    if (!stat.isFile()) throw Error('Expected a regular file at ' + path);
    return { name, path, size: stat.size, block: header(name, stat.size) };
  });
  const total = files.reduce((sum, f) => sum + f.size, 0);
  const limit = partSize ?? Infinity;
  if (limit <= 0 || !files.length) throw Error('Invalid archive size or empty file list');
  let fd: number | undefined,
    part = 0,
    written = 0,
    done = 0;
  function write(data: Buffer) {
    let offset = 0;
    while (offset < data.length) {
      if (fd === undefined) {
        const suffix = String.fromCharCode(
          ...[676, 26, 1].map((n) => 97 + (Math.floor(part / n) % 26)),
        );
        fd = openSync(partSize ? destination + '.' + suffix : destination, 'wx');
        part++;
        written = 0;
      }
      const count = writeSync(fd, data, offset, Math.min(data.length - offset, limit - written));
      if (!count) throw Error('Could not write ' + destination);
      offset += count;
      written += count;
      if (written === limit) {
        closeSync(fd);
        fd = undefined;
      }
    }
  }
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  const zeros = Buffer.alloc(1024);
  try {
    for (const { name, path, size, block } of files) {
      write(block);
      const input = openSync(path, 'r');
      try {
        let left = size;
        while (left) {
          const n = readSync(input, buffer, 0, Math.min(left, buffer.length), null);
          if (!n) throw Error('Unexpected end of ' + name);
          write(buffer.subarray(0, n));
          left -= n;
          done += n;
          progress(done, total, name);
        }
      } finally {
        closeSync(input);
      }
      write(zeros.subarray(0, (512 - (size % 512)) % 512));
    }
    write(zeros);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function packCity(out: string, pack: string, progress: Progress) {
  const rendering = Object.entries(renders).map(([name, digest]) => {
    const path = join(blenderRoot, name);
    if (
      !lstatSync(path).isFile() ||
      createHash('sha256').update(readFileSync(path)).digest('hex') !== digest
    )
      throw Error('Unverified rendering asset ' + name);
    return { name: 'blender/' + name, path };
  });
  const desktop = readdirSync(pack)
    .sort()
    .map((name) => ({ name: 'edinburgh/' + name, path: join(pack, name) }));
  desktop.push(...rendering.filter((item) => item.name !== 'blender/facades.bin'));
  writeTar(join(out, 'edinburgh-v1.tar'), desktop, progress, 1900 * 1024 * 1024);
  for (const name of ['city.json', 'credits.txt']) copyFileSync(join(pack, name), join(out, name));

  const manifest = validateWebManifest(
    JSON.parse(readFileSync('public/city/v1/manifest.json', 'utf8')),
  );
  const names = Object.keys(manifest).map((name) => 'v1/' + name);
  writeFileSync(join(out, 'database-files.txt'), names.join('\n') + '\n');
  names.push(
    'credits.txt',
    'v1/manifest.json',
    'v1/coverage.json',
    'v1/estates.json',
    'v1/sources.json',
  );
  const web = names.map((name) => ({ name, path: join('public', 'city', name) }));
  for (const name of ['lamps.bin', 'views/buildings.jpg', 'views/slope.jpg', 'views/terrain.jpg'])
    web.push({ name, path: join('public', name) });
  writeTar(join(out, 'web-v1.tar'), [...web, ...rendering], progress);
}
