// Offline overview and street-level railway geometry. The map is independent
// of the 3D tile streamer so jumping across the city never waits on terrain.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createCanvas } from '@napi-rs/canvas';
import { openingView } from '#city/view.ts';
import { city } from '#city/index.ts';
import { indexTracks, track } from '#city/track.ts';
import { crossings, rail } from '#city/forth.ts';
import { Batch } from '../shared/geometry.ts';
import { vertices } from '../shared/vertices.ts';

const digest = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const word = (n: number) => {
  const v = Buffer.alloc(4);
  v.writeUInt32LE(n);
  return v;
};
export function buildNavigation(folder: string) {
  const read = (file: string) => readFileSync(join('public', city.webPath, file));
  const write = (file: string, b: Buffer) => {
    writeFileSync(join(folder, file), b, { flag: 'wx' });
    return digest(b);
  };
  const { grid } = city;
  const source = read('tracks.dat');
  const paths = JSON.parse(gunzipSync(source).toString()) as number[][];
  const cells = indexTracks(paths);
  const rails = [Buffer.from('RLY1')];
  const railLines: number[] = [];
  for (let id = 0; id < grid.count; id++) {
    const batch = new Batch();
    batch.followElevation = true;
    for (const { a, b, start, bridge } of cells.get(id) ?? []) {
      track(batch, a, b, start, true, bridge);
      railLines.push(a[0], a[2], b[0], b[2]);
    }
    const mesh = vertices(batch.finish());
    const bytes = mesh.length ? gzipSync(mesh, { level: 2 }) : Buffer.alloc(0);
    rails.push(word(bytes.length), bytes);
  }
  const segments = paths.reduce((sum, line) => sum + (line.length - 4) / 3, 0);
  if (railLines.length !== segments * 4) throw Error('Missing railway segments');
  const railwayHash = write('rails.bin', Buffer.concat(rails));
  const { labels, roads } = navigationSource();
  if (roads.length !== 7 || !labels.length) throw Error('Incomplete map');
  // A coarse sample of the same DTM lets panning, search and pointer
  // picking work immediately, even across unloaded full-detail cells.
  const n = 50,
    heights = Buffer.alloc(2 * n * n * grid.count);
  const size = grid.span * 2;
  for (let id = 0; id < grid.count; id++) {
    const raw = gunzipSync(readFileSync(join(folder, id + '.tile')));
    const start = 8 + raw.readUInt32LE(4);
    for (let j = 0; j < n; j++) {
      let h = 0,
        prev = 0;
      const row = start + 2 * size * Math.floor(((j + 0.5) * size) / n);
      for (let i = 0; i < n; i++) {
        const col = Math.floor(((i + 0.5) * size) / n);
        while (prev <= col) h = (h + raw.readUInt16LE(row + 2 * prev++)) & 65535;
        const x = (id % grid.cols) * n + i,
          z = Math.floor(id / grid.cols) * n + j;
        heights.writeUInt16LE(h, 2 * (x + z * grid.cols * n));
      }
    }
  }
  // Keep major roads and railways readable beyond the near texture radius.
  const width = (grid.span * grid.cols) / 5,
    height = (grid.span * grid.rows + city.northExtension) / 5;
  const canvas = createCanvas(width, height),
    ctx = canvas.getContext('2d');
  ctx.setTransform(0.2, 0, 0, 0.2, -grid.west / 5, -city.top / 5);
  ctx.lineCap = 'round';
  const lines = roads.map((r) => r.map((n) => n / 10));
  for (const axis of crossings) {
    const a = axis.point(0, 0),
      b = axis.point(axis.length, 0);
    (axis === rail ? railLines : lines[0]!).push(a[0], a[2], b[0], b[2]);
  }
  function stroke(coords: number[], w: number, color: string) {
    ctx.beginPath();
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    for (let j = 0; j < coords.length; j += 4) {
      ctx.moveTo(coords[j]!, coords[j + 1]!);
      ctx.lineTo(coords[j + 2]!, coords[j + 3]!);
    }
    ctx.stroke();
  }
  stroke(railLines, 5, '#ff0000');
  for (let i = 5; i >= 0; i--) stroke(lines[i]!, [12, 10, 8, 7, 5, 3][i]!, '#00ff00');
  const rgba = ctx.getImageData(0, 0, width, height).data;
  const network = Buffer.alloc(width * height);
  for (let i = 0; i < network.length; i++) {
    const red = rgba[i * 4]! > rgba[i * 4 + 1]!;
    network[i] = (rgba[i * 4 + 3]! >> 4) << (red ? 4 : 0);
  }
  const names = Buffer.from(JSON.stringify({ labels, opening: openingView }));
  const map = write(
    'map.bin',
    gzipSync(
      Buffer.concat([Buffer.from('MAP2'), word(names.length), names, word(n), heights, network]),
      { level: 3 },
    ),
  );
  return {
    map,
    rails: railwayHash,
    source: digest(source),
    sections: paths.length,
    segments,
    labels: labels.length,
  };
}

// Prepare the search and road vectors on the machine holding the verified OSM
// extract. A separate compiler can use the result without Python or raw OSM.
const navigationScript = fileURLToPath(import.meta.resolve('#city/pipeline/navigation.py'));
function inputHashes() {
  return {
    sources: digest(readFileSync(join('public', city.webPath, 'sources.json'))),
    algorithm: digest(readFileSync(navigationScript)),
  };
}
function extract() {
  const python =
    process.env.CITY_PYTHON ?? join(process.env.CITY_CACHE ?? '.city-cache', 'venv/bin/python');
  return execFileSync(python, [navigationScript], { maxBuffer: 64 << 20 });
}
export function navigationSource() {
  const folder = process.env.CITY_NAVIGATION;
  let bytes: Buffer;
  if (folder) {
    const recorded = JSON.parse(readFileSync(join(folder, 'inputs.json'), 'utf8')) as {
      sources: string;
      algorithm: string;
      data: string;
    };
    const inputs = inputHashes();
    bytes = readFileSync(join(folder, 'roads.json'));
    if (
      recorded.sources !== inputs.sources ||
      recorded.algorithm !== inputs.algorithm ||
      recorded.data !== digest(bytes)
    )
      throw Error('Navigation source mismatch');
  } else bytes = extract();
  return JSON.parse(bytes.toString()) as {
    labels: [number, string, number, number][];
    roads: number[][];
  };
}
if (import.meta.main) {
  const folder = process.argv[2];
  if (!folder) throw Error('Pass an empty folder for prepared navigation inputs');
  const data = extract();
  writeFileSync(join(folder, 'roads.json'), data, { flag: 'wx' });
  writeFileSync(
    join(folder, 'inputs.json'),
    JSON.stringify({ ...inputHashes(), data: digest(data) }),
    { flag: 'wx' },
  );
}
