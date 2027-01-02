import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

const views = [
  ['Quarter skyline', 3210, 149, -1514, 0.83, -0.295],
  ['St James Square', 3329, 70.9, -1651, 0.72, 0.48],
  ['Elder entrance', 3262, 67.4, -1719, 1.28, 0.21],
  ['Galleria curve', 3311, 62.2, -1731, 1.68, 0.27],
  ['Leith entrance', 3383, 65.85, -1560, 0.27, 0.27],
  ['Roomzzz', 3470, 58.1, -1618, -1.02, 0.32],
  ['John Lewis', 3498, 53.83, -1792, -2.65, 0.26],
  ['New Eidyn', 3274, 108, -1816, 2.39, -0.32],
  ['Ribbon', 3304, 110, -1631, 0.78, -0.11],
  ['St James roof', 3412, 238, -1569, -0.35, -0.89],
] as const;
for (const [name, x, y, z, bearing, pitch] of views) {
  test('St James Quarter · ' + name, async ({ page }, info) => {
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
      ...decodeView(city, y > 100 ? fixtures.drone : fixtures.walk)!,
      x,
      y,
      z,
      bearing,
      pitch,
      heading: bearing,
      eye: 1.68,
    };
    await page.goto('/' + encodeView(city, view));
    await expect(page.locator('#status')).toBeHidden();
    if (y < 100) await expect(page.locator('#walk-hint')).toContainText('WASD');
    await page.screenshot({ path: info.outputPath(name + '.png') });
    expect(errors).toEqual([]);
  });
}
