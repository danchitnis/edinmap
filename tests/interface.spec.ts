import { test, expect, newPage } from './offline/browser.ts';
import ui from '../shared/interface.json' with { type: 'json' };
import { openingView } from '#city/view.ts';

for (const width of [390, 1180]) {
  test('Castle opening, shared map controls and search at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 760 });
    const errors: string[] = [];
    const imagery: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('WebGPU ')) errors.push(m.text());
    });
    page.on('request', (r) => {
      if (/TCI\.tif|WMSServer|tiles\.openfreemap/.test(r.url())) imagery.push(r.url());
    });
    const castle = page.waitForResponse('**/city/v1/castle.dat');
    await page.goto('/');
    expect((await castle).ok()).toBe(true);
    await expect(page.locator('#status')).toBeHidden();
    await expect(page.locator('#city-view')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#street-names')).toContainText('Castle Rock');
    const compass = page.locator('#compass');
    const style = await compass.getAttribute('style');
    expect(Number(style?.match(/rotate\(([-.0-9]+)rad/)?.[1])).toBeCloseTo(-openingView.bearing, 5);
    expect(imagery).toEqual([]);
    for (const [selector, group] of [
      ['nav', [...ui.rail, ...ui.travel]],
      ['.tools', ui.tools],
      ['.dock', ui.dock],
    ] as const) {
      expect(
        await page
          .locator(selector + ' button:visible')
          .evaluateAll((nodes) => nodes.map((n) => n.id)),
      ).toEqual(group.map((c) => c.id));
    }
    await page.screenshot({ path: info.outputPath('opening.png') });
    await page.locator('#search').click();
    await page.locator('#find').fill('Princes Street');
    await expect(page.locator('#results button').first()).toHaveText('Princes Street');
    await page.locator('#find').press('Enter');
    await expect(page.locator('#search-panel')).toBeHidden();
    await page.locator('#settings').click();
    await page.locator('#names').uncheck();
    await expect(page.locator('#street-names')).toBeEmpty();
    await page.keyboard.press('Escape');
    await page.locator('#layers').click();
    await page.locator('#slope-view').click();
    await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#close-layers').click();
    await page.locator('#home').click();
    await expect(page.locator('#perspective')).toHaveText('3D');
    await page.keyboard.press('r');
    await expect(page.locator('#perspective')).toHaveText('2D');
    await expect(page.locator('#street-names')).toContainText('Castle Rock');
    await page.keyboard.press('p');
    await expect(page.locator('#photo-survey canvas')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
test('Drone steers independently of free look and returns to the castle map', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#drone').click();
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  const reading = page.locator('#flight-heading');
  await expect(reading).toContainText('6°');
  const initial = await reading.innerText();
  await page.mouse.move(400, 350);
  await page.mouse.down();
  await page.mouse.move(680, 330, { steps: 4 });
  await page.mouse.up();
  await expect(reading).toHaveText(initial);
  await expect(page.locator('#flight-view')).not.toHaveText(initial);
  await page.keyboard.press('f');
  await expect(page.locator('#flight-view')).toHaveText(initial);
  await page.keyboard.down('ArrowRight');
  await expect(reading).not.toHaveText(initial);
  await page.keyboard.up('ArrowRight');
  const height = page.locator('#flight-altitude');
  const altitude = Number.parseInt(await height.innerText());
  await page.keyboard.down('e');
  await expect
    .poll(async () => Number.parseInt(await height.innerText()))
    .toBeGreaterThan(altitude);
  await page.keyboard.up('e');
  await page.screenshot({ path: info.outputPath('flight.png') });
  await page.locator('#walk').click();
  await expect(page.locator('#open-camera')).toBeEnabled();
  await expect(page.locator('#drone')).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('m');
  await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#city-view')).toHaveAttribute('aria-pressed', 'true');
});

test('Touch flight controls steer and climb without a keyboard', async ({ browser }, info) => {
  const page = await newPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#drone').tap();
  await expect(page.locator('#flight-heading')).toHaveText('006°');
  const steer = page.locator('#steer-left');
  await expect(steer).toBeVisible();
  const box = (await steer.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(page.locator('#flight-heading')).not.toHaveText('006°');
  await page.mouse.up();
  const altitude = page.locator('#flight-altitude');
  const initial = Number.parseInt(await altitude.innerText());
  await page.locator('#ascend').hover();
  await page.mouse.down();
  await expect
    .poll(async () => Number.parseInt(await altitude.innerText()))
    .toBeGreaterThan(initial);
  await page.mouse.up();
  await page.screenshot({ path: info.outputPath('mobile-flight.png') });
  await page.locator('#walk-exit').tap();
  await expect(page.locator('#flight-panel')).toBeHidden();
  await page.close();
});
