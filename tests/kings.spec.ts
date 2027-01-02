import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

const views = [
  ['Ashworth entrance', 4326.4, 74.2, 1761.4, -2.62, 0.235],
  ['Ashworth', 4270, 75.2, 1754, 2.96, 0.2],
  ['Zoology', 4321.95, 74.6, 1769.1, -2.62, 0.38],
  ['Ashworth stone', 4334.7, 73.1, 1747, -2.56, -0.01],
  ['East crest', 4344.2, 72.45, 1756.9, 2.88, -0.06],
  ['KB approach', 4347, 72.1, 1736, -2.53, 0.11],
  ['Sanderson', 4401.4, 69, 1863.5, -2.11, 0.21],
  ['Sanderson rear', 4311, 108, 1916, 1.14, -0.45],
  ['Murray Library', 4138, 78.54, 1924, 0.91, 0.226],
  ['Library entrance', 4177, 77.99, 1928, -0.28, 0.29],
  ['Engineering doors', 4394.22, 69.2, 1867.7, -2.12, 0.32],
  ['SMC wing', 4014, 81.31, 1960, -2.47, 0.276],
  ['Microelectronics', 4008, 80.76, 2010, -0.55, 0.3],
  ['SMC sign', 4013, 81.67, 1950, -1.94, 0.096],
] as const;
for (const [name, x, y, z, bearing, pitch] of views) {
  test('King’s Buildings · ' + name, async ({ page }, info) => {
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
