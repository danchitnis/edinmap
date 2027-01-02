import {
  attachStreets,
  type StreetGroup,
  loadSections,
  nearbySections,
} from '#city/streetModel.ts';
import { city, streetGroup } from '#city/index.ts';
import {
  prepareLocal,
  landmarkNeeded,
  landmarkFallback,
  webBuilding,
  webGeometry,
} from '#city/rendering.ts';
import { spanIndex, fitSpans, type Span } from '#city/spans.ts';
import { origin, decode, type Tile } from '#city/data.ts';
import { skyline } from '#city/skyline.ts';
import { triangleBounds } from './ranges.ts';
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
  source?: Blob | undefined;
  cancel?: boolean;
};
export type Result = {
  id: number;
  serial: number;
} & (
  | { failed: true; detail: DetailLevel }
  | ({
      failed?: false;
      source: Blob;
      missing: string[];
    } & (
      | { detail: 'skyline'; skyline: ReturnType<typeof skyline> }
      | {
          detail: boolean;
          data: Tile;
          buffers: (Buffers & { ranges: Float32Array })[];
          focus?: [number, number, number] | undefined;
        }
    ))
);

// Neighbouring jobs share a download. Cancelling one job must not cancel
// the other cells in the same 2.5 km square.

const blocks = new Map<number, Promise<StreetGroup>>();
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
    fitSpans(data.d, await pending, data.w, data.grade?.street);
  } catch {
    if (pending === spans) spans = undefined;
    missing.push('spans.dat');
  }
}

async function streets(id: number, data: Tile, missing: string[], near: boolean) {
  const key = streetGroup(id);
  const file = 'streets-' + key + '.dat';
  const promise = blocks.get(key) ?? compressed<StreetGroup>(file);
  blocks.delete(key);
  blocks.set(key, promise);
  if (blocks.size > 6) blocks.delete(blocks.keys().next().value!);
  try {
    const group = await promise;
    // Keep detailed fixtures on the same streaming budget as the pavement.
    attachStreets(
      data,
      id,
      near || !group.fixtures ? group : { [id]: group[id] ?? [], fixtures: {} },
    );
  } catch {
    // Never fall back to obsolete observations from a partial section load.
    attachStreets(data, id, { fixtures: {} });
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
  source?: Blob,
) {
  const base = city.webPath;
  // A skyline cell already has the compressed survey needed for collisions.
  // Decode a fresh copy because geometry preparation mutates the tile and
  // posting the result transfers its land and grade buffers.
  if (!source) {
    const response = await fetch(base + id + '.bin', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    });
    if (!response.ok) throw Error('HTTP ' + response.status + ' for ' + base + id + '.bin');
    source = await response.blob();
  }
  if (signal.aborted) return;
  const data = await decode(new Response(source), id);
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
  if (detail !== 'skyline')
    await Promise.all([streets(id, data, missing, !!focus), decks(data, missing)]);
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
  if (missing.length) console.warn('City detail unavailable', id, missing.join(', '));
  if (detail === 'skyline') {
    const packed = skyline(id, data, extras, webBuilding(id, false), plans);
    self.postMessage({ id, serial, detail, source, skyline: packed, missing } satisfies Result, {
      transfer: [packed.plain.buffer, packed.facades.buffer],
    });
    return;
  }
  const buffers = [...webGeometry(id, data, detail, plans), ...extras].map((b) => ({
    ...b,
    ranges: triangleBounds(b.positions),
  }));
  const transfer = new Set(
    buffers.flatMap((b) => [b.positions.buffer, b.attributes.buffer, b.ranges.buffer]),
  );
  if (data.grade) transfer.add(data.grade.nodes.buffer as ArrayBuffer);
  transfer.add(data.land.buffer as ArrayBuffer);
  self.postMessage({ id, serial, detail, source, data, buffers, missing, focus } satisfies Result, {
    transfer: [...transfer],
  });
}
self.onmessage = ({
  data: { id, serial, detail, cancel, focus, source },
}: MessageEvent<Request>) => {
  jobs.get(id)?.abort();
  if (cancel) return;
  const ctrl = new AbortController();
  jobs.set(id, ctrl);
  void load(id, serial, detail, ctrl.signal, focus, source)
    .catch((error: unknown) => {
      if (ctrl.signal.aborted) return;
      console.warn('City tile unavailable', id, detail, error);
      self.postMessage({
        id,
        serial,
        detail,
        failed: true,
      } satisfies Result);
    })
    .finally(() => {
      if (jobs.get(id) === ctrl) jobs.delete(id);
    });
};
