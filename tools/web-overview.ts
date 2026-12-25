// Build the long-range city material from the selected public edition only.
// A 5 m pixel covers 25 land samples. Draw crowns and footprints separately
// since they can extend beyond the cell that owns them.
import { createCanvas } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '../cities/edinburgh/index.ts';
import { readTile } from '../shared/tile.ts';

const colours = [
  [190, 181, 162], // open ground
  [127, 157, 83], // grass
  [64, 103, 133], // water
  [65, 73, 82], // roads
  [188, 183, 171], // paving
  [65, 73, 82], // crossings
];
const slate = ['#444f60', '#586474', '#505865', '#676d73'];

export async function webOverview(root: string) {
  const { span, cols, rows, count, west, north } = city.grid;
  const step = 5;
  const size = span / step;
  const map = createCanvas(size * cols, size * rows);
  const ground = map.getContext('2d');
  const image = ground.createImageData(size, size);
  const objects = createCanvas(map.width, map.height);
  const ctx = objects.getContext('2d');
  ctx.setTransform(0.1 / step, 0, 0, 0.1 / step, -west / step, -north / step);
  for (let id = 0; id < count; id++) {
    const tile = await readTile(new Response(readFileSync(join(root, id + '.bin'))), span);
    let i = 0;
    for (let z = 0; z < span; z += step)
      for (let x = 0; x < span; x += step) {
        let r = 0,
          g = 0,
          b = 0;
        for (let v = z; v < z + step; v++)
          for (let u = x; u < x + step; u++) {
            const c = colours[tile.land[v * span + u]! & 7] ?? colours[0]!;
            r += c[0]!;
            g += c[1]!;
            b += c[2]!;
          }
        image.data[i++] = r / (step * step);
        image.data[i++] = g / (step * step);
        image.data[i++] = b / (step * step);
        image.data[i++] = 255;
      }
    ground.putImageData(image, (id % cols) * size, Math.floor(id / cols) * size);
    for (const [key, , , , , , rings] of tile.b) {
      ctx.fillStyle = slate[Math.abs(key) % slate.length]!;
      ctx.beginPath();
      for (const ring of rings) {
        ctx.moveTo(ring[0]!, ring[1]!);
        for (let j = 2; j < ring.length; j += 2) ctx.lineTo(ring[j]!, ring[j + 1]!);
        ctx.closePath();
      }
      ctx.fill('evenodd');
    }
    for (const [x, z, , , radius, dx, dz, form, , aspect] of tile.t) {
      if (aspect === 0) continue;
      ctx.fillStyle = form === 2 ? '#345a44' : '#547333';
      ctx.beginPath();
      ctx.arc(x + dx, z + dz, radius, 0, 2 * Math.PI);
      ctx.fill();
    }
  }
  ground.drawImage(objects, 0, 0);
  return map.toBuffer('image/webp', 85);
}
