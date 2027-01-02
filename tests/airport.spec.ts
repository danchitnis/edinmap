import { test, expect } from './offline/browser.ts';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

const views = [
  ['Airport buses', -7396, 0, -1084, -1.03, 0.046],
  ['Airport taxi', -7305, 0, -1033, -0.43, 0.03],
  ['Airport parking', -7499, 57, -901, -0.06, -0.46],
  ['Airport plaza', -7402, 61, -1022, -0.51, -0.44],
  ['Terminal gates', -7775, 72, -1103, 2.31, -0.57],
  ['Stand three', -7704, 0, -1034, -0.3, 0.107],
  ['Runway lights', -7063, 77, -1953, -2.095, -0.146],
  ['Taxiway lights', -7537, 128, -1291, -0.49, -0.52],
  ['Car park passage', -7439.9, 29.74, -1005.3, 0.52, 0.07],
  ['Terminal passage', -7391, 30.23, -1301.8, 1.1, 0.08],
] as const;
for (const [name, x, y, z, bearing, pitch] of views) {
  test('Airport · ' + name, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (
        /WebGPU device lost|validation error|shader module|invalid pipeline|City detail unavailable/i.test(
          msg.text(),
        )
      )
        errors.push(msg.text());
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const view = {
      ...decodeView(city, y > 40 ? fixtures.drone : fixtures.walk)!,
      x,
      y: y || 30,
      z,
      bearing,
      pitch,
      heading: bearing,
      eye: 1.68,
    };
    await page.goto('/' + encodeView(city, view));
    await expect(page.locator('#status')).toBeHidden();
    if (y < 40) await expect(page.locator('#walk-hint')).toContainText('WASD');
    await page.screenshot({ path: info.outputPath(name + '.png') });
    if (name.endsWith('lights')) {
      const toggle = page.getByRole('button', { name: 'Time settings' });
      await toggle.click();
      await page.getByLabel('Edinburgh date', { exact: true }).fill('2026-12-21');
      await page.getByLabel('Edinburgh time', { exact: true }).fill('20:00');
      await expect(page.locator('#clock-zone')).toHaveText('GMT');
      await toggle.click();
      await expect(page.locator('#clock-panel')).toBeHidden();
      // Wait for the actual lit frame. Sample the interior of the view,
      // excluding the instrument overlay, compass and map.
      await expect
        .poll(async () => {
          const shot = await page.screenshot({ path: info.outputPath(name + ' night.png') });
          const image = await loadImage(shot);
          const ctx = createCanvas(image.width, image.height).getContext('2d');
          ctx.drawImage(image, 0, 0);
          const data = ctx.getImageData(
            image.width * 0.22,
            image.height * 0.22,
            image.width * 0.56,
            image.height * 0.56,
          ).data;
          let blue = 0,
            green = 0,
            red = 0,
            white = 0;
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]!,
              g = data[i + 1]!,
              b = data[i + 2]!;
            if (b > 140 && b > g * 1.6 && b > r * 2) blue++;
            if (g > 155 && g > r * 2 && g > b * 1.35) green++;
            if (r > 155 && r > g * 2 && r > b * 2) red++;
            if (Math.min(r, g, b) > 170) white++;
          }
          return name === 'Taxiway lights' ? Math.min(blue, green) : Math.min(red, white, green);
        })
        .toBeGreaterThan(4);
    }
    expect(errors).toEqual([]);
  });
}
