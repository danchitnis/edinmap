import {
  Box3,
  type BufferGeometry,
  type Frustum,
  type InterleavedBufferAttribute,
  type Mesh,
  type Vector3,
} from 'three';
import type { Tile } from '#city/data.ts';
import { bakes, fetchBake } from './bakes.ts';
import { placements, crown } from './placements.ts';
import { uploadBuffer } from './resources.ts';

const layers = 28;
const smallBytes = (4 * layers * (256 * 256 * 4 - 1)) / 3;
function sections(bytes: ArrayBuffer) {
  const data = new DataView(bytes);
  if (data.getUint32(smallBytes) !== 0x4b495431) throw Error('Invalid KIT1');
  const models = [];
  let i = smallBytes + 4;
  while (i < bytes.byteLength) {
    const size = data.getUint32(i, true);
    i += 4;
    if (!size || size % 72 || i + size > bytes.byteLength) throw Error('Invalid building profile');
    models.push(new Uint8Array(bytes, i, size));
    i += size;
  }
  if (models.length !== 6) throw Error('Missing building profiles');
  return models;
}

// A cell can contain several widely separated sites. Cull each model
// independently using the bounds computed before gzip compression.
function landmarks(data: ArrayBuffer) {
  const view = new DataView(data);
  const result = [];
  let i = 0;
  while (i < data.byteLength) {
    const count = view.getUint32(i, true);
    const box = new Box3();
    const bounds = new Float32Array(data, i + 4, 6);
    box.min.fromArray(bounds);
    box.max.fromArray(bounds, 3);
    i += 28;
    if (!count || count % 3 || i + count * 16 > data.byteLength) throw Error('Invalid landmark');
    result.push({ box, vertices: new Uint8Array(data, i, count * 16) });
    i += count * 16;
  }
  return result;
}

export function blender(device: GPUDevice, refresh: () => void) {
  const sampler = device.createSampler({
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  });
  function texture(side: number) {
    return device.createTexture({
      label: 'Blender materials',
      size: [side, side, layers],
      mipLevelCount: 1 + Math.log2(side),
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC,
    });
  }
  const empty = texture(1),
    fallback = empty.createView({ dimension: '2d-array' });
  const models: GPUBuffer[] = [],
    sites = new Map<number, { box: Box3; buffer: GPUBuffer }[]>();
  const emptyCells = new WeakSet<BufferGeometry>();
  const batches = new Map<
    BufferGeometry,
    { buffer: GPUBuffer; groups: ReturnType<typeof placements>['groups'] }
  >();
  const pending = new Map<string, AbortController>();
  let base: GPUTexture | undefined,
    fine: GPUTexture | undefined,
    baseView: GPUTextureView | undefined,
    fineView: GPUTextureView | undefined;
  let bytes = 0;
  function load(key: string, accept: (data: ArrayBuffer) => void) {
    const name = bakes[key];
    if (!name || pending.has(key)) return;
    const ctrl = new AbortController();
    pending.set(key, ctrl);
    void fetchBake(name, ctrl.signal)
      .then((data) => {
        if (ctrl.signal.aborted) return;
        accept(data);
        refresh();
      })
      .catch(() => {
        if (!ctrl.signal.aborted) console.warn('Blender detail unavailable', key);
      });
  }
  function small(data: ArrayBuffer) {
    const kit = sections(data);
    const tex = texture(256);
    let offset = 0;
    for (let side = 256, mipLevel = 0; side >= 1; side /= 2, mipLevel++) {
      device.queue.writeTexture(
        { texture: tex, mipLevel },
        data,
        { offset, bytesPerRow: side * 4, rowsPerImage: side },
        [side, side, layers],
      );
      offset += side * side * 4 * layers;
    }
    for (const model of [...kit, crown(false), crown(true)]) {
      models.push(uploadBuffer(device, model));
      bytes += model.byteLength;
    }
    base = tex;
    baseView = tex.createView({ dimension: '2d-array' });
  }
  function large(data: ArrayBuffer) {
    if (!base || data.byteLength !== 512 * 512 * 4 * layers) throw Error('Invalid texture size');
    const tex = texture(512);
    device.queue.writeTexture({ texture: tex }, data, { bytesPerRow: 2048, rowsPerImage: 512 }, [
      512,
      512,
      layers,
    ]);
    const encoder = device.createCommandEncoder();
    for (let side = 256, mipLevel = 0; side >= 1; side /= 2, mipLevel++)
      encoder.copyTextureToTexture(
        { texture: base, mipLevel },
        { texture: tex, mipLevel: mipLevel + 1 },
        [side, side, layers],
      );
    device.queue.submit([encoder.finish()]);
    fine = tex;
    fineView = tex.createView({ dimension: '2d-array' });
  }
  function release(g: BufferGeometry) {
    const batch = batches.get(g);
    if (!batch) return;
    batch.buffer.destroy();
    bytes -= batch.buffer.size;
    batches.delete(g);
  }
  function reset() {
    for (const ctrl of pending.values()) ctrl.abort();
    pending.clear();
    for (const buffer of models) buffer.destroy();
    models.length = 0;
    for (const list of sites.values()) for (const { buffer } of list) buffer.destroy();
    sites.clear();
    for (const g of batches.keys()) release(g);
    bytes = 0;
    base?.destroy();
    fine?.destroy();
    base = fine = baseView = fineView = undefined;
  }
  return {
    sampler,
    release,
    bytes: () => bytes,
    textures: () =>
      layers * 4 + (base ? smallBytes : 0) + (fine ? smallBytes + 512 * 512 * layers * 4 : 0),
    dispose() {
      reset();
      empty.destroy();
    },
    update(level: number, requested: number) {
      if (requested < 2 && pending.size) reset();
      if (requested < 3 && pending.has('fine')) {
        pending.get('fine')!.abort();
        pending.delete('fine');
        fine?.destroy();
        fine = fineView = undefined;
      }
      if (level < 2) return fallback;
      if (!base) load('base', small);
      else if (level >= 3 && !fine) load('fine', large);
      return (level >= 3 ? fineView : undefined) ?? baseView ?? fallback;
    },
    draw(
      pass: GPURenderPassEncoder,
      visible: Mesh[],
      frustum: Frustum,
      eye: Vector3,
      level: number,
      leaves: number,
      trim: GPURenderPipeline,
      site: GPURenderPipeline,
    ) {
      if (level < 2) return;
      for (const m of visible) {
        const g = m.geometry;
        const id = g.userData.cityCell as number | undefined;
        if (id === undefined) continue;
        const landmark = sites.get(id);
        if (landmark) {
          for (const { box, buffer } of landmark)
            if (frustum.intersectsBox(box)) {
              pass.setPipeline(site);
              pass.setVertexBuffer(0, buffer);
              pass.draw(buffer.size / 16);
            }
        } else if (bakes[id])
          load(String(id), (data) => {
            sites.set(
              id,
              landmarks(data).map(({ box, vertices }) => {
                bytes += vertices.byteLength;
                return { box, buffer: uploadBuffer(device, vertices) };
              }),
            );
          });
        if (!base || emptyCells.has(g)) continue;
        let batch = batches.get(g);
        if (!batch) {
          const attrs = g.getAttribute('params') as InterleavedBufferAttribute;
          const { groups, data } = placements(
            g.getAttribute('position').array,
            attrs.data.array,
            g.userData.trees as Tile['t'],
          );
          if (!groups.length) {
            emptyCells.add(g);
            continue;
          }
          const buffer = uploadBuffer(device, data);
          batch = { buffer, groups };
          bytes += buffer.size;
          batches.set(g, batch);
        }
        let bound = false;
        for (const { x, z, slot, first, count } of batch.groups) {
          const tree = slot >= 6;
          if (tree && leaves < 2) continue;
          const range = tree ? (level === 2 ? 117 : 165) : level === 2 ? 78 : 135;
          if ((x - eye.x) ** 2 + (z - eye.z) ** 2 > (range + 68 + (tree ? 45 : 64)) ** 2) continue;
          if (!bound) {
            pass.setPipeline(trim);
            pass.setVertexBuffer(1, batch.buffer);
            bound = true;
          }
          const model = models[slot]!;
          pass.setVertexBuffer(0, model);
          pass.draw(model.size / 24, count, 0, first);
        }
      }
    },
  };
}
