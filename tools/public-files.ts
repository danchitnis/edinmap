import { gunzipSync } from 'node:zlib';
import { layerNames, type Library } from '#city/publicData.ts';
import { validateWebManifest } from '#city/pipeline/manifest.ts';

export function publicFiles(manifest: Buffer, read: (name: string) => Buffer) {
  const files = validateWebManifest(JSON.parse(manifest.toString()));
  if (!files['layers.dat']) return;
  const library = JSON.parse(gunzipSync(read('layers.dat')).toString()) as Library;
  const names = layerNames(library);
  if (
    names.some((n) => !files[n]) ||
    names.length !==
      Object.keys(files).filter((n) => /^(layers|layer-\d+|departures-\d+|calendar)\.dat$/.test(n))
        .length
  )
    throw Error('Incomplete public data inventory');
  for (const row of library.layers) {
    const layer: unknown = JSON.parse(gunzipSync(read(row.file)).toString());
    if (!Array.isArray(layer) || layer.length !== row.count) throw Error('Incomplete ' + row.name);
  }
  return Object.fromEntries(names.map((n) => [n, files[n]!]));
}
