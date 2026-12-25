import { createCanvas, loadImage } from '@napi-rs/canvas';
import { test, expect } from './offline/browser.ts';
import fixtures from './view-links.json' with { type: 'json' };
import { decodeView, encodeView } from '../shared/view-link.ts';
import { city } from '#city/index.ts';

// Sample the central city, away from the controls, sky and open sea.
// The old single-colour relief left under 1% slate and 7% green here.
async function coverage(screenshot: Buffer) {
  const ctx = createCanvas(480, 300).getContext('2d');
  ctx.drawImage(await loadImage(screenshot), 0, 0, 480, 300);
  const pixels = ctx.getImageData(70, 65, 340, 170).data;
  let slate = 0,
    green = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i]!,
      g = pixels[i + 1]!,
      b = pixels[i + 2]!;
    if (b > r + 9 && r < 105 && b < 145) slate++;
    if (g > r + 12 && g > b + 30) green++;
  }
  return { slate: slate / (340 * 170), green: green / (340 * 170) };
}

test('City overview keeps roofs and tree cover beyond the detailed tiles', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/WebGPU initialization failed|WebGPU device lost|GPUValidationError/.test(message.text()))
      errors.push(message.text());
  });
  const view = {
    ...decodeView(city, fixtures.map)!,
    x: 2000,
    z: -900,
    bearing: 0,
    tilt: 0.72,
    names: false,
  };
  const overview = page.waitForResponse('**/city-overview.webp');
  await page.goto('/' + encodeView(city, view));
  expect((await overview).ok()).toBe(true);
  await expect(page.locator('#spacing')).toHaveText('0.5 m grid');
  await expect(page.locator('#status')).toBeHidden({ timeout: 60000 });
  // Zoom out after the high-resolution cover has been populated. It must
  // not leave a stale square of street tiles in the centre of the map.
  await page.goto('/' + encodeView(city, { ...view, distance: 5800 }));
  await expect(page.locator('#spacing')).toHaveText('4 m grid');
  await expect(page.locator('#status')).toBeHidden({ timeout: 60000 });
  await expect(async () => {
    const sample = await coverage(await page.screenshot({ path: info.outputPath('overview.png') }));
    expect(sample.slate).toBeGreaterThan(0.035);
    expect(sample.green).toBeGreaterThan(0.15);
  }).toPass({ timeout: 15000 });
  expect(errors).toEqual([]);
});
