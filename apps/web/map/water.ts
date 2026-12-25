import { city } from '#city/index.ts';
import { DataTexture, Material, Mesh, PlaneGeometry, RedFormat, type Scene } from 'three';
import { width, height, hydro, networkFile } from './hydro.ts';
export { hydro, networkFile, waterSample, offshore } from './hydro.ts';
export const sea = new Material();
export async function addWater(scene: Scene, refresh: () => void) {
  const data = new Uint8Array(await (await networkFile('water')).arrayBuffer());
  if (data.length !== width * height) throw Error('Invalid water mask');
  hydro.value.dispose();
  hydro.value = new DataTexture(data, width, height, RedFormat);
  hydro.value.needsUpdate = true;

  // A continuous sea datum even over survey voids. Only the northern
  // landings lie outside the terrain, so only that strip needs subdivisions.
  function patch(w: number, h: number, x: number, z: number, n = 1, m = 1) {
    const geometry = new PlaneGeometry(w, h, n, m).rotateX(-Math.PI / 2).translate(x, 0, z);
    const obj = new Mesh(geometry, sea);
    obj.frustumCulled = false;
    scene.add(obj);
  }
  for (const [w, h, x, z, n, m] of city.waterPatches) patch(w, h, x, z, n, m);
  refresh();
}
