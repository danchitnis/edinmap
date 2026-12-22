import { test, expect } from './offline/browser.ts';
test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
for (const [place, location] of [
  ['drawbridge', '325263,673487,109.7,1.687,106'],
  ['portcullis', '325186,673510,117.7,0.94,92'],
  ['stairs', '325156.5,673531,119.2,-2.48,102'],
  ['foog', '325129,673467,128.3,-0.43,109'],
  ['arch', '325242,673484.3,111.4,1.64,92'],
  ['castle', '325197,673479,125,1.37,213'],
] as const)
  test('Castle reconstruction ' + place, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('Shader Error')) errors.push(m.text());
    });
    const asset = page.waitForResponse((response) =>
      response.url().endsWith('/city/v1/castle.dat'),
    );
    await page.goto('/#pilot=' + location);
    await page.locator('#about').click();
    await page.locator('[data-view="satellite"]').click();
    expect((await asset).ok()).toBe(true);
    await page.locator('#layers').click();
    await page.locator('#scale').press('Home');
    await page.locator('#close-layers').click();
    await expect(page.locator('#status')).toBeHidden();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(place + '.png') });
    if (place !== 'castle') {
      await page.locator('#walk').click();
      await expect(page.locator('#walk-hint')).toContainText('WASD');
      await page.waitForTimeout(1400);
      await page.screenshot({ path: info.outputPath(place + '-walk.png') });
    }
    if (place === 'drawbridge') {
      await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await expect
        .poll(async () => Number.parseFloat(await page.locator('#walk-pace').innerText()))
        .toBeGreaterThan(0);
      await page.waitForTimeout(7700);
      await expect(page.locator('#walk-hint')).not.toContainText('blocked');
      await page.keyboard.up('w');
      await page.keyboard.up('Shift');
      await page.screenshot({ path: info.outputPath('past-gate.png') });
    }
    await expect(page.locator('#city-notice')).toBeHidden();
    expect(errors).toEqual([]);
  });
