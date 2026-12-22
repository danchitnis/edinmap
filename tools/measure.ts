// Constrained single-view fit. An annotated row bounds the search for opposing
// vertical edges. Require strong contrast on both jambs and avoid the gable.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import recipe from '../cities/edinburgh/castle-photo.json' with { type: 'json' };

export async function measure(file: string) {
  const bytes = readFileSync(file);
  if (
    recipe.license !== 'CC0-1.0' ||
    createHash('sha256').update(bytes).digest('hex') !== recipe.sha256
  )
    throw Error('Unreviewed image or changed digest');
  const image = await loadImage(bytes);
  const scale = image.width / recipe.referenceWidth;
  const canvas = createCanvas(image.width, image.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  const [left, right] = recipe.wall as [number, number];
  const rows = recipe.rows.map(([y, h]) => {
    const { data, width, height } = ctx.getImageData(
      0,
      Math.round((y! - h! * 0.36) * scale),
      image.width,
      Math.round(h! * 0.72 * scale),
    );
    const luminance = (x: number) => {
      let sum = 0;
      for (let j = 0; j < height; j++) {
        const i = 4 * (width * j + x);
        sum += data[i]! + 2 * data[i + 1]! + data[i + 2]!;
      }
      return sum / (4 * height);
    };
    const edge = (x: number) => Math.abs(luminance(x + 3) - luminance(x - 3));
    return recipe.bays.map((bay) => {
      let best = 0,
        centre = 0,
        span = 0;
      for (let a = Math.round((bay - 5) * scale); a < (bay - 0.6) * scale; a++) {
        for (let b = Math.round((bay + 0.6) * scale); b < (bay + 5) * scale; b++) {
          if (b - a < 3.6 * scale || b - a > 7.5 * scale) continue;
          const score = Math.min(edge(a), edge(b)) - 3 * Math.abs((a + b) / 2 / scale - bay);
          if (score > best) {
            best = score;
            centre = (a + b) / 2;
            span = b - a;
          }
        }
      }
      if (best < 5) throw Error('Insufficient contrast in bay ' + bay);
      return {
        offset: (centre / scale - left) / (right - left),
        width: span / scale / (right - left),
      };
    });
  });
  return { recipe, rows };
}
export type Measurements = Awaited<ReturnType<typeof measure>>;
