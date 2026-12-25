import { existsSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { checkLibrary, type Library } from '#city/publicData.ts';
import { join } from 'node:path';
import { cityWeb } from '../tools/paths.ts';
import { newPage, test, expect } from './offline/browser.ts';
test.skip(!process.env.CITY_STREET_STAGE, 'Requires the enhanced release candidate');
test('offline library and the two Shrubhill boarding points', async ({ browser }, info) => {
  const page = await newPage(browser, {
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const timetable = existsSync(join(cityWeb, 'calendar.dat'));
  await page.goto('/');
  await page.locator('#layers').click();
  const menus = page.locator('#public-select');
  await expect(menus).toBeVisible();
  const library = checkLibrary(
    JSON.parse(gunzipSync(readFileSync(join(cityWeb, 'layers.dat'))).toString()) as Library,
  );
  await expect(menus.locator('option')).toHaveCount(library.layers.length + 1);
  await menus.selectOption({ label: 'Bus stops' });
  await page.locator('#public-search').fill('Shrubhill');
  const results = page.locator('#public-results button');
  await expect(results).toHaveCount(2);
  for (const [direction, code] of [
    ['NE-bound', '6200206920'],
    ['SW-bound', '6200242660'],
  ] as const) {
    await results.filter({ hasText: direction }).click();
    await expect(page.locator('#public-detail')).toContainText(code);
    if (timetable) {
      await expect(page.locator('#public-detail')).toContainText('Scheduled · Edinburgh time');
      await expect(page.locator('#public-detail')).toContainText(/through \d{4}-\d{2}-\d{2}/);
    } else await expect(page.locator('#public-detail')).toContainText('No timetable');
  }
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('stops.png') });
  if (timetable) {
    await menus.selectOption({ label: 'Tram platforms and times' });
    await page.locator('#public-search').fill('McDonald Road');
    await expect(results).toHaveCount(2);
    await results.first().click();
    await expect(page.locator('#public-detail')).toContainText('Scheduled · Edinburgh time');
    await page.screenshot({ path: info.outputPath('tram.png') });
  }
  if (library.layers.some((l) => l.name === 'Road widths and materials')) {
    await menus.selectOption({ label: 'Road widths and materials' });
    await page.locator('#public-search').fill('104295');
    await results.first().click();
    await expect(page.locator('#public-detail')).toContainText('Width unavailable');
    await menus.selectOption({ label: 'Pavements and materials' });
    await page.locator('#public-search').fill('Princes Street');
    await expect(results.first()).toBeVisible();
    await menus.selectOption({ label: 'Parking bay types' });
    await page.locator('#public-search').fill('Blue Badge');
    await expect(results.first()).toBeVisible();
  }
  for (const label of [
    'Traffic signals',
    'Cycle lanes and tracks',
    'Electricity pylons',
    'Listed buildings',
    'Speed limits',
    'Primary schools',
  ]) {
    await menus.selectOption({ label });
    await expect(results.first()).toBeVisible();
    await expect(page.locator('#public-overlay')).toBeVisible();
  }
  await menus.selectOption({ label: 'Off' });
  await expect(page.locator('#public-overlay')).toBeHidden();
  await page.locator('#public-pilot-0').click();
  await expect(page.locator('#layer-panel')).toBeHidden();
  await expect(page.locator('main')).toHaveAttribute('data-city', '');
  await page.locator('#measure-tool').click();
  await page.locator('#measure-source').selectOption('street');
  await expect(page.locator('#estimate-note')).toBeVisible();
  await expect(page.locator('#status')).toBeHidden();
  await page.waitForTimeout(1200);
  await page.mouse.click(605, 400);
  await page.mouse.click(680, 400);
  await expect(page.locator('#distance')).toContainText('A → B');
  await expect(page.locator('#grade')).toHaveText(/%/);
  await page.locator('#reverse').click();
  await expect(page.locator('#grade')).toHaveText(/%/);
  await page.screenshot({ path: info.outputPath('measure.png') });
  await page.locator('#measure-source').selectOption('terrain');
  await expect(page.locator('#estimate-note')).toBeHidden();
  await expect(page.locator('#grade')).toHaveText(/%/);
  expect(errors).toEqual([]);
  await page.close();
});

test('street symbols and shortcuts show the four kinds of infrastructure', async ({
  browser,
}, info) => {
  const page = await newPage(browser, {
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  await page.goto('/');
  const symbols = page.locator('#public-symbols');
  await expect(symbols).toHaveAttribute('data-ready', '4');
  const toggle = page.locator('#public-toggle');
  await expect(toggle).not.toBeChecked();
  for (const key of ['stop', 'cycle', 'tower', 'signal']) {
    await page.locator('#layers').click();
    await page.locator('#public-' + key).click();
    await expect(page.locator('main')).toHaveAttribute('data-city', '');
    await expect(page.locator('#layer-panel')).toBeHidden();
    if (key === 'stop') {
      await expect(toggle).not.toBeChecked();
      await expect(symbols.locator('[data-kind]')).toHaveCount(0);
      await page.locator('#layers').click();
      await toggle.check();
      await page.locator('#layers').click();
    }
    const marker = symbols.locator('[data-kind="' + key + '"]').first();
    await expect(marker).toBeVisible();
    await expect(page.locator('#status')).toBeHidden();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: info.outputPath(key + '-map.png') });
    if (key === 'stop') {
      const heading = async (code: string) => {
        const arrow = symbols.locator('[data-stop="' + code + '"] path[transform]');
        await expect(arrow).toBeVisible();
        return arrow.evaluate((el) => (el as SVGPathElement).transform.baseVal.getItem(0).angle);
      };
      const ne = await heading('6200206920');
      const sw = await heading('6200242660');
      expect(Math.cos(((ne - sw) * Math.PI) / 180)).toBeLessThan(-0.95);
    }
    if (key === 'signal') {
      const box = await marker.boundingBox();
      if (!box) throw Error('Missing signal symbol');
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page.locator('#public-detail')).toContainText('pole position unconfirmed');
      await page.locator('#public-select').selectOption({ label: 'Off' });
      await expect(marker).toBeVisible();
      await page.locator('#public-toggle').uncheck();
      await expect(symbols.locator('[data-kind]')).toHaveCount(0);
    }
  }
  await page.close();
});

test('Mobile public data handles mismatched releases and displays signal provenance', async ({
  browser,
}, info) => {
  const page = await newPage(browser, {
    viewport: { width: 390, height: 780 },
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  await page.goto('/');
  await page.locator('#layers').tap();
  await expect(page.locator('#public-symbols')).toHaveAttribute('data-ready', '4');
  const menu = page.locator('#public-select');
  await page.route('**/city/v1/layer-*.dat', (route) => route.fulfill({ body: 'wrong edition' }), {
    times: 1,
  });
  await menu.selectOption({ label: 'Traffic signals' });
  await expect(page.locator('#public-status')).toContainText('Layer unavailable');
  await expect(page.locator('#public-overlay')).toBeHidden();
  await menu.selectOption({ label: 'Off' });
  await menu.selectOption({ label: 'Traffic signals' });
  await page.locator('#public-search').fill('pedestrian crossing');
  await page.locator('#public-results button').first().tap();
  await expect(page.locator('#public-detail')).toContainText('pole position unconfirmed');
  await expect(page.locator('#public-detail')).toContainText('Type · pedestrian crossing');
  await expect(page.locator('#public-detail')).toContainText(/E\d{6} N\d{6}/);
  await expect(page.locator('#public-source')).toContainText('OpenStreetMap');
  expect(
    await page.locator('#layer-panel').evaluate((panel) => panel.scrollWidth <= panel.clientWidth),
  ).toBe(true);
  await page.screenshot({ path: info.outputPath('signal.png') });
  await page.close();
});
