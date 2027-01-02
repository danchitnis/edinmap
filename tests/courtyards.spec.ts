import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

const views = [
  ['Raeburn Mews', 1807.3, 16.4, -2189, 0.162, 0.06],
  ['Mount Grange', 2908.2, 95, 619, -0.215, 0.02],
  ['Footway', 1835.4, 18.2, -2058, -0.064, 0.065],
  ['Ashworth stone', 4334.7, 73.1, 1747, -2.56, -0.01],
  ['Campus fence', 4068, 80, 1753, -2.83, -0.42],
  ['Ashworth', 4270, 75.2, 1754, 2.96, 0.2],
  ['Engineering yard', 4361, 68.9, 1949.1, -0.88, 0.21],
  ['Engineering Forum', 4029, 81.7, 1990, -0.28, 0.24],
  ['Microelectronics', 4008, 80.76, 2010, -0.55, 0.3],
  ['Museum', 3293, 82, -852, 2.36, 0.33],
  ['Museum west', 3189, 83, -832, 2.33, 0.22],
  ['Scotsman', 3394, 72, -1322, -2.85, 0.22],
  ['Scotsman steps', 3341, 50.59, -1302, 2.44, 0.46],
  ['Sanderson', 4401.4, 69, 1863.5, -2.11, 0.21],
  ['Raeburn inside', 1809.5, 16.13, -2203, 0.162, 0],
  ['Raeburn return', 1811.8, 15.796, -2216, -2.98, 0.03],
  ['Engineering approach', 4025, 80.55, 2007, -0.63, 0.19],
  ['Terminal passage', -7391, 30.23, -1301.8, 1.1, 0.08],
  ['Car park passage', -7439.9, 29.74, -1005.3, 0.52, 0.07],
  ['Chambers lower', 3245, 65.78, -1194, 2.97, 0.24],
  ['Chambers arcade', 3270, 85.98, -1116, 0.2, 0.18],
  ['Sloping gate', 3398.92, 86.8, -758.47, -0.72, -0.21],
  ['Garden gate', 2784.86, 92.9, 489.35, 2.184, -0.18],
] as const;
for (const [name, x, y, z, bearing, pitch] of views) {
  test('Street inspection · ' + name, async ({ page }, info) => {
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
      ...decodeView(city, fixtures.walk)!,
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
    await expect(page.locator('#walk-hint')).toContainText('WASD');
    await page.screenshot({ path: info.outputPath(name + '.png') });
    expect(errors).toEqual([]);
  });
}
