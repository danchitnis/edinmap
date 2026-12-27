import { Box3, Frustum, Matrix4, Vector3, type PerspectiveCamera, type Scene } from 'three';
import type { Grades } from '#city/grades.ts';
import { walkingView } from './city/visibility.ts';
import { PageCache } from '../../../shared/cache.ts';
import {
  bounds,
  children,
  key,
  patchAt,
  rasterWindow,
  roots,
  type Layer,
  type Patch,
  type Result,
} from '#city/grid.ts';
import { interpolate } from './slope.ts';
import { terrainSegments, coveredByCity } from './terrainDetail.ts';
import { cityMask, natural, pivot, surface, walking } from './terrain.ts';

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

  function readCell(item: Surface, p: Patch, x: number, z: number, display = false) {
    const { u, v, span, right, left } = rasterWindow(p);
    const area = bounds(p);
    const col = Math.floor(u + ((x - area.x) / area.size) * span);
    const row = Math.floor(v + ((z - area.z) / area.size) * span);
    const value = (display ? item.display : item.samples)[row * (right - left) + col];
    return value === -9999 ? undefined : value;
  }

  function groundCell(x: number, z: number, depth: number) {
    const p = patchAt('dtm', x, z, depth);
    if (!p) return;
    const item = cache.get(key(p));
    return item && readCell(item, p, x, z);
  }

  function displayedCell(x: number, z: number, depth: number) {
    const p = patchAt('dtm', x, z, depth);
    if (!p) return;
    const item = cache.get(key(p));
    return item && readCell(item, p, x, z, true);
  }

  // A native patch fetched just for measurement must not shift the camera
  // or change where a subsequent click intersects the displayed terrain.
  function ground(x: number, z: number) {
    for (let depth = 5; depth >= 0; depth--) {
      const p = patchAt('dtm', x, z, depth);
      if (!p) return;
      const item = cache.get(key(p));
      // Keep the whole streamed neighbourhood available for collision and picking,
      // including ground behind the camera when reversing.
      if (!item || !shown.has(item)) continue;
      return interpolate(x, z, depth, displayedCell) ?? readCell(item, p, x, z, true);
    }
    return;
  }

  function update(
    layer: Layer,
    camera: PerspectiveCamera,
    height: number,
    moving: boolean,
    target: Vector3,
    measurement: readonly Patch[],
    grades: { cells: Grades; revision: number },
    lens?: ReturnType<typeof walkingView>,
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
      if (pinned.has(id)) return;
      pinned.add(id);
      if (failed.has(id)) hasFailure = true;
      else if (!cache.has(id) && !active.has(id)) waiting.push({ patch: p, priority });
    };

    const inSight = lens ?? (walking.value && close ? walkingView(camera) : undefined);
    function visible(p: Patch, parent?: Surface) {
      const { x, z, size } = bounds(p);
      if (lens) return lens(x, z, size);
      if (
        walking.value &&
        x < target.x + 110 &&
        z < target.z + 110 &&
        x + size > target.x - 110 &&
        z + size > target.z - 110
      )
        return true;
      if (inSight?.(x, z, size)) return true;
      if (close) {
        const margin = walking.value
          ? Math.max(260, radius * 1.7)
          : Math.max(25, radius * Math.max(1.05, camera.aspect * 0.6));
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
        .distanceToPoint(walking.value ? target : camera.position);
      const projected = (size * focal) / Math.max(near, 1);
      const refine = walking.value
        ? near < 105 ||
          (near < 370 && p.depth < 3) ||
          (close && p.depth < (lens && camera.zoom >= 4 ? 4 : 2))
        : close || projected > 740;
      // A long hilltop view must never use up the native grid budget underfoot.
      const underfoot = walking.value && near < 105;
      if (refine && p.depth < 5 && (underfoot || pinned.size < 100) && item.low <= item.high) {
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
      // The request halo is deliberately larger than the view. Cull only
      // submissions, preserving the scheduler, native rasters and grade edits.
      const adaptive = (natural.value || walking.value) && !lens && !measurement.length;
      const draw =
        !adaptive ||
        frustum.intersectsBox(
          box.set(
            new Vector3(x, -600, z),
            new Vector3(x + size, Math.max(550, item.high), z + size),
          ),
        );
      const segments = adaptive ? terrainSegments(projected, near, fine) : fine ? 312 : 156;
      if (layer === 'dsm' && (!walking.value || !close)) {
        const raised: Patch = { ...p, layer: 'dsm' };
        queue(raised, 20 + distance / 100000);
        const objects = cache.get(key(raised));
        if (objects) {
          objects.ground.value = item.texture;
          objects.setDetail(segments);
          // groundPixel discards raised survey fragments in resident cells.
          objects.mesh.visible =
            draw && !coveredByCity(cityMask.value.image.data as Uint8Array, x, z, size);
          shown.add(objects);
        }
      }
      item.setGrades(grades);
      shown.add(item);
      item.setDetail(segments, adaptive);
      item.mesh.visible = draw;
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
    // Pin off-screen measurements after the visible scene has its detail budget.
    for (const patch of measurement) queue(patch, -1);
    for (const [id, patch] of active) {
      if (!pinned.has(id)) worker.postMessage({ patch, cancel: true });
    }
    waiting.sort((a, b) => a.priority - b.priority);
    for (const task of waiting) {
      if (active.size >= maxRequests || fault) break;
      if (moving && !walking.value && task.patch.depth > 0) break;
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
    return fault || measurement.every((p) => cache.has(key(p)) || failed.has(key(p)));
  }
  function retry() {
    if (fault) {
      location.reload();
      return;
    }
    failed.clear();
    refresh();
  }
  return { update, retry, ground, groundCell };
}
