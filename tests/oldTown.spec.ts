import { test, expect } from './offline/browser.ts';
test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
const sites = [
  { name: 'Cowgate', location: [325636, 673430, 70, -1.27, 155] },
  { name: 'Terrace', location: [325526, 673478, 79, 0, 178] },
  { name: 'Boardwalk', location: [325385, 673440, 86, -2.75, 135] },
  { name: 'South', location: [325954, 673485, 64, -1.31, 160] },
  { name: 'Merchant', location: [325655, 673371, 76, -1.21, 160] },
];
for (const { name, location } of sites) {
  test('Old Town ' + name, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('Shader Error')) errors.push(m.text());
    });
    await page.goto('/#pilot=' + location.join(','));
    await page.locator('#layers').click();
    await page.locator('#buildings').click();
    await page.locator('#satellite').click();
    await page.locator('#scale').press('Home');
    await page.locator('#close-layers').click();
    await expect(page.locator('#status')).toBeHidden({ timeout: 45000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: info.outputPath('aerial.png') });
    await page.locator('#walk').click();
    await expect(page.locator('#walk-hint')).toContainText('WASD', { timeout: 45000 });
    await page.waitForTimeout(1000);
    await page.screenshot({ path: info.outputPath('street.png') });
    if (['Cowgate', 'South', 'Merchant'].includes(name)) {
      await page.keyboard.down('Shift');
      await page.keyboard.down('w');
      await page.waitForTimeout(9600);
      await page.keyboard.up('w');
      await page.keyboard.up('Shift');
      await expect(page.locator('#walk-hint')).not.toContainText('blocked');
      await page.screenshot({ path: info.outputPath('exit.png') });
    }
    await expect(page.locator('#city-notice')).toBeHidden();
    expect(errors).toEqual([]);
  });
}
