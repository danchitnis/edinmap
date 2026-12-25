import { CanvasTexture, NearestFilter, Vector3 } from 'three';
import type { Tile } from '#city/data.ts';

// Mask only the ground underneath loaded tops. The terrain elevation grid
// remains unchanged for picking, terrain measurement and the slope layer.
export const streetCover = { value: null as CanvasTexture | null };
export const streetBounds = { value: new Vector3() };
export function streetMask() {
  let ctx: CanvasRenderingContext2D | null = null;
  let last = '';
  return (
    cells: Map<number, { data: Tile }>,
    cx: number,
    cz: number,
    radius: number,
    revision: number,
    walk: boolean,
  ) => {
    const size = walk ? 384 : radius < 140 ? 128 : 512;
    const x = (Math.round((cx * 4) / size) * size) / 4 - size / 2,
      z = (Math.round((cz * 4) / size) * size) / 4 - size / 2;
    const key = [x, z, size, revision, radius < 650].join('/');
    if (key === last) return;
    last = key;
    streetBounds.value.z = 0;
    if (radius >= 650) return;
    const path = new Path2D();
    let any = false;
    for (const { data } of cells.values()) {
      const model = data.streetModel;
      if (!model) continue;
      for (const [kind, i, j, k] of model.faces) {
        if (kind === 4) continue;
        const a = model.vertices[i]!,
          b = model.vertices[j]!,
          c = model.vertices[k]!;
        if (a[0] < x - 12 || a[0] > x + size + 12 || a[2] < z - 12 || a[2] > z + size + 12)
          continue;
        path.moveTo(a[0], a[2]);
        path.lineTo(b[0], b[2]);
        path.lineTo(c[0], c[2]);
        path.closePath();
        any = true;
      }
    }
    if (!any) return;
    if (!ctx) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1536;
      ctx = canvas.getContext('2d');
      if (!ctx) return;
      const texture = new CanvasTexture(canvas);
      texture.flipY = false;
      texture.minFilter = texture.magFilter = NearestFilter;
      texture.generateMipmaps = false;
      streetCover.value = texture;
    }
    const scale = ctx.canvas.width / size;
    ctx.setTransform(scale, 0, 0, scale, -scale * x, -scale * z);
    ctx.clearRect(x, z, size, size);
    ctx.fill(path);
    streetBounds.value.set(x, z, size);
    streetCover.value!.needsUpdate = true;
  };
}
