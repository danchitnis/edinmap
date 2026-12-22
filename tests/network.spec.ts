import { test, expect } from './offline/browser.ts';

test('The info menu switches all three map views', async ({ page }, info) => {
  await page.goto('/');
  for (const [mode, buildings] of [
    ['satellite', 'true'],
    ['elevation', 'false'],
    ['slope-view', 'false'],
  ] as const) {
    await page.locator('#about').click();
    await expect(page.locator('dialog [data-view]')).toHaveCount(3);
    if (mode === 'satellite') {
      const previews = page.locator('dialog [data-view] img');
      await expect(previews).toHaveCount(3);
      for (const name of ['slope', 'terrain', 'buildings']) {
        await expect(page.locator(`dialog img[src="/views/${name}.jpg"]`)).toHaveJSProperty(
          'naturalWidth',
          480,
        );
      }
      await page.screenshot({ path: info.outputPath('modes.png') });
    }
    await page.locator('[data-view="' + mode + '"] img').click();
    await expect(page.locator('dialog')).toBeHidden();
    await expect(page.locator('#' + mode)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', buildings);
  }
});

test('All three map previews fit a narrow screen', async ({ page }, info) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  await page.locator('#about').click();
  const previews = page.locator('dialog [data-view] img');
  for (const preview of await previews.all()) {
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(preview).toHaveJSProperty('naturalWidth', 480);
  }
  await page.screenshot({ path: info.outputPath('mobile-modes.png') });
});

for (const [name, target] of [
  ['crossings', '312550,679500,5,0,5100'],
  ['suspension', '312533,679590,63,1.52,1700'],
  ['stays', '312015,679990,58,-1.8,1700'],
  ['loch', '328210,672456,40,0,1150'],
  ['cantilever', '313486,679540,52,1.45,1100'],
  ['railway', '325078,673634,47,1.55,90'],
  ['footpath', '312549,679607,63,-0.048,155'],
] as const)
  test(name + ' in 3D', async ({ page }, info) => {
    test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('Shader Error')) errors.push(m.text());
    });
    const water = page.waitForResponse('**/water.dat');
    await page.goto('/#pilot=' + target);
    expect((await water).ok()).toBe(true);
    const tracks = name === 'railway' ? page.waitForResponse('**/tracks.dat') : undefined;
    await page.locator('#about').click();
    await page.locator('[data-view="satellite"]').click();
    if (tracks) expect((await tracks).ok()).toBe(true);
    await page.locator('#layers').click();
    await page.locator('#scale').press('Home');
    await page.locator('#close-layers').click();
    await expect(page.locator('#status')).toBeHidden();
    if (name === 'footpath') {
      await page.locator('#walk').click();
      await expect(page.locator('#walk-hint')).toContainText('WASD');
    }
    await page.waitForTimeout(1700);
    await page.screenshot({ path: info.outputPath(name + '.png') });
    expect(errors).toEqual([]);
  });
