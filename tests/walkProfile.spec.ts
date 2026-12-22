import { test, expect } from './offline/browser.ts';

test('Bell’s Brae slows the uphill walk and reverses the gradient on the way back', async ({
  page,
}, info) => {
  test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
  await page.goto('/#pilot=324195.83,673936.63,40,-1.49,95');
  await expect(page.locator('#status')).toBeHidden();
  const hud = page.locator('#walk-profile');
  const grade = page.locator('#walk-gradient');
  const speed = page.locator('#walk-pace');
  await expect(hud).toBeHidden();
  await page.locator('#walk').click();
  await expect(hud).toBeVisible();
  await expect(grade).toHaveText(/^\+\d+\.\d%$/);
  await expect(speed).toHaveText('0.0 m/s');
  await expect(page.locator('#walk-line')).toHaveAttribute('d', /L110,22\.0/);
  await page.keyboard.down('w');
  await expect.poll(async () => Number.parseFloat(await speed.innerText())).toBeGreaterThan(0);
  await expect.poll(async () => Number.parseFloat(await speed.innerText())).toBeLessThan(2.6);
  await page.screenshot({ path: info.outputPath('uphill.png') });
  await page.keyboard.up('w');
  await page.keyboard.down('s');
  await expect(grade).toHaveText(/^-\d+\.\d%$/);
  await expect.poll(async () => Number.parseFloat(await speed.innerText())).toBeGreaterThan(2.6);
  await page.screenshot({ path: info.outputPath('downhill.png') });
  await page.keyboard.up('s');
  await expect(speed).toHaveText('0.0 m/s');
  await expect(grade).toHaveText(/^\+/);
  await page.keyboard.press('Escape');
  await expect(hud).toBeHidden();
});
