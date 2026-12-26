import { loadSections, nearbySections } from '#city/streetModel.ts';
import { city, streetGroup } from '#city/index.ts';
import {
  prepareLocal,
  landmarkNeeded,
  landmarkFallback,
  webBuilding,
  webGeometry,
} from '#city/rendering.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { origin, decode, type Street, type Tile } from '#city/data.ts';
import { skyline } from '#city/skyline.ts';
import { type Buffers } from '../../../../shared/geometry.ts';
import { frontageGroup, type Frontages } from '#city/frontages.ts';
import { bakes, fetchBake } from '../gpu/bakes.ts';

// Share the compact finish plans across near/skyline jobs. Never transfer
// the photographic register or refit the neighbourhood survey in the browser.
const districts = new Map<string, Promise<Record<number, Frontages>>>();
async function frontages(id: number, missing: string[]) {
  const name = bakes['district' + frontageGroup(id)];
  if (!name) return;
  const pending =
    districts.get(name) ??
    fetchBake(name, AbortSignal.timeout(15000)).then(
      (data) => JSON.parse(new TextDecoder().decode(data)) as Record<number, Frontages>,
    );
  districts.delete(name);
  districts.set(name, pending);
  if (districts.size > 4) districts.delete(districts.keys().next().value!);
  try {
    return (await pending)[id];
  } catch {
    if (districts.get(name) === pending) districts.delete(name);
    missing.push(name);
    return;
  }
}

const jobs = new Map<number, AbortController>();
export type DetailLevel = boolean | 'skyline';
export type Request = {
  id: number;
  serial: number;
  detail: DetailLevel;
  focus?: [number, number, number] | undefined;
  cancel?: boolean;
};
export type Result = {
  id: number;
  serial: number;
  detail: DetailLevel;
  data?: Tile;
  skyline?: ReturnType<typeof skyline>;
  buffers: Buffers[];
  focus?: [number, number, number] | undefined;
  missing: string[];
  failed?: boolean;
};

// Neighbouring jobs share a download. Cancelling one job must not cancel
// the other cells in the same 2.5 km square.
type Streets = Record<number, Street[]>;
const blocks = new Map<number, Promise<Streets>>();
async function compressed<T>(name: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(15000);
  const response = await fetch(city.webPath + name, {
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
  const key = streetGroup(id);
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

async function load(
  id: number,
  serial: number,
  detail: DetailLevel,
  signal: AbortSignal,
  focus?: [number, number, number],
) {
  const base = city.webPath;
  const data = await decode(
    await fetch(base + id + '.bin', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    }),
    id,
  );
  const missing: string[] = [];
  const finishes = frontages(id, missing);
  if (data.sections && focus && detail !== 'skyline') {
    const parts = nearbySections(data.sections, origin(id), ...focus);
    try {
      data.streetModel = await loadSections(
        parts,
        async (file) => {
          const res = await fetch(base + file, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
          });
          if (!res.ok) throw Error('Unavailable street section');
          return res.arrayBuffer();
        },
        data.power,
      );
    } catch {
      missing.push('street sections');
    }
  }
  if (detail !== 'skyline') await Promise.all([streets(id, data, missing), decks(data, missing)]);
  if (signal.aborted) return;
  if (detail !== 'skyline') await prepareLocal(id, data, signal, missing, compressed);
  if (signal.aborted) return;
  const extras = await Promise.all(
    data.b
      .filter((b, part) => landmarkNeeded(id, data, b, part))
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
          return landmarkFallback(b);
        }
      }),
  );
  const plans = await finishes;
  if (signal.aborted) return;
  if (detail === 'skyline') {
    const packed = skyline(id, data, extras, webBuilding(id), plans);
    self.postMessage(
      { id, serial, detail, skyline: packed, buffers: [], missing } satisfies Result,
      { transfer: [packed.plain.buffer, packed.facades.buffer] },
    );
    return;
  }
  const buffers = [...webGeometry(id, data, detail, plans), ...extras];
  const transfer = new Set(buffers.flatMap((b) => [b.positions.buffer, b.attributes.buffer]));
  if (data.grade) transfer.add(data.grade.nodes.buffer as ArrayBuffer);
  transfer.add(data.land.buffer as ArrayBuffer);
  self.postMessage({ id, serial, detail, data, buffers, missing, focus } satisfies Result, {
    transfer: [...transfer],
  });
}
self.onmessage = ({ data: { id, serial, detail, cancel, focus } }: MessageEvent<Request>) => {
  jobs.get(id)?.abort();
  if (cancel) return;
  const ctrl = new AbortController();
  jobs.set(id, ctrl);
  void load(id, serial, detail, ctrl.signal, focus)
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
