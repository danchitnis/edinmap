import { detailRadius } from '../graphics.ts';
import { castleCell } from '#city/castle.ts';
import { roadFloor } from '#city/forth.ts';
import { offshore } from '../water.ts';
import type { Mesh, Scene, PerspectiveCamera } from 'three';
import { cityMask, landCover, landOrigin, natural, satellite } from '../terrain.ts';
import { surfacePlan } from './surfaces.ts';
import { type Cell, obstacles, floorAt } from '#city/collision.ts';
import { tileAt, origin, span, markCrossings } from '#city/data.ts';
import { visibility, walkingView } from './visibility.ts';
import { mesh, skylineMesh } from './material.ts';
import type { Grade } from '#city/grades.ts';
import type { Request, Result, DetailLevel } from './model.worker.ts';

type Loaded = Cell & { objects: Mesh[]; detail: boolean; bytes: number };
export function cityLayer(scene: Scene, refresh: () => void, notice: HTMLElement) {
  let worker: Worker | undefined;
  const loaded = new Map<number, Loaded>();
  const distant = new Map<number, { objects: Mesh[]; bytes: number }>();
  const pending = new Map<number, number>(),
    failed = new Set<number>(),
    wanted = new Map<number, DetailLevel>();
  const mask = cityMask.value.image.data as Uint8Array;
  const paint = surfacePlan();
  const grades = { cells: new Map<number, Grade>(), revision: 0 };
  let revision = 0;
  let atlas = -1,
    serial = 0;
  function drop(id: number) {
    const entry = loaded.get(id) ?? distant.get(id);
    if (!entry) return;
    for (const obj of entry.objects) {
      obj.removeFromParent();
      obj.geometry.dispose();
    }
    if (distant.delete(id)) return;
    if (grades.cells.delete(id)) grades.revision++;
    loaded.delete(id);
    mask[id] = 0;
    cityMask.value.needsUpdate = true;
    atlas = -1;
  }
  function fetchTile(id: number, detail: DetailLevel) {
    if (!worker) {
      worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data: r }: MessageEvent<Result>) => {
        if (pending.get(r.id) !== r.serial) return;
        pending.delete(r.id);
        if (!wanted.has(r.id)) {
          refresh();
          return;
        }
        if (r.skyline) {
          if (wanted.get(r.id) === 'skyline') {
            drop(r.id);
            const { x, z } = origin(r.id);
            const { plain, facades } = r.skyline;
            const objects = [];
            if (plain.length) objects.push(skylineMesh(plain, x, z, false));
            if (facades.length) objects.push(skylineMesh(facades, x, z, true));
            for (const obj of objects) scene.add(obj);
            distant.set(r.id, { objects, bytes: plain.byteLength + facades.byteLength });
            if (r.missing.length) failed.add(r.id);
          }
          refresh();
          return;
        }
        if (!r.data || r.failed || r.detail === 'skyline') {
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
          near: obstacles(r.data, r.id),
          detail: r.detail,
        });
        if (r.missing.length) failed.add(r.id);
        if (r.data.grade) {
          grades.cells.set(r.id, r.data.grade);
          grades.revision++;
        }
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
    camera: PerspectiveCamera,
    lens?: ReturnType<typeof walkingView>,
  ) {
    wanted.clear();
    const list: { id: number; d: number }[] = [];
    const cached = new Set<number>();
    // At long range the survey is the overview. At closer zoom replace it cell by cell.
    if (enabled && radius < 4300) {
      const reach = walk
        ? detailRadius.value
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
          if (d >= reach) continue;
          if (lens && !lens(corner.x, corner.z, span, 65)) cached.add(id);
          else list.push({ id, d });
        }
    }
    list.sort((a, b) => a.d - b.d);
    let bytes = 0;
    for (const { id, d } of list) {
      const detail =
        (radius < 270 && d < (walk ? Math.min(220, detailRadius.value * 0.4) : 72)) ||
        (natural.value && radius < 750 && id === castleCell && d === 0);
      if (bytes > (low ? 80 : 150) * 1024 * 1024 && d > 140) continue;
      wanted.set(id, detail);
      bytes += loaded.get(id)?.bytes ?? 0;
    }
    // During camera use the walker stands still and the lens alone
    // selects cells. Otherwise keep a collision ring in all directions.
    const nearby = [...wanted.keys()];
    if (walk && Math.hypot(camera.position.x - x, camera.position.z - z) < 1) {
      const inSight = lens ?? walkingView(camera);
      const margin = 65; // Buildings can straddle their owner cell's boundary.
      const range = Math.ceil((visibility.value + margin) / span);
      const ahead: { id: number; priority: number }[] = [];
      for (let u = -range; u <= range; u++)
        for (let v = -range; v <= range; v++) {
          const id = tileAt(x + span * u, z + span * v);
          if (id < 0 || wanted.has(id)) continue;
          const o = origin(id);
          if (!inSight(o.x, o.z, span, margin)) continue;
          const dx = o.x + span / 2 - x,
            dz = o.z + span / 2 - z;
          const lateral = Math.abs(
            dx * camera.matrixWorld.elements[0]! + dz * camera.matrixWorld.elements[2]!,
          );
          ahead.push({ id, priority: Math.hypot(dx, dz) + 0.5 * lateral });
        }
      ahead.sort((a, b) => a.priority - b.priority);
      // Budget packed vertices separately from collision-ready cells. Keep the
      // centre of the view populated first on slower devices.
      let remaining = (low ? 48 : 112) * 1024 * 1024;
      for (const { id } of ahead) {
        if (remaining <= 0) break;
        // Use the surveyed gates and projecting turrets in telephoto views.
        wanted.set(id, lens && camera.zoom >= 3 && id === castleCell ? true : 'skyline');
        remaining -= distant.get(id)?.bytes ?? 0;
      }
    }
    for (const [id, tile] of loaded) {
      // Keep the walker's collision cells cached while the phone is up,
      // without drawing or requesting them behind the lens.
      if (!wanted.has(id) && !cached.has(id)) drop(id);
      else
        for (const obj of tile.objects) {
          obj.visible = wanted.has(id);
          // Only the phone guarantees true-scale geometry for the entire frame.
          obj.frustumCulled = !!lens;
        }
    }
    for (const id of distant.keys()) if (!walk || !wanted.has(id)) drop(id);
    for (const id of pending.keys())
      if (!wanted.has(id)) {
        worker?.postMessage({ id, detail: false, serial, cancel: true } satisfies Request);
        pending.delete(id);
      }
    for (const [id, detail] of wanted) {
      if (pending.size >= 3) break;
      const available = detail === 'skyline' ? distant.has(id) : loaded.get(id)?.detail === detail;
      if (!pending.has(id) && !failed.has(id) && !available) fetchTile(id, detail);
    }
    notice.hidden = ![...wanted.keys()].some((id) => failed.has(id));
    const center = tileAt(x, z);
    const close =
      walk || (enabled && ((natural.value && radius < 4300) || (satellite.value && radius < 650)));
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
    return (
      center < 0 ||
      roadFloor(x, z) !== undefined ||
      (nearby.length > 0 && nearby.every((id) => loaded.has(id) || failed.has(id)))
    );
  }
  function floor(x: number, z: number, ground: number | undefined, last?: number) {
    const deck = roadFloor(x, z, last);
    if (deck !== undefined) return deck;
    if (offshore(x, z)) return;
    for (const a of [-75, 75])
      for (const b of [-75, 75]) {
        const id = tileAt(x + a, z + b);
        if (id >= 0 && !loaded.has(id)) return;
      }
    return floorAt(loaded, x, z, ground, last);
  }
  return { update, floor, grades, settled: () => pending.size === 0 };
}
