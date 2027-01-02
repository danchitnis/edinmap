// Streets stay vector paths until a viewer needs a small patch of paint.
// Keep only the compiled drawing commands, all in local metres.
import { cityWeb } from './paths.ts';
import { city, streetGroup } from '#city/index.ts';
import { decode, type Street } from '#city/data.ts';
import { localDecks, prepareDecks, deanCell, type DeanData } from '#city/dean.ts';
import { bridgePaint } from '#city/bridgePaint.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { paintStreets } from '#city/streets.ts';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';

class Outline {
  rings: number[][] = [];
  moveTo(x: number, z: number) {
    this.rings.push([x, z]);
  }
  lineTo(x: number, z: number) {
    this.rings.at(-1)!.push(x, z);
  }
  closePath() {
    /* All fills use the even-odd rule with implicit closure. */
  }
}

export function recordStreets(streets: Street[], x: number, z: number, size: number) {
  const ops: [number, number, boolean, number[], number[][]][] = [];
  let dash: number[] = [];
  const brush = {
    lineWidth: 1,
    strokeStyle: '',
    fillStyle: '',
    lineJoin: 'round' as CanvasLineJoin,
    lineCap: 'butt' as CanvasLineCap,
    setLineDash(d: number[]) {
      dash = d;
    },
    stroke(path: Outline) {
      if (path.rings.length)
        ops.push([
          parseInt(this.strokeStyle.slice(1), 16),
          this.lineWidth,
          this.lineCap === 'round',
          dash,
          path.rings,
        ]);
    },
    fill(path: Outline) {
      if (path.rings.length)
        ops.push([parseInt(this.fillStyle.slice(1), 16), 0, false, [], path.rings]);
    },
  };
  paintStreets(brush, streets, x, z, size, Outline);
  return ops;
}
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
export async function buildStreetPlan(folder: string, records: Record<number, { ids: string }>) {
  const read = (file: string) => readFileSync(join(cityWeb, file));
  const spans = spanIndex(JSON.parse(gunzipSync(read('spans.dat')).toString()) as Span[]);
  const cells: Buffer[] = [Buffer.from('STR1')];
  const groups = new Map<number, Record<number, Street[]>>();
  for (let id = 0; id < city.grid.count; id++) {
    const tile = await decode(new Response(read(id + '.bin')), id);
    const key = streetGroup(id);
    if (!groups.has(key))
      groups.set(
        key,
        JSON.parse(gunzipSync(read('streets-' + key + '.dat')).toString()) as Record<
          number,
          Street[]
        >,
      );
    tile.s = [...(tile.s ?? []), ...(groups.get(key)![id] ?? [])];
    fitSpans(tile.d, spans, tile.w);
    if (localDecks.has(id))
      prepareDecks(
        tile,
        id,
        id === deanCell
          ? (JSON.parse(gunzipSync(read('dean.dat')).toString()) as DeanData)
          : undefined,
      );
    const streets = tile.s;
    if (sha(Buffer.from(JSON.stringify([tile.b.map((b) => b[0]), streets]))) !== records[id]!.ids)
      throw Error('Street plan mismatch ' + id);
    const { x, z } = city.grid.origin(id);
    const chunk = gzipSync(
      JSON.stringify(recordStreets(bridgePaint(streets, tile.d).ground, x, z, city.grid.span)),
      {
        level: 2,
      },
    );
    const header = Buffer.alloc(4);
    header.writeUInt32LE(chunk.length);
    cells.push(header, chunk);
    if ((id + 1) % city.grid.cols === 0) groups.clear();
  }
  const data = Buffer.concat(cells);
  writeFileSync(join(folder, 'streets.bin'), data, { flag: 'wx' });
  return sha(data);
}
