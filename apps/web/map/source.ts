import { BaseClient, BaseResponse, fromCustomClient } from 'geotiff';
import { rasterWindow, urlFor, widths, type Patch } from '#city/grid.ts';

class PartialResponse extends BaseResponse {
  private readonly bytes: ArrayBuffer;
  constructor(bytes: ArrayBuffer) {
    super();
    this.bytes = bytes;
  }
  override get status() {
    return 206;
  }
  // S3 exposes the body and status to browsers but not the Content-Range header.
  override getHeader() {
    return undefined;
  }
  override async getData() {
    return this.bytes;
  }
}

type Slice = {
  start: number;
  end: number;
  resolve: (value: ArrayBuffer) => void;
  reject: (reason: unknown) => void;
};

async function bytes(url: string, start: number, end: number) {
  const response = await fetch(url, {
    headers: { Range: 'bytes=' + start + '-' + end },
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(20000),
  });
  if (response.status !== 206) {
    await response.body?.cancel();
    throw new Error('Expected a partial raster response, got ' + response.status);
  }
  const data = await response.arrayBuffer();
  if (data.byteLength !== end - start + 1) throw new Error('Incomplete raster block');
  return data;
}

// GeoTIFF asks for individual compressed blocks. Combine adjacent blocks into one
// range per row, and share overlapping windows without cancelling a neighbour's read.
export class RangeClient extends BaseClient {
  private readonly header: Promise<ArrayBuffer>;
  private readonly blocks = new Map<string, Promise<ArrayBuffer>>();
  private pending: Slice[] = [];
  constructor(url: string) {
    super(url);
    // Read the directories once, then request any larger tables by range.
    this.header = bytes(url, 0, 32767);
  }
  override async request(options: RequestInit = {}) {
    const range = new Headers(options.headers).get('Range') ?? '';
    const match = /^bytes=(\d+)-(\d+)$/.exec(range);
    if (!match) throw new Error('Missing byte range');
    const start = Number(match[1]),
      end = Number(match[2]);
    if (end < 32768) return new PartialResponse((await this.header).slice(start, end + 1));
    const old = this.blocks.get(range);
    if (old) return new PartialResponse(await old);
    const block = new Promise<ArrayBuffer>((resolve, reject) => {
      if (!this.pending.length) setTimeout(() => this.flush(), 0);
      this.pending.push({ start, end, resolve, reject });
    });
    this.blocks.set(range, block);
    if (this.blocks.size > 24) this.blocks.delete(this.blocks.keys().next().value ?? '');
    return new PartialResponse(await block);
  }
  private flush() {
    const requested = this.pending.sort((a, b) => a.start - b.start);
    this.pending = [];
    let group: Slice[] = [];
    let end = -1;
    for (const slice of requested) {
      if (slice.start > end + 1 && group.length) {
        this.fetchGroup(group, end);
        group = [];
      }
      group.push(slice);
      end = slice.end;
    }
    this.fetchGroup(group, end);
  }
  private fetchGroup(group: Slice[], end: number) {
    const first = group[0];
    if (!first) return;
    const start = first.start;
    void bytes(this.url, start, end)
      .then((data) => {
        for (const part of group)
          part.resolve(data.slice(part.start - start, part.end - start + 1));
      })
      .catch((error: unknown) => {
        for (const part of group) part.reject(error);
      });
  }
}

const files = new Map<string, ReturnType<typeof fromCustomClient>>();
function open(url: string) {
  const existing = files.get(url);
  if (existing) return existing;
  const file = fromCustomClient(new RangeClient(url), { allowFullFile: false });
  files.set(url, file);
  void file.catch(() => files.delete(url));
  return file;
}

export async function readPatch(p: Patch, signal?: AbortSignal) {
  const url = urlFor(p);
  const index = 5 - p.depth;
  const { left, top, right, bottom } = rasterWindow(p);
  const file = await open(url);
  try {
    const image = await file.getImage(index);
    if (image.getWidth() !== widths[index] || image.getHeight() !== widths[index]) {
      throw new Error('Unexpected LiDAR dimensions');
    }
    signal?.throwIfAborted();
    const values = await image.readRasters({
      window: [left, top, right, bottom],
      samples: [0],
      interleave: true,
    });
    signal?.throwIfAborted();
    if (!(values instanceof Float32Array)) throw new Error('Expected float elevations');
    const missing = image.getGDALNoData() ?? -9999;
    for (let i = 0; i < values.length; i++) {
      const h = values[i];
      if (!Number.isFinite(h) || h === missing) values[i] = -9999;
    }
    return values;
  } catch (error) {
    if (!signal?.aborted) files.delete(url);
    throw error;
  }
}
