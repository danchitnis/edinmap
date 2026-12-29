import { test, expect, newPage } from './offline/browser.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import { city, streetGroupCount } from '#city/index.ts';
import fixtures from './view-links.json' with { type: 'json' };
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import type { StreetGroup } from '#city/streetModel.ts';
import { cityWeb } from '../tools/paths.ts';
import { join } from 'node:path';

// Sample the city itself, away from the timestamp and controls.
async function brightness(image: Buffer) {
  const picture = await loadImage(image);
  const ctx = createCanvas(64, 32).getContext('2d');
  ctx.drawImage(picture, 0, 0, 64, 32);
  const pixels = ctx.getImageData(12, 8, 40, 16).data;
  let sum = 0;
  for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]! + pixels[i + 1]! + pixels[i + 2]!;
  return sum / (40 * 16 * 3);
}

test('Edinburgh clock, lighting, saved sliders and live frame costs', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/WebGPU initialization failed|WebGPU device lost|GPUValidationError/.test(m.text()))
      errors.push(m.text().slice(0, 2000));
  });
  const asset = page.waitForResponse('**/lamps.bin');
  await page.goto('/');
  const lamps = await asset;
  expect(lamps.ok()).toBe(true);
  // One 24-byte light per council column, with no secondary district lights.
  const columns = new Set<number>();
  for (let i = 0; i < streetGroupCount; i++) {
    const data = gunzipSync(readFileSync(join(cityWeb, 'streets-' + i + '.dat')));
    const group = JSON.parse(data.toString()) as StreetGroup;
    for (const rows of Object.values(group.fixtures!))
      for (const [id, kind] of rows) if (kind === 'street_lamp') columns.add(id);
  }
  // Stages carry the council fitting report. Check each accepted ID,
  // including wall brackets, and exclude every unresolved observation.
  const stage = process.env.CITY_STREET_STAGE;
  if (stage) {
    const report = JSON.parse(readFileSync(join(stage, 'fixture-report.json'), 'utf8')) as {
      placements: [number, string, string, number, number, number | null][];
    };
    const sites = report.placements.filter(([, kind]) => kind === 'street_lamp');
    const fitted = sites.filter((row) => row[5] !== null);
    expect(sites.length).toBeGreaterThan(57000);
    expect(columns.size).toBeGreaterThan(sites.length * 0.95);
    expect(columns).toEqual(new Set(fitted.map(([id]) => id)));
  } else {
    expect(columns.size).toBe(56015);
  }
  expect(gunzipSync(await lamps.body()).length).toBe(columns.size * 24);
  await expect(page.locator('#status')).toBeHidden();
  const toggle = page.getByRole('button', { name: 'Time settings' });
  const clock = page.locator('#clock-panel');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(clock).toBeHidden();
  await toggle.click();
  const date = page.getByLabel('Edinburgh date', { exact: true });
  const time = page.getByLabel('Edinburgh time', { exact: true });
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(date).toHaveValue('2026-06-21');
  await expect(time).toHaveValue('13:15');
  await expect(page.locator('#clock-zone')).toHaveText('BST');
  await expect(page.locator('#clock-play')).toHaveAttribute('aria-label', 'Play time');
  await page.waitForTimeout(800);
  const day = await page.screenshot({ path: info.outputPath('day.png') });
  await date.fill('2026-12-21');
  await time.fill('20:00');
  await expect(page.locator('#clock-zone')).toHaveText('GMT');
  await toggle.click();
  await expect(clock).toBeHidden();
  await page.waitForTimeout(400);
  const night = await page.screenshot({ path: info.outputPath('night.png') });
  expect(await brightness(day)).toBeGreaterThan((await brightness(night)) + 10);
  expect(errors).toEqual([]);
  await toggle.click();
  await expect(date).toHaveValue('2026-12-21');
  await expect(time).toHaveValue('20:00');
  await page.locator('#clock-play').click();
  await expect(time).not.toHaveValue('20:00');
  await page.locator('#clock-play').click();
  await page.locator('#clock-live').click();
  await expect(page.locator('#clock-live')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#render-toggle').click();
  await expect(clock).toBeHidden();
  const profile = page.locator('#render-settings select').first();
  for (const p of ['Performance', 'Ultra', 'Cinematic', 'Ultra']) await profile.selectOption(p);
  const effect = page.locator('#render-settings [data-setting="4"]');
  await effect.focus();
  await effect.press('ArrowLeft');
  await expect(profile).toHaveValue('Custom');
  await expect(effect).toHaveValue('1');
  const slow = page.getByLabel('Slow frames');
  for (const p of ['Resolution first', 'Effects first', 'Fixed quality', 'Automatic'])
    await slow.selectOption(p);
  await page.locator('#render-toggle').click();
  await page.keyboard.press('F3');
  await expect(page.locator('#frame-summary')).toContainText(/\d+ FPS/);
  const rows = page.locator('#frame-rows button');
  await expect(rows.first()).toBeVisible();
  const readings = await rows
    .locator('span')
    .evaluateAll((nodes) => nodes.map((n) => parseFloat(n.textContent!)));
  expect(readings).toEqual(readings.slice().sort((a, b) => b - a));
  await rows.filter({ hasText: 'CPU update' }).click();
  await expect(page.locator('#frame-slider input')).toBeVisible();
  await page.screenshot({ path: info.outputPath('hud.png') });
  await page.keyboard.press('Escape');
  await expect(page.locator('#frame-slider input')).toHaveCount(0);
  await page.locator('#frame-summary').click();
  await expect(page.locator('#frame-rows')).toBeHidden();
  await page.keyboard.press('F3');
  await page.reload();
  await expect(clock).toBeHidden();
  await toggle.click();
  await expect(date).toHaveValue('2026-06-21');
  await expect(time).toHaveValue('13:15');
  await expect(page.locator('#clock-live')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#render-toggle').click();
  await expect(profile).toHaveValue('Custom');
  await expect(effect).toHaveValue('1');
  expect(errors).toEqual([]);
});
test('No timer queries and touch-sized clock controls', async ({ browser }, info) => {
  const page = await newPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    timezoneId: 'America/Los_Angeles',
  });
  await page.addInitScript(() => {
    const has = Object.getOwnPropertyDescriptor(GPUSupportedFeatures.prototype, 'has')!
      .value as typeof GPUSupportedFeatures.prototype.has;
    GPUSupportedFeatures.prototype.has = function (feature) {
      return feature !== 'timestamp-query' && has.call(this, feature);
    };
  });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  await expect(page.getByLabel('Profile', { exact: true })).toHaveValue('Balanced');
  const toggle = page.locator('#clock-toggle');
  await toggle.tap();
  const slider = page.getByLabel('Time of day');
  await expect(slider).toHaveValue('795');
  await slider.press('ArrowRight');
  await expect(page.getByLabel('Edinburgh time')).toHaveValue('13:16');
  await page.screenshot({ path: info.outputPath('mobile-clock.png') });
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(slider).toBeHidden();
  await page.locator('#render-toggle').tap();
  await page.locator('#render-stats').tap();
  await page.locator('#render-toggle').tap();
  await expect(page.locator('#frame-rows')).toContainText('GPU timing unavailable');
  await page.screenshot({ path: info.outputPath('mobile.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  await toggle.tap();
  await expect(page.getByLabel('Edinburgh time')).toHaveValue('13:16');
  await expect(page.locator('#clock-panel')).toBeInViewport({ ratio: 1 });
  await toggle.tap();
  await expect(slider).toBeHidden();
  await page.close();
});

test('Shared views keep the receiving clock and graphics', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  const live = page.locator('#clock-live');
  const play = page.locator('#clock-play');
  const date = page.getByLabel('Edinburgh date', { exact: true });
  const time = page.getByLabel('Edinburgh time', { exact: true });
  const toggle = page.locator('#clock-toggle');
  const menu = page.locator('#render-toggle');
  const profile = page.locator('#render-settings select').first();
  await menu.click();
  await profile.selectOption('Performance');
  await menu.click();
  const open = async (hash: string) => {
    await page.evaluate((value) => {
      location.hash = value;
    }, hash);
  };
  await toggle.click();
  await live.click();
  await toggle.click();
  await open(fixtures.drone);
  await expect(page.locator('main')).toHaveAttribute('data-drone', '');
  await toggle.click();
  await expect(live).toHaveAttribute('aria-pressed', 'true');
  await date.fill('2026-12-21');
  await time.fill('03:00');
  await page.keyboard.press('Escape');
  await expect(page.locator('main')).toHaveAttribute('data-drone', '');
  await expect(time).toBeHidden();
  await open(fixtures.map);
  await expect(page.locator('main')).not.toHaveAttribute('data-walking', '');
  await toggle.click();
  await expect(date).toHaveValue('2026-12-21');
  await expect(time).toHaveValue('03:00');
  await play.click();
  await toggle.click();
  await open(fixtures.walk);
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await toggle.click();
  await expect(play).toHaveAttribute('aria-label', 'Pause time');
  await expect(date).toHaveValue('2026-12-21');
  await menu.click();
  await expect(profile).toHaveValue('Performance');
});

test('Castle gate keeps its normal wash except on the documented blue evening', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/WebGPU initialization failed|WebGPU device lost|GPUValidationError/.test(m.text()))
      errors.push(m.text().slice(0, 1000));
  });
  // Fixed flight camera on the Esplanade, looking west at the actual gate.
  const castle = page.waitForResponse('**/castle.dat');
  const gate = encodeView(city, {
    ...decodeView(city, fixtures.drone)!,
    x: 2815,
    y: 114.68,
    z: -993,
    bearing: -1.705,
    pitch: 0.09,
  });
  await page.goto('/' + gate);
  expect((await castle).ok()).toBe(true);
  await expect(page.locator('main')).toHaveAttribute('data-drone', '');
  await expect(page.locator('#status')).toBeHidden();
  const sample = async (day: string, name = day) => {
    const toggle = page.locator('#clock-toggle');
    await toggle.click();
    await page.getByLabel('Edinburgh date', { exact: true }).fill(day);
    await page.getByLabel('Edinburgh time', { exact: true }).fill('20:00');
    await toggle.click();
    await page.waitForTimeout(550);
    const picture = await loadImage(
      await page.screenshot({ path: info.outputPath(name + '.png') }),
    );
    const ctx = createCanvas(160, 100).getContext('2d');
    ctx.drawImage(picture, 0, 0, 160, 100);
    const pixels = ctx.getImageData(50, 32, 60, 25).data;
    let blue = 0,
      warm = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i]!,
        b = pixels[i + 2]!;
      if (b > 90 && b > r * 1.6) blue++;
      if (r > 90 && r > b * 1.2) warm++;
    }
    return { blue, warm };
  };
  const ordinary = await sample('2026-11-30');
  const event = await sample('2020-11-30');
  const restored = await sample('2026-11-30', 'restored');
  expect(errors).toEqual([]);
  expect(event.blue).toBeGreaterThan(ordinary.blue + 45);
  expect(ordinary.warm).toBeGreaterThan(event.warm + 45);
  expect(restored.warm).toBeGreaterThan(event.warm + 45);
  expect(restored.blue).toBeLessThan(event.blue - 45);
});
