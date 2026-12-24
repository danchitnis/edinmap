import { cityInputs } from './paths.ts';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { loadImage, createCanvas } from '@napi-rs/canvas';
import { loadMile } from './mile.ts';
import { compare, openings, rectify, type Point } from '../shared/window-fit.ts';
import refs from '#city/mile/reference.json' with { type: 'json' };
import survey from '#city/mile/survey.json' with { type: 'json' };

const plans = await loadMile();
for (const r of refs) {
  const b = plans.get(r.building)?.find((s) => s.face.edge === r.edge && !s.neighbors.length);
  const source = survey.find((v) => v.id === r.building)?.reference;
  if (
    !b ||
    !source ||
    r.file === source.file ||
    r.sha256 === source.sha256 ||
    !/^[0-9]+\.jpg$/.test(r.file) ||
    r.license !== 'CC-BY-SA-2.0' ||
    !r.author ||
    !r.page.startsWith('https://commons.wikimedia.org/wiki/File:')
  )
    throw Error('Invalid independent reference');
  const bytes = readFileSync(join(cityInputs, 'mile', r.file));
  if (createHash('sha256').update(bytes).digest('hex') !== r.sha256)
    throw Error('Changed reference');
  const img = await loadImage(bytes);
  const ctx = createCanvas(img.width, img.height).getContext('2d');
  ctx.drawImage(img, 0, 0);
  const { data } = ctx.getImageData(0, 0, img.width, img.height);
  const uv = rectify(r.corners as Point[]),
    scale = img.width / r.width;
  const signal = Array.from({ length: 512 }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < 32; j++) {
      const [x, y] = uv(i / 512, (j + 6) / 44),
        p = 4 * (Math.round(y * scale) * img.width + Math.round(x * scale));
      if (x < 0 || y < 0 || x * scale >= img.width || y * scale >= img.height)
        throw Error('Reference crop out of range');
      sum += (data[p]! + 2 * data[p + 1]! + data[p + 2]!) / 4;
    }
    return sum / 32;
  });
  const length = b.face.length;
  const hits = {
    survey: b.rows[r.row]!,
    gradient: openings(signal, length, 'gradient'),
    classifier: openings(signal, length, 'classifier'),
  };
  const truth = r.centres.map((x) => {
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (uv(mid, 0.5)[0] < x) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  });
  console.log(
    JSON.stringify({
      wall: b.face.id,
      source: r.page,
      author: r.author,
      license: r.license,
      visible: truth.length,
      methods: Object.fromEntries(
        Object.entries(hits).map(([name, pred]) => [
          name,
          { ...compare(pred, truth, length), centres: pred.map((v) => Number(v.toFixed(3))) },
        ]),
      ),
    }),
  );
}
