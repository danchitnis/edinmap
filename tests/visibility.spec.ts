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
    if (e.text().includes('Shader Error')) errors.push(e.text());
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
