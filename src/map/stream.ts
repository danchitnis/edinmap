import { Box3, Frustum, Matrix4, Vector3, type PerspectiveCamera, type Scene } from 'three';
import { PageCache } from './cache.ts';
import {
  bounds,
  children,
  key,
  rasterWindow,
  roots,
  type Layer,
  type Patch,
  type Result,
} from './grid.ts';
import { pivot, surface } from './terrain.ts';

type Surface = ReturnType<typeof surface>;
type Task = { patch: Patch; priority: number };
type Status = { loading: boolean; failed: boolean; visible: boolean; depth: number };
const maxRequests = 4;
const limit = 192;

export function createStream(scene: Scene, refresh: () => void, status: (state: Status) => void) {
  const worker = new Worker(new URL('./stream.worker.ts', import.meta.url), { type: 'module' });
  const cache = new PageCache<Surface>(limit);
  const active = new Map<string, Patch>();
  const failed = new Set<string>();
  const pinned = new Set<string>();
  const shown = new Set<Surface>();
  const frustum = new Frustum();
  const box = new Box3();
  const matrix = new Matrix4();
  const waiting: Task[] = [];
  let fault = false;

  worker.onmessage = ({ data }: MessageEvent<Result>) => {
    const id = key(data.patch);
    active.delete(id);
    if ('error' in data) {
      if (data.error !== 'cancelled') {
        failed.add(id);
        console.warn('LiDAR block unavailable', id, data.error);
      }
    } else {
      const item = surface(data);
      scene.add(item.mesh);
      cache.set(id, item);
    }
    refresh();
  };
  worker.onerror = () => {
    fault = true;
    refresh();
  };

  function sample(layer: Layer, x: number, z: number, minDepth = 0) {
    const east = x + 12500;
    const south = z + 7500;
    if (east < 0 || south < 0 || east >= 25000 || south >= 15000) return;
    const tile = Math.floor(south / 5000) * 5 + Math.floor(east / 5000);
    for (let depth = 5; depth >= minDepth; depth--) {
      const size = 5000 / 2 ** depth;
      const p = {
        layer,
        tile,
        depth,
        col: Math.floor((east % 5000) / size),
        row: Math.floor((south % 5000) / size),
      };
      const item = cache.get(key(p));
      if (!item) continue;
      const { u, v, span, right, left } = rasterWindow(p);
      const col = Math.floor(u + ((east % size) / size) * span);
      const row = Math.floor(v + ((south % size) / size) * span);
      const value = item.samples[row * (right - left) + col];
      return value === -9999 ? undefined : value;
    }
    return;
  }

  // Interpolate between DTM cell centres, including across patch and source boundaries.
  // A 10 m reading must never silently use a resampled overview or cross a survey gap.
  function precise(x: number, z: number) {
    const left = Math.floor(x * 2 - 0.5) * 0.5 + 0.25;
    const top = Math.floor(z * 2 - 0.5) * 0.5 + 0.25;
    let value = 0;
    for (const px of [left, left + 0.5])
      for (const pz of [top, top + 0.5]) {
        const weight = (1 - 2 * Math.abs(px - x)) * (1 - 2 * Math.abs(pz - z));
        if (weight <= 0) continue;
        const h = sample('dtm', px, pz, 5);
        if (h === undefined) return;
        value += h * weight;
      }
    return value;
  }

  function update(
    layer: Layer,
    camera: PerspectiveCamera,
    height: number,
    moving: boolean,
    target: Vector3,
  ) {
    const radius = camera.position.distanceTo(target);
    const close = radius < 240;
    const focal = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    frustum.setFromProjectionMatrix(
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const item of shown) {
      item.mesh.visible = false;
      item.ground.value = item.texture;
    }
    shown.clear();
    pinned.clear();
    waiting.length = 0;
    let depth = 0;
    let hasFailure = false;
    const queue = (p: Patch, priority: number) => {
      const id = key(p);
      pinned.add(id);
      if (failed.has(id)) hasFailure = true;
      else if (!cache.has(id) && !active.has(id)) waiting.push({ patch: p, priority });
    };

    function visible(p: Patch, parent?: Surface) {
      const { x, z, size } = bounds(p);
      if (close) {
        const margin = Math.max(25, radius * Math.max(1.05, camera.aspect * 0.6));
        return (
          x < target.x + margin &&
          z < target.z + margin &&
          x + size > target.x - margin &&
          z + size > target.z - margin
        );
      }
      // A conservative envelope covers every slider position without new requests.
      const low = (parent?.low ?? 0) - 12;
      const high = (parent?.high ?? 500) + 12;
      box.min.set(x, Math.min(-20, low, 10 * low - 9 * pivot.value), z);
      box.max.set(x + size, Math.max(high, 10 * high - 9 * pivot.value), z + size);
      return frustum.intersectsBox(box);
    }

    function visit(p: Patch) {
      const id = key(p);
      const item = cache.get(id);
      if (!item) return;
      const { x, z, size } = bounds(p);
      const distance = new Vector3(x + size / 2, pivot.value, z + size / 2).distanceTo(
        camera.position,
      );
      const pixels = (size * focal) / Math.max(distance, 1);
      const near = box
        .set(new Vector3(x, pivot.value, z), new Vector3(x + size, pivot.value, z + size))
        .distanceToPoint(camera.position);
      const projected = (size * focal) / Math.max(near, 1);
      if ((close || projected > 740) && p.depth < 5 && pinned.size < 100 && item.low <= item.high) {
        // Skip an intermediate grid on large zooms, retaining the parent until ready.
        const candidates =
          (close || projected > 2400) && p.depth < 4 ? children(p).flatMap(children) : children(p);
        const next = candidates.filter((child) => visible(child, item));
        for (const child of next) queue(child, 10 + p.depth + distance / 100000);
        if (next.length && next.every((child) => cache.has(key(child)))) {
          next.forEach(visit);
          return;
        }
      }
      const fine = p.depth === 5 || (!moving && pixels > 200);
      if (layer === 'dsm') {
        const raised: Patch = { ...p, layer: 'dsm' };
        queue(raised, 20 + distance / 100000);
        const objects = cache.get(key(raised));
        if (objects) {
          objects.ground.value = item.texture;
          objects.setDetail(fine);
          objects.mesh.visible = true;
          shown.add(objects);
        }
      }
      shown.add(item);
      item.setDetail(fine);
      item.mesh.visible = true;
      depth = Math.max(depth, p.depth);
    }

    // Keep both overviews ready after the first visit to each layer.
    for (const p of roots('dsm')) {
      if (cache.has(key(p))) pinned.add(key(p));
    }
    for (const p of roots('dtm')) {
      const { x, z, size } = bounds(p);
      if (!visible(p) && !cache.has(key(p))) continue;
      queue(p, Math.hypot(x + size / 2, z + size / 2) / 5000);
      if (visible(p)) visit(p);
    }
    for (const [id, patch] of active) {
      if (!pinned.has(id)) worker.postMessage({ patch, cancel: true });
    }
    waiting.sort((a, b) => a.priority - b.priority);
    for (const task of waiting) {
      if (active.size >= maxRequests || fault) break;
      if (moving && task.patch.depth > 0) break;
      active.set(key(task.patch), task.patch);
      worker.postMessage({ patch: task.patch });
    }
    cache.trim(pinned);
    status({
      loading: active.size > 0 || waiting.length > 0,
      failed: fault || hasFailure,
      visible: shown.size > 0,
      depth,
    });
  }
  function retry() {
    if (fault) {
      location.reload();
      return;
    }
    failed.clear();
    refresh();
  }
  return { update, retry, sample, precise };
}
