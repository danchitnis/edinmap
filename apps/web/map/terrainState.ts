import { city } from '#city/index.ts';
import { openingView } from '#city/view.ts';
import {
  DataTexture,
  RedFormat,
  TextureLoader,
  type Texture,
  Vector2,
  Vector3,
  type CanvasTexture,
} from 'three';
export const exaggeration: { value: number } = { value: openingView.terrainScale };
export const streetMap: { value: CanvasTexture | null } = { value: null };
export const streetArea = { value: new Vector3() };
export const photo: { value: CanvasTexture | null } = { value: null };
export const natural = { value: false };
export const satellite = { value: false };
export const photoMix = { value: 1 };
export const slopes = { value: true };
export const walking = { value: false };
function byteMap(w: number, h: number) {
  const value = new DataTexture(new Uint8Array(w * h), w, h, RedFormat);
  value.needsUpdate = true;
  return { value };
}
export const cityMask = byteMap(city.grid.cols, city.grid.rows);
export const overview = { value: null as Texture | null };
export const overviewReady = { value: false };
export function loadOverview(refresh: () => void) {
  if (overview.value) return;
  overview.value = new TextureLoader().load('/city-overview.webp', () => {
    overviewReady.value = true;
    refresh();
  });
}
export const landCover = byteMap(1875, 1875);
export const landOrigin = { value: new Vector2() };
export const pivot = { value: 0 };
