import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { fuelSites, stationPoint } from '#city/survey/fuel.ts';
import { encodeView, decodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

for (const [name, id, sign] of [
  ['Costco', -14306773398, 1],
  ['Shell', -33131575, 1],
  ['Asda', -14316259981, -1],
  ['Tesco', -14306796501, -1],
] as const) {
  test('Drive between the pumps at ' + name, async ({ page }, info) => {
    const s = fuelSites.find((site) => site.id === id)!;
    const [x, z] = stationPoint(s, -sign * (s.half + 5), s.lane);
    const [u, v] = stationPoint(s, sign * s.half, s.lane);
    const bearing = Math.atan2(u - x, z - v);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (
        /WebGPU device lost|validation error|shader module|invalid pipeline|City detail unavailable/i.test(
          m.text(),
        )
      )
        errors.push(m.text());
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(
      '/' +
        encodeView(city, {
          ...decodeView(city, fixtures.map)!,
          x,
          z,
          y: s.y,
          bearing,
          heading: bearing,
          distance: 140,
        }),
    );
    await expect(page.locator('#status')).toBeHidden();
    await page.locator('#car').click();
    const meter = page.locator('#car-speed');
    await expect(meter).toContainText('Brake');
    await page.keyboard.press('v');
    await expect(page.locator('#car-view')).toHaveText('Chase');
    await page.screenshot({ path: info.outputPath(name + ' approach.png') });
    await page.keyboard.down('w');
    await expect(meter).toHaveText(/^1[3-9] mph/);
    await page.screenshot({ path: info.outputPath(name + ' pumps.png') });
    // The longest forecourts are over 30 m from the start to the exit.
    // Keep driving before switching back to measure the final position.
    await expect(meter).toHaveText(s.half > 10 ? /^[4-9]\d mph/ : /^(3[3-9]|[4-9]\d) mph/);
    await page.keyboard.up('w');
    await page.keyboard.press('m');
    await page.locator('#share').click();
    await expect(page.locator('#share-url')).toBeVisible();
    const after = decodeView(city, new URL(await page.locator('#share-url').inputValue()).hash)!;
    expect((after.x - u) * Math.sin(bearing) - (after.z - v) * Math.cos(bearing)).toBeGreaterThan(
      0,
    );
    expect(errors).toEqual([]);
  });
}
