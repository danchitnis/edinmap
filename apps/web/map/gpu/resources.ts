import { DataTexture, FloatType, type Texture } from 'three';
import { TerrainPatch } from '../terrain.ts';
import { cityMask, landCover, overview, overviewReady, streetMap, photo } from '../terrainState.ts';
import { streetCover } from '../city/streetCover.ts';
import { surfaceUniforms } from '../city/surfaces.ts';
import { hydro } from '../hydro.ts';
import { mosaicUniforms } from '../vhr.ts';

export function uploadBuffer(
  device: GPUDevice,
  a: ArrayBufferView,
  usage: number = GPUBufferUsage.VERTEX,
) {
  const result = device.createBuffer({
    size: Math.ceil(a.byteLength / 4) * 4,
    usage,
    mappedAtCreation: true,
  });
  new Uint8Array(result.getMappedRange()).set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
  result.unmap();
  return result;
}

// Bindings 6–13 follow the two street plans at 3 and 4.
export const maps = () => [
  surfaceUniforms.plan.value,
  surfaceUniforms.nearPlan.value,
  hydro.value,
  cityMask.value,
  landCover.value,
  overviewReady.value ? overview.value : null,
  streetCover.value,
  streetMap.value,
  photo.value,
  mosaicUniforms.mosaic.value,
];

export function resources(device: GPUDevice, patchLayout: GPUBindGroupLayout) {
  const releases = new Set<() => void>();
  let bytes = 0;
  const empty = device
    .createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING })
    .createView();
  function allocate(source: Texture, width: number, height: number) {
    const raster = source instanceof DataTexture;
    const format = raster ? (source.type === FloatType ? 'r32float' : 'r8unorm') : 'rgba8unorm';
    const texture = device.createTexture({
      size: [width, height],
      format,
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST |
        (raster ? 0 : GPUTextureUsage.RENDER_ATTACHMENT),
    });
    const size = width * height * (format === 'r8unorm' ? 1 : 4);
    bytes += size;
    function dispose() {
      source.removeEventListener('dispose', dispose);
      releases.delete(dispose);
      images.delete(source);
      texture.destroy();
      bytes -= size;
    }
    releases.add(dispose);
    source.addEventListener('dispose', dispose);
    return { dispose, texture, view: texture.createView(), version: -1 };
  }
  const images = new Map<Texture, ReturnType<typeof allocate>>();
  function image(source: Texture | null) {
    if (!source) return empty;
    const pixels = source.image as HTMLCanvasElement | HTMLImageElement | ImageBitmap;
    const { width, height } = pixels;
    let item = images.get(source);
    if (!item || item.texture.width !== width || item.texture.height !== height) {
      item?.dispose();
      item = allocate(source, width, height);
      images.set(source, item);
    }
    if (item.version !== source.version) {
      const texture = item.texture;
      if (source instanceof DataTexture) {
        const data = source.image.data as Uint8Array<ArrayBuffer> | Float32Array<ArrayBuffer>;
        device.queue.writeTexture(
          { texture },
          data,
          { bytesPerRow: width * data.BYTES_PER_ELEMENT },
          [width, height],
        );
      } else
        device.queue.copyExternalImageToTexture({ source: pixels }, { texture }, [width, height]);
      item.version = source.version;
    }
    return item.view;
  }
  const patches = new WeakMap<
    TerrainPatch,
    { window: GPUBuffer; group?: GPUBindGroup; top?: GPUTextureView; base?: GPUTextureView }
  >();
  function patch(tile: TerrainPatch) {
    let entry = patches.get(tile);
    if (!entry) {
      const window = uploadBuffer(device, tile.window, GPUBufferUsage.UNIFORM);
      entry = { window };
      patches.set(tile, entry);
      function dispose() {
        tile.removeEventListener('dispose', dispose);
        releases.delete(dispose);
        patches.delete(tile);
        window.destroy();
      }
      tile.addEventListener('dispose', dispose);
      releases.add(dispose);
    }
    const top = image(tile.heights.value),
      base = image(tile.ground.value);
    if (!entry.group || entry.top !== top || entry.base !== base) {
      entry.top = top;
      entry.base = base;
      entry.group = device.createBindGroup({
        layout: patchLayout,
        entries: [
          { binding: 0, resource: { buffer: entry.window } },
          { binding: 1, resource: top },
          { binding: 2, resource: base },
        ],
      });
    }
    return entry.group;
  }
  return {
    patch,
    image,
    bytes: () => bytes,
    dispose() {
      for (const release of releases) release();
    },
  };
}
