import { city } from '#city/index.ts';
import { DataTexture, RedFormat } from 'three';
export async function networkFile(name: 'water' | 'tracks') {
  const response = await fetch(city.webPath + name + '.dat');
  if (!response.ok || !response.body) throw Error(name + ' unavailable');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip')));
}

export const width = (city.east - city.grid.west) / 4,
  height = (city.south - city.top) / 4;
export const hydro = { value: new DataTexture(new Uint8Array(1), 1, 1, RedFormat) };
hydro.value.needsUpdate = true;
export function waterSample(x: number, z: number) {
  const col = Math.floor((x - city.grid.west) / 4),
    row = Math.floor((z - city.top) / 4);
  if (col < 0 || col >= width || row < 0 || row >= height) return 0;
  return hydro.value.image.data?.[row * width + col] ?? 0;
}

export function offshore(x: number, z: number) {
  return waterSample(x, z) >= 208;
}
