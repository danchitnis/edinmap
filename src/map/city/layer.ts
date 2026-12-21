import type { Mesh, Scene } from 'three';
import { cityMask, landCover, landOrigin, satellite } from '../terrain.ts';
import { surfacePlan } from './surfaces.ts';
import { type Cell, obstacles, floorAt } from './collision.ts';
import { tileAt, origin, span, markCrossings } from './data.ts';
import { mesh } from './material.ts';
import type { Request, Result } from './model.worker.ts';

type Loaded = Cell & { objects: Mesh[]; detail: boolean; bytes: number };
export function cityLayer(scene: Scene, refresh: () => void, notice: HTMLElement) {
  let worker: Worker | undefined;
  const loaded = new Map<number, Loaded>();
  const pending = new Map<number, number>(),
    failed = new Set<number>(),
    wanted = new Map<number, boolean>();
  const mask = cityMask.value.image.data as Uint8Array;
  const paint = surfacePlan();
  let revision = 0;
  let atlas = -1,
    serial = 0;
  function drop(id: number) {
    const entry = loaded.get(id);
    if (!entry) return;
    for (const obj of entry.objects) {
      obj.removeFromParent();
      obj.geometry.dispose();
    }
    loaded.delete(id);
    mask[id] = 0;
    cityMask.value.needsUpdate = true;
    atlas = -1;
  }
  function fetchTile(id: number, detail: boolean) {
    if (!worker) {
      worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data: r }: MessageEvent<Result>) => {
        if (pending.get(r.id) !== r.serial) return;
        pending.delete(r.id);
        if (!wanted.has(r.id)) {
          refresh();
          return;
        }
        if (!r.data || r.failed) {
          failed.add(r.id);
          refresh();
          return;
        }
        drop(r.id);
        const objects = r.buffers.filter((b) => b.positions.length).map(mesh);
        for (const obj of objects) scene.add(obj);
        const bytes = r.buffers.reduce(
          (sum, b) => sum + b.positions.byteLength + b.attributes.byteLength,
          0,
        );
        loaded.set(r.id, {
          objects,
          bytes,
          data: r.data,
          near: obstacles(r.data),
          detail: r.detail,
        });
        if (r.missing.length) failed.add(r.id);
        mask[r.id] = 255;
        cityMask.value.needsUpdate = true;
        atlas = -1;
        refresh();
      };
      worker.onerror = () => {
        for (const id of pending.keys()) failed.add(id);
        pending.clear();
        worker?.terminate();
        worker = undefined;
        refresh();
      };
    }
    pending.set(id, ++serial);
    worker.postMessage({ id, detail, serial } satisfies Request);
  }
  notice.onclick = () => {
    for (const id of failed) drop(id);
    failed.clear();
    refresh();
  };
  function update(
    x: number,
    z: number,
    radius: number,
    enabled: boolean,
    walk: boolean,
    low: boolean,
  ) {
    wanted.clear();
    const list: { id: number; d: number }[] = [];
    // At long range the survey is the overview. At closer zoom replace it cell by cell.
    if (enabled && radius < 4300) {
      const reach = walk
        ? low
          ? 190
          : 310
        : Math.min(low ? 730 : 1060, Math.max(210, radius * 0.74));
      for (let u = -3; u <= 3; u++)
        for (let v = -3; v <= 3; v++) {
          const id = tileAt(x + span * u, z + span * v);
          if (id < 0) continue;
          const corner = origin(id);
          const d = Math.hypot(
            Math.max(0, Math.abs(x - corner.x - span / 2) - span / 2),
            Math.max(0, Math.abs(z - corner.z - span / 2) - span / 2),
          );
          if (d < reach) list.push({ id, d });
        }
    }
    list.sort((a, b) => a.d - b.d);
    let bytes = 0;
    for (const { id, d } of list) {
      const detail = radius < 270 && d < (walk ? 120 : 72);
      if (bytes > (low ? 80 : 150) * 1024 * 1024 && d > 140) continue;
      wanted.set(id, detail);
      bytes += loaded.get(id)?.bytes ?? 0;
    }
    for (const id of loaded.keys()) if (!wanted.has(id)) drop(id);
    for (const id of pending.keys())
      if (!wanted.has(id)) {
        worker?.postMessage({ id, detail: false, serial, cancel: true } satisfies Request);
        pending.delete(id);
      }
    for (const [id, detail] of wanted) {
      if (pending.size >= 3) break;
      if (!pending.has(id) && !failed.has(id) && loaded.get(id)?.detail !== detail)
        fetchTile(id, detail);
    }
    notice.hidden = ![...wanted.keys()].some((id) => failed.has(id));
    const center = tileAt(x, z);
    const close = walk || (enabled && satellite.value && radius < 650);
    if (close && atlas !== center) {
      revision++;
      atlas = center;
      const { x: left, z: top } = origin(center);
      landOrigin.value.set(left - span, top - span);
      const land = landCover.value.image.data as Uint8Array;
      land.fill(0);
      for (const [id, tile] of loaded) {
        const o = origin(id);
        const a = o.x - left + span,
          b = o.z - top + span;
        if (a < 0 || a > 2 * span || b < 0 || b > 2 * span) continue;
        for (let i = 0; i < span; i++)
          land.set(tile.data.land.subarray(i * span, (i + 1) * span), (b + i) * span * 3 + a);
      }
      markCrossings(land, span * 3);
      landCover.value.needsUpdate = true;
    }
    paint(loaded, x, z, close ? radius : Infinity, walk, low, revision);
    return wanted.size > 0 && [...wanted.keys()].every((id) => loaded.has(id) || failed.has(id));
  }
  function floor(x: number, z: number, ground: number | undefined, last?: number) {
    for (const a of [-75, 75])
      for (const b of [-75, 75]) {
        const id = tileAt(x + a, z + b);
        if (id >= 0 && !loaded.has(id)) return;
      }
    return floorAt(loaded, x, z, ground, last);
  }
  return { update, floor };
}
