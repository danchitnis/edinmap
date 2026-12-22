import type { Mesh, Scene } from 'three';
import { networkFile } from '../water.ts';
import { origin, span } from '#city/data.ts';
import { crossings } from '#city/forth.ts';
import { bridgeModel } from '#city/bridges.ts';
import { Batch } from '../../../../shared/geometry.ts';
import { mesh } from './material.ts';
import { indexTracks, track } from '#city/track.ts';
import { visibility, type walkingView } from './visibility.ts';

export function transport(scene: Scene, refresh: () => void) {
  const loaded = new Map<number, { obj: Mesh; detail: boolean }>();
  let cells: ReturnType<typeof indexTracks> | undefined;
  let requested = false;
  let bridges: Mesh[] | undefined;
  async function load() {
    const response = await networkFile('tracks');
    cells = indexTracks((await response.json()) as number[][]);
    refresh();
  }
  return (
    x: number,
    z: number,
    distance: number,
    enabled: boolean,
    walk: boolean,
    lens?: ReturnType<typeof walkingView>,
  ) => {
    const near = Math.hypot(x + 9900, z + 7000) < 2100 + (walk ? visibility.value : distance * 1.6);
    if (near && !bridges) {
      bridges = crossings.map((axis) => mesh(bridgeModel(axis)));
      scene.add(...bridges);
    }
    if (bridges)
      for (const obj of bridges) {
        obj.visible = near;
        obj.frustumCulled = !!lens;
      }
    const active = enabled && distance < 2700;
    if (active && !requested) {
      requested = true;
      void load().catch((error: unknown) => console.warn(error));
    }
    if (!cells) return;
    for (const [id, segments] of cells) {
      const corner = origin(id);
      const d = Math.hypot(
        Math.max(0, Math.abs(corner.x + span / 2 - x) - span / 2),
        Math.max(0, Math.abs(corner.z + span / 2 - z) - span / 2),
      );
      const visible =
        active &&
        (!lens || lens(corner.x, corner.z, span, 65)) &&
        d < (walk ? Math.min(visibility.value, 950) : Math.max(240, distance * 0.85));
      const detail = d < 150 && distance < 390;
      const old = loaded.get(id);
      if (old && (!visible || old.detail !== detail)) {
        old.obj.removeFromParent();
        old.obj.geometry.dispose();
        loaded.delete(id);
      }
      if (!visible || loaded.has(id)) continue;
      const m = new Batch();
      m.followElevation = true;
      for (const seg of segments) track(m, seg.a, seg.b, seg.start, detail, seg.bridge);
      const obj = mesh(m.finish());
      scene.add(obj);
      loaded.set(id, { obj, detail });
    }
  };
}
