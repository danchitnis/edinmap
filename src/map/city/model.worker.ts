import { decode, type Tile } from './data.ts';
import { geometry, openModels } from './mesh.ts';
import { Batch, type Buffers } from './geometry.ts';

const jobs = new Map<number, AbortController>();
export type Request = { id: number; serial: number; detail: boolean; cancel?: boolean };
export type Result = {
  id: number;
  serial: number;
  detail: boolean;
  data?: Tile;
  buffers: Buffers[];
  missing: string[];
  failed?: boolean;
};

async function load(id: number, serial: number, detail: boolean, signal: AbortSignal) {
  const base = '/city/v1/';
  const data = await decode(
    await fetch(base + id + '.bin', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    }),
  );
  const missing: string[] = [];
  const extras = await Promise.all(
    data.b
      .filter((b) => b[5])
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
  const buffers = [geometry(data, detail), ...extras];
  const transfer = new Set(buffers.flatMap((b) => [b.positions.buffer, b.attributes.buffer]));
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
