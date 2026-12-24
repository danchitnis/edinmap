import { cityInputs } from '../../tools/paths.ts';
import { openSync, readSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { roots, urlFor } from '#city/grid.ts';
import { imageryUrl } from '../../apps/web/map/imagery.ts';

const files = new Map(
  [...roots('dtm'), ...roots('dsm')].map((p) => {
    const url = urlFor(p);
    return [url, join(cityInputs, url.split('/').at(-1)!)];
  }),
);
files.set(imageryUrl, 'build/checks/offline/TCI.tif');

export function rangeResponse(url: string, range: string) {
  const file = files.get(url);
  const parts = /^bytes=(\d+)-(\d+)$/.exec(range);
  if (!file || !parts) throw Error('Unknown offline raster or invalid range ' + url);
  const start = Number(parts[1]),
    end = Number(parts[2]);
  if (end < start || end - start >= 32 * 1024 * 1024) throw Error('Invalid range ' + range);
  const body = Buffer.alloc(end - start + 1);
  const fd = openSync(file, 'r');
  try {
    if (readSync(fd, body, 0, body.length, start) !== body.length)
      throw Error('Short read ' + file);
  } finally {
    closeSync(fd);
  }
  return body;
}
