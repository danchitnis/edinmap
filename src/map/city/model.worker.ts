import { castleCell, prepareCastle, type Castle } from './castle.ts';
import { spanIndex, fitSpans, type Span } from './spans.ts';
import { deanCell, prepareDecks, localDecks, type DeanData } from './dean.ts';
import { decode, type Street, type Tile } from './data.ts';
import { geometry, openModels } from './mesh.ts';
import { skyline } from './skyline.ts';
import { Batch, type Buffers } from './geometry.ts';

const jobs = new Map<number, AbortController>();
export type DetailLevel = boolean | 'skyline';
export type Request = { id: number; serial: number; detail: DetailLevel; cancel?: boolean };
export type Result = {
  id: number;
  serial: number;
  detail: DetailLevel;
  data?: Tile;
  skyline?: ReturnType<typeof skyline>;
  buffers: Buffers[];
  missing: string[];
  failed?: boolean;
};

// Neighbouring jobs share a download. Cancelling one job must not cancel
// the other cells in the same 2.5 km square.
type Streets = Record<number, Street[]>;
const blocks = new Map<number, Promise<Streets>>();
async function compressed<T>(name: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch('/city/v1/' + name, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok || !response.body) throw Error('Unavailable city layer ' + name);
  return new Response(
    response.body.pipeThrough(new DecompressionStream('gzip')),
  ).json() as Promise<T>;
}

let spans: Promise<ReturnType<typeof spanIndex>> | undefined;
async function decks(data: Tile, missing: string[]) {
  if (!data.d.length) return;
  const pending = (spans ??= compressed<Span[]>('spans.dat').then(spanIndex));
  try {
    fitSpans(data.d, await pending);
  } catch {
    if (pending === spans) spans = undefined;
    missing.push('spans.dat');
  }
}

async function streets(id: number, data: Tile, missing: string[]) {
  const key = Math.floor(id / 160) * 10 + Math.floor((id % 40) / 4);
  const file = 'streets-' + key + '.dat';
  const promise = blocks.get(key) ?? compressed<Streets>(file);
  blocks.delete(key);
  blocks.set(key, promise);
  if (blocks.size > 6) blocks.delete(blocks.keys().next().value!);
  try {
    const paths = (await promise)[id];
    if (paths) data.s = (data.s ?? []).concat(paths);
  } catch {
    if (blocks.get(key) === promise) blocks.delete(key);
    missing.push(file);
  }
}

async function load(id: number, serial: number, detail: DetailLevel, signal: AbortSignal) {
  const base = '/city/v1/';
  const data = await decode(
    await fetch(base + id + '.bin', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    }),
    id,
  );
  const missing: string[] = [];
  if (detail !== 'skyline') await Promise.all([streets(id, data, missing), decks(data, missing)]);
  if (signal.aborted) return;
  if (localDecks.has(id) && detail !== 'skyline') {
    try {
      prepareDecks(
        data,
        id,
        id === deanCell ? await compressed<DeanData>('dean.dat', signal) : undefined,
      );
    } catch {
      if (signal.aborted) return;
      missing.push('dean.dat');
    }
  }
  if (id === castleCell && detail !== 'skyline') {
    try {
      prepareCastle(data, await compressed<Castle>('castle.dat', signal));
    } catch {
      if (signal.aborted) return;
      missing.push('castle.dat');
    }
  }
  const extras = await Promise.all(
    data.b
      .filter((b) => b[5] && !(data.castle && (b[5] === 'castle' || b[5] === 'gate')))
      .map(async (b) => {
        const name = b[5];
        try {
          const response = await fetch(base + name + '.mesh', {
            signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
          });
          if (!response.ok || !response.body) throw Error();
          const buf = await new Response(
            response.body.pipeThrough(new DecompressionStream('gzip')),
          ).arrayBuffer();
          if (!buf.byteLength || buf.byteLength % 96) throw Error();
          const n = buf.byteLength / 32;
          return {
            positions: new Float32Array(buf, 0, 3 * n),
            attributes: new Float32Array(buf, n * 12, 5 * n),
          };
        } catch {
          missing.push(name);
          const m = new Batch();
          if (openModels.includes(name)) {
            const ring = b[6][0]!;
            m.anchor = b[1] / 10;
            const xs = ring.filter((_, i) => i % 2 === 0),
              zs = ring.filter((_, i) => i % 2);
            m.tower(
              (Math.max(...xs) + Math.min(...xs)) / 20,
              m.anchor,
              (Math.max(...zs) + Math.min(...zs)) / 20,
              3,
              0.5,
              name === 'scott' ? 61 : b[2] / 10,
              0x968876,
            );
          }
          return m.finish();
        }
      }),
  );
  if (signal.aborted) return;
  if (detail === 'skyline') {
    const packed = skyline(id, data, extras);
    self.postMessage(
      { id, serial, detail, skyline: packed, buffers: [], missing } satisfies Result,
      { transfer: [packed.plain.buffer, packed.facades.buffer] },
    );
    return;
  }
  const buffers = [geometry(data, detail), ...extras];
  const transfer = new Set(buffers.flatMap((b) => [b.positions.buffer, b.attributes.buffer]));
  if (data.grade) transfer.add(data.grade.nodes.buffer as ArrayBuffer);
  transfer.add(data.land.buffer as ArrayBuffer);
  self.postMessage({ id, serial, detail, data, buffers, missing } satisfies Result, {
    transfer: [...transfer],
  });
}
self.onmessage = ({ data: { id, serial, detail, cancel } }: MessageEvent<Request>) => {
  jobs.get(id)?.abort();
  if (cancel) return;
  const ctrl = new AbortController();
  jobs.set(id, ctrl);
  void load(id, serial, detail, ctrl.signal)
    .catch(() => {
      if (!ctrl.signal.aborted)
        self.postMessage({
          id,
          serial,
          detail,
          failed: true,
          buffers: [],
          missing: [],
        } satisfies Result);
    })
    .finally(() => {
      if (jobs.get(id) === ctrl) jobs.delete(id);
    });
};
