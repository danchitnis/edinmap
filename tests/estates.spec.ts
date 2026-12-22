import { test, expect } from './offline/browser.ts';

test('Lochiel Avenue at street level and at true terrain scale', async ({ page }, info) => {
  test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => {
    if (e.text().includes('Shader Error')) errors.push(e.text());
  });
  await page.goto('/#pilot=327150.5,667434,132,0.06,90');
  await page.locator('#layers').click();
  await page.locator('#buildings').click();
  await page.locator('#satellite').click();
  await page.locator('#scale').press('Home');
  await page.locator('#close-layers').click();
  await expect(page.locator('#status')).toBeHidden();
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('aerial.png') });
  await page.locator('#walk').click();
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await page.waitForTimeout(1200);
  await page.screenshot({ path: info.outputPath('street.png') });
  await page.keyboard.down('w');
  await page.waitForTimeout(5500);
  await page.keyboard.up('w');
  await page.screenshot({ path: info.outputPath('crest.png') });
  await expect(page.locator('#walk-hint')).not.toContainText('blocked');
  await expect(page.locator('#city-notice')).toBeHidden();
  expect(errors).toEqual([]);
});
