import { test, expect } from './offline/browser.ts';

test('Walking visibility follows the view from Arthur’s Seat', async ({ page }, info) => {
  test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
  const ids = new Set<number>();
  const errors: string[] = [];
  page.on('request', (r) => {
    const match = /\/city\/v1\/(\d+)\.bin/.exec(r.url());
    if (match) ids.add(Number(match[1]));
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.text().includes('WebGPU ')) errors.push(e.text());
  });
  await page.goto('/#pilot=327529,672946,250,1.3,180');
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#walk').click();
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Walk settings' }).click();
  const slider = page.getByRole('slider', { name: 'Visibility' });
  await expect(slider).toHaveAttribute('aria-valuetext', '500 m');
  await page.screenshot({ path: info.outputPath('near.png') });
  expect(ids.has(425)).toBe(false);
  await slider.fill('5000');
  await expect(slider).toHaveAttribute('aria-valuetext', '5 km');
  await expect.poll(() => ids.has(425)).toBe(true); // Old Town, west
  await expect(page.locator('#status')).toBeHidden();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('far.png') });
  expect(ids.has(417)).toBe(false); // Over 6 km west
  await slider.press('End');
  await expect(slider).toHaveAttribute('aria-valuetext', '10 km');
  await expect.poll(() => ids.has(417)).toBe(true);
  await expect(page.locator('#status')).toBeHidden();
  await page.waitForTimeout(3000);
  await page.screenshot({ path: info.outputPath('horizon.png') });
  expect(ids.has(308)).toBe(false); // north of the summit
  await page.locator('#walk-adjust').click();
  await page.locator('#compass').click();
  await expect.poll(() => ids.has(308)).toBe(true);
  await expect(page.locator('#city-notice')).toBeHidden();
  expect(errors).toEqual([]);
});

test('One visibility slider follows the car, drone and walking cameras', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let requests = 0;
  await page.route(/WMSServer\?/, async (route) => {
    requests++;
    await route.fulfill({ status: 403, headers: { 'access-control-allow-origin': '*' } });
  });
  await page.goto('/?demo=car');
  await expect(page.locator('#car-speed')).toContainText('mph');
  await expect.poll(() => requests).toBeGreaterThan(0);
  const retry = page.locator('#vhr-notice');
  await expect(retry).toBeHidden();
  await page.getByRole('button', { name: 'Driving settings' }).click();
  const slider = page.getByRole('slider', { name: 'Visibility' });
  await expect(page.locator('#walking-fields')).toBeHidden();
  await expect(retry).toBeVisible();
  const before = requests;
  await retry.click();
  await expect.poll(() => requests).toBeGreaterThan(before);
  await slider.fill('5000');
  await page.screenshot({ path: info.outputPath('driving-settings.png') });
  await page.locator('#car-view').click();
  await expect(slider).toHaveValue('5000');
  for (const [mode, label, value, next] of [
    ['drone', 'Drone', '5000', '3500'],
    ['walk', 'Walk', '3500', '700'],
    ['car', 'Driving', '700', '1000'],
  ] as const) {
    await page.locator('#' + mode).click();
    await page.getByRole('button', { name: label + ' settings' }).click();
    await expect(slider).toHaveValue(value);
    await expect(page.locator('#walking-fields')).toBeVisible({ visible: mode === 'walk' });
    await slider.fill(next);
  }
  await page.locator('#walk-exit').click();
  await page.locator('#settings').click();
  await expect(slider).toHaveValue('1000');
  await slider.fill('1200');
  await page.locator('#close-settings').click();
  await page.locator('#walk').click();
  await page.locator('#walk-adjust').click();
  await expect(slider).toHaveValue('1200');
});
