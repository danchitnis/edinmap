import { test, expect, type Page } from '@playwright/test';

async function loaded(page: Page) {
  await expect(page.locator('#status')).toBeHidden();
  await expect(page.locator('#spacing')).toHaveText(/m grid/);
}

test('streaming, controls, temporary cache and named streets', async ({ page }) => {
  const errors: string[] = [];
  const invalid: string[] = [];
  let lidar = 0,
    streets = 0,
    bytes = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (response) => {
    if (response.url().includes('tiles.openfreemap.org')) streets++;
    if (!response.url().endsWith('.tif')) return;
    lidar++;
    if (
      !/^bytes=\d+-\d+$/.test(response.request().headers()['range'] ?? '') ||
      response.status() !== 206
    ) {
      invalid.push(response.url());
    }
    bytes += Number(response.headers()['content-length'] ?? 0);
  });
  const start = Date.now();
  await page.goto('/#city');
  await expect(page.getByText('Edinburgh Castle', { exact: true })).toBeVisible();
  const first = Date.now() - start;
  await loaded(page);
  console.log(
    'First castle label',
    first,
    'ms. Overview',
    Date.now() - start,
    'ms,',
    bytes,
    'bytes in',
    lidar,
    'ranges',
  );
  expect(streets).toBe(0);
  expect(bytes).toBeGreaterThan(5_000_000);
  expect(bytes).toBeLessThan(9_000_000);
  const terrainCount = lidar;
  await page.locator('#dsm').click();
  await expect.poll(() => lidar).toBeGreaterThan(terrainCount);
  await loaded(page);
  const total = lidar;
  await page.locator('#dtm').click();
  await page.locator('#scale').press('End');
  await expect(page.locator('output')).toHaveText('10.0×');
  await page.locator('#scale').press('Home');
  await expect(page.locator('output')).toHaveText('1.0×');
  await page.locator('#streets').click();
  await expect(page.locator('#street-names')).toContainText('M8');
  expect(lidar).toBe(total);
  await page.getByText('Edinburgh Castle', { exact: true }).click();
  await expect(page.locator('#street-names')).toContainText('Princes Street');
  await expect(page.locator('#spacing')).toHaveText('1 m grid');
  await loaded(page);
  await page.locator('#in').click();
  await expect(page.locator('#spacing')).toHaveText('0.5 m grid');
  await loaded(page);
  const closeCount = lidar;
  await page.locator('#scale').press('End');
  await page.waitForTimeout(250);
  expect(lidar).toBe(closeCount);
  await page.locator('#dsm').click();
  await expect.poll(() => lidar).toBeGreaterThan(closeCount);
  await expect(page.locator('#spacing')).toHaveText('0.5 m grid');
  await loaded(page);
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  await page.locator('#streets').click();
  await expect(page.locator('#street-names')).toBeEmpty();
  await page.locator('#home').click();
  await loaded(page);
  const azimuth = await page.locator('#compass').getAttribute('style');
  await page.mouse.move(400, 490);
  await page.mouse.down();
  await page.mouse.move(590, 450, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('#compass')).not.toHaveAttribute('style', azimuth ?? '');
  const beforeReload = lidar;
  await page.reload();
  await loaded(page);
  expect(lidar).toBeGreaterThan(beforeReload);
  await expect(page.locator('#dtm')).toHaveAttribute('aria-pressed', 'true');
  expect(invalid).toEqual([]);
  expect(errors).toEqual([]);
});

test('rejects full files, retries, then preserves the overview during an outage', async ({
  page,
}) => {
  await page.route('**/*.tif', (route) =>
    route.fulfill({ status: 200, body: 'full response rejected' }),
  );
  await page.goto('/#city');
  await expect(page.locator('#message')).toHaveText('Could not load LiDAR');
  await page.unroute('**/*.tif');
  await page.locator('#retry').click();
  await loaded(page);
  await page.route('**/*.tif', (route) => route.abort());
  await page.getByText('Edinburgh Castle', { exact: true }).click();
  await expect(page.locator('#message')).toHaveText('Some data unavailable');
  await expect(page.locator('#spacing')).toHaveText('16 m grid');
  await page.unroute('**/*.tif');
  await page.locator('#retry').click();
  await loaded(page);
  await expect(page.locator('#spacing')).toHaveText('1 m grid');
});

test('compact layout keeps touch controls accessible', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.goto('/#city');
  await loaded(page);
  await page.locator('#streets').tap();
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  await page.locator('#places').tap();
  await expect(page.locator('#markers')).toBeHidden();
  await page.locator('#about').tap();
  await expect(page.locator('dialog')).toBeVisible();
  await page.locator('#close').tap();
  await expect(page.locator('dialog')).toBeHidden();
  await page.close();
});

test('touch profile works without streets and snaps after retry', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const tiles = 'https://tiles.openfreemap.org/**';
  await page.route(tiles, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#road-name')).toHaveText('Straight ahead');
  await expect(page.locator('#grade')).toBeVisible();
  await page.unroute(tiles);
  await page.locator('#street-notice').tap();
  await expect(page.locator('#road-name')).toHaveText('The Mound');
  const grade = page.locator('#grade');
  await expect(grade).toHaveText(/^\+[5-7]\.\d%$/);
  const uphill = await grade.innerText();
  await page.locator('#reverse').tap();
  await expect(grade).toHaveText(uphill.replace('+', '−'));
  await page.locator('#reverse').tap();
  await page.locator('#advance').tap();
  await expect(grade).not.toHaveText(uphill);
  await page.close();
});

test('street profile follows ground through reverse, steps, 10× and surface', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('#road-name')).toHaveText('The Mound');
  await loaded(page);
  const grade = page.locator('#grade');
  const measured = await grade.innerText();
  expect(measured).toMatch(/^\+[5-7]\.\d%$/);
  const profile = await page.locator('#profile').getAttribute('points');
  await page.locator('#advance').click();
  await expect(grade).not.toHaveText(measured);
  await page.locator('#back').click();
  await expect(grade).toHaveText(measured);
  await page.locator('#reverse').click();
  await expect(grade).toHaveText(measured.replace('+', '−'));
  await expect(page.locator('#rise')).toContainText('fall');
  await page.locator('#reverse').click();
  await page.locator('#scale').press('End');
  await expect(page.locator('output')).toHaveText('10.0×');
  await page.locator('#dsm').click();
  await loaded(page);
  await expect(grade).toHaveText(measured);
  await expect(page.locator('#profile')).toHaveAttribute('points', profile!);
  await page.locator('#city-view').click();
  await loaded(page);
  await expect(page.locator('#measure')).toBeHidden();
  await page.locator('canvas').click({ position: { x: 730, y: 355 } });
  await expect(page.locator('#grade')).toBeVisible();
  expect(errors).toEqual([]);
});
