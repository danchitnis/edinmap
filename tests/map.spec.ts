import { newPage, test, expect, type Page } from './offline/browser.ts';

async function loaded(page: Page) {
  await expect(page.locator('#status')).toBeHidden();
  await expect(page.locator('#spacing')).toHaveText(/m grid/);
}

test('streaming, controls, temporary cache and named streets', async ({ page }) => {
  const errors: string[] = [];
  const invalid: string[] = [];
  let imagery = 0,
    lidar = 0,
    streets = 0,
    surface = 0,
    bytes = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (response) => {
    if (response.url().includes('tiles.openfreemap.org')) streets++;
    if (!response.url().endsWith('.tif')) return;
    if (response.url().includes('_DSM_')) surface++;
    if (response.url().endsWith('TCI.tif')) imagery++;
    else lidar++;
    if (
      !/^bytes=\d+-\d+$/.test(response.request().headers()['range'] ?? '') ||
      response.status() !== 206
    ) {
      invalid.push(response.url());
    }
    if (!response.url().endsWith('TCI.tif'))
      bytes += Number(response.headers()['content-length'] ?? 0);
  });
  const start = Date.now();
  await page.goto('/#city');
  await loaded(page);
  console.log('Overview', Date.now() - start, 'ms,', bytes, 'bytes in', lidar, 'ranges');
  expect(surface).toBe(0);
  await expect.poll(() => streets).toBeGreaterThan(0);
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  expect(imagery).toBe(0);
  await expect(page.locator('.ticks.grade-ticks')).toBeVisible();
  await expect(page.locator('#slope-view')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#satellite')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#streets')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#places, #markers')).toHaveCount(0);
  expect(bytes).toBeGreaterThan(4_000_000);
  expect(bytes).toBeLessThan(10_000_000);
  const total = lidar;
  await page.locator('#layers').click();
  await page.locator('#satellite').click();
  await expect.poll(() => imagery).toBeGreaterThan(1);
  await expect(page.locator('.legend')).toBeHidden();
  await page.locator('#slope-view').click();
  await page.locator('#scale').press('End');
  await expect(page.locator('output[for="scale"]')).toHaveText('10.0×');
  await page.locator('#scale').press('Home');
  await expect(page.locator('output[for="scale"]')).toHaveText('1.0×');
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  expect(lidar).toBe(total);
  await page.locator('#layers').click();
  for (let i = 0; i < 7; i++) await page.locator('#in').click();
  await expect(page.locator('#spacing')).toHaveText('0.5 m grid');
  await loaded(page);
  const closeCount = lidar;
  await page.locator('#layers').click();
  await page.locator('#scale').press('End');
  await page.waitForTimeout(250);
  expect(lidar).toBe(closeCount);
  await page.locator('#buildings').click();
  await expect.poll(() => surface).toBeGreaterThan(0);
  await expect(page.locator('#spacing')).toHaveText('0.5 m grid');
  await loaded(page);
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  await page.locator('#streets').click();
  await expect(page.locator('#street-names')).toBeEmpty();
  await page.locator('#home').click();
  await loaded(page);
  const azimuth = await page.locator('#compass').getAttribute('style');
  await page.mouse.move(400, 490);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(590, 450, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('#compass')).not.toHaveAttribute('style', azimuth ?? '');
  const beforeReload = lidar;
  await page.reload();
  await loaded(page);
  expect(lidar).toBeGreaterThan(beforeReload);
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
  expect(invalid).toEqual([]);
  expect(errors).toEqual([]);
});

test('rejects full files, retries, then preserves the overview during an outage', async ({
  page,
}) => {
  await page.route('**/*.tif', (route) =>
    route.request().url().includes('TCI')
      ? route.fallback()
      : route.fulfill({ status: 200, body: 'full response rejected' }),
  );
  await page.goto('/#city');
  await expect(page.locator('#message')).toHaveText('Could not load LiDAR');
  await page.unroute('**/*.tif');
  await page.locator('#retry').click();
  await loaded(page);
  await page.route('**/*.tif', (route) => route.abort());
  for (let i = 0; i < 3; i++) await page.locator('#in').click();
  await page.waitForTimeout(680);
  await expect(page.locator('#message')).toHaveText('Some data unavailable');
  await expect(page.locator('#spacing')).toHaveText('16 m grid');
  await page.unroute('**/*.tif');
  await page.locator('#retry').click();
  await loaded(page);
  await expect(page.locator('#spacing')).toHaveText(/^[248] m grid$/);
});

test('compact layout keeps touch controls accessible', async ({ browser }) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
  await page.goto('/#city');
  await loaded(page);
  await page.locator('#layers').tap();
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  await page.locator('#buildings').tap();
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#about').tap();
  await expect(page.locator('dialog')).toBeVisible();
  await page.locator('#close').tap();
  await expect(page.locator('dialog')).toBeHidden();
  await page.close();
});

test('free touch measurement stays put when streets become available', async ({ browser }) => {
  const page = await newPage(browser, { viewport: { width: 390, height: 844 }, hasTouch: true });
  const tiles = 'https://tiles.openfreemap.org/**';
  await page.route(tiles, (route) => route.abort());
  await page.goto('/#waverley');
  await loaded(page);
  await expect(page.locator('#measure')).toBeHidden();
  await page.locator('#measure-tool').tap();
  await page.touchscreen.tap(110, 450);
  await expect(page.locator('#start-point')).toBeVisible();
  await expect(page.locator('#hint')).toHaveText('Choose an end point');
  await page.touchscreen.tap(261, 335);
  await expect(page.locator('#end-point')).toBeVisible();
  await expect(page.locator('#grade')).toBeVisible();
  const result = await page.locator('.readout').innerText();
  const path = await page.locator('#transect').getAttribute('d');
  await expect(page.locator('#street-notice')).toBeVisible();
  await page.unroute(tiles);
  await page.locator('#street-notice').tap();
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  expect(await page.locator('.readout').innerText()).toBe(result);
  await expect(page.locator('#transect')).toHaveAttribute('d', path!);
  await page.locator('#clear').tap();
  await expect(page.locator('#hint')).toHaveText('Choose a start point');
  await expect(page.locator('#start-point')).toBeHidden();
  await expect(page.locator('#end-point')).toBeHidden();
  await page.close();
});

test('A to B uses true ground across views and scale changes, without moving the camera', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/#waverley');
  await loaded(page);
  await expect(page.locator('#measure')).toBeHidden();
  await expect(page.locator('#street-names .road').first()).toBeVisible();
  await expect(page.locator('.ticks.grade-ticks')).toBeVisible();
  await expect(page.locator('#perspective')).toHaveText('2D');
  await expect(page.locator('#scale')).toHaveValue('3');
  await expect(page.locator('output[for="scale"]')).toHaveText('3.0×');
  const oldTown = page.locator('#street-names').getByText('Old Town', { exact: true });
  await expect(oldTown).toBeVisible();
  const box = (await oldTown.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect((box.x + box.width / 2) / viewport.width).toBeCloseTo(0.5, 1);
  expect((box.y + box.height / 2) / viewport.height).toBeCloseTo(0.49, 1);
  const initial = await page.locator('#spacing').innerText();
  await page.locator('#measure-tool').click();
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
  await page.mouse.click(620, 493);
  await page.mouse.click(855, 345);
  const grade = page.locator('#grade');
  await expect(grade).toHaveText(/^[+−][0-9.]+%$/);
  const measured = await grade.innerText();
  const run = await page.locator('#distance').innerText();
  expect(run).toMatch(/A → B · (?:[0-9]{3}\.\d m|[0-9]\.\d{2} km)/);
  const profile = await page.locator('#profile').getAttribute('d');
  expect(profile).toContain('L');
  await page.locator('#reverse').click();
  await expect(grade).toHaveText((measured.startsWith('+') ? '−' : '+') + measured.slice(1));
  await expect(page.locator('#distance')).toHaveText(run);
  await page.locator('#reverse').click();
  await expect(grade).toHaveText(measured);
  await page.locator('#layers').click();
  await page.locator('#scale').press('End');
  await expect(page.locator('output[for="scale"]')).toHaveText('10.0×');
  await page.locator('#buildings').click();
  await page.locator('#satellite').click();
  await expect(page.locator('.legend')).toBeHidden();
  await loaded(page);
  await expect(grade).toHaveText(measured);
  await expect(page.locator('#profile')).toHaveAttribute('d', profile!);
  await page.locator('#measure-tool').click();
  await expect(page.locator('#measure')).toBeHidden();
  await expect(page.locator('#satellite')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(730, 355);
  await page.waitForTimeout(400);
  await expect(page.locator('#measure')).toBeHidden();
  await expect(page.locator('#spacing')).toHaveText(initial);
  expect(errors).toEqual([]);
});

test('browse, rotate, switch perspective and exit Measure without resetting the camera', async ({
  page,
}) => {
  await page.goto('/#waverley');
  await loaded(page);
  const compass = page.locator('#compass');
  await page.mouse.click(495, 335);
  await page.waitForTimeout(400);
  await expect(page.locator('#measure')).toBeHidden();
  await page.locator('#measure-tool').click();
  await page.mouse.click(615, 410);
  const anchor = page.locator('#start-point');
  await expect(anchor).toBeVisible();
  const before = await anchor.boundingBox();
  const north = await compass.getAttribute('style');
  await page.mouse.move(460, 410);
  await page.mouse.down();
  await page.mouse.move(545, 410, { steps: 6 });
  await page.mouse.up();
  await expect
    .poll(async () => (await anchor.boundingBox())?.x ?? 0)
    .toBeGreaterThan(before!.x + 50);
  await expect(compass).toHaveAttribute('style', north!);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(595, 430, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(compass).not.toHaveAttribute('style', north!);
  await loaded(page);
  const angle = await compass.getAttribute('style');
  const position = await anchor.boundingBox();
  await page.locator('#perspective').click();
  await expect(page.locator('#perspective')).toHaveText('3D');
  await page.locator('#perspective').click();
  await expect(page.locator('#perspective')).toHaveText('2D');
  await expect
    .poll(async () => Math.abs((await anchor.boundingBox())!.y - position!.y))
    .toBeLessThan(2);
  await page.locator('#layers').click();
  await page.locator('#elevation').click();
  await page.locator('#layers').click();
  await page.locator('#clear').click();
  await expect(page.locator('.ticks.elevation-ticks')).toBeVisible();
  await page.mouse.dblclick(460, 380);
  await page.waitForTimeout(450);
  await expect(page.locator('#grade')).toBeHidden();
  await page.locator('#measure-tool').click();
  await expect(page.locator('.ticks.elevation-ticks')).toBeVisible();
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
  await expect(compass).toHaveAttribute('style', angle!);
});

test('Satellite requests a 2 m map on zoom, falls back on outage and retries', async ({
  page,
}, info) => {
  const wms = /\/VHR_2021_LAEA\/ImageServer\/WMSServer\?/;
  const requests: URL[] = [];
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.text().includes('Shader Error')) errors.push(m.text());
  });
  page.on('request', (r) => {
    if (r.url().includes('WMSServer')) requests.push(new URL(r.url()));
  });
  await page.route(wms, (route) =>
    route.fulfill({ contentType: 'text/xml', body: '<ServiceException/>' }),
  );
  await page.goto('/#city');
  await loaded(page);
  await page.locator('#layers').click();
  await page.locator('#satellite').click();
  await page.locator('#close-layers').click();
  expect(requests).toHaveLength(0);
  for (let i = 0; i < 7; i++) await page.locator('#in').click();
  const notice = page.locator('#vhr-notice');
  const credit = page.locator('#vhr-credit');
  await expect(notice).toBeVisible();
  await expect(credit).toBeHidden();
  await loaded(page);
  await page.unroute(wms);
  await notice.click();
  await expect(credit).toBeVisible();
  await expect(notice).toBeHidden();
  const params = requests.at(-1)!.searchParams;
  const bounds = params.get('BBOX')!.split(',').map(Number);
  expect(bounds[2]! - bounds[0]!).toBe(2 * Number(params.get('WIDTH')));
  await page.screenshot({ path: info.outputPath('satellite.png') });
  await page.locator('#home').click();
  await expect(credit).toBeHidden();
  await expect(page.locator('#satellite')).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('imagery outage leaves terrain usable and late arrivals cannot re-open Measure', async ({
  page,
}) => {
  await page.route('**/TCI.tif', (route) => route.abort());
  await page.goto('/#waverley');
  await page.locator('#layers').click();
  await page.locator('#satellite').click();
  await expect(page.locator('#photo-notice')).toBeVisible();
  await loaded(page);
  await page.locator('#measure-tool').click();
  await page.mouse.click(580, 430);
  await page.locator('#measure-tool').click();
  await loaded(page);
  await expect(page.locator('#measure')).toBeHidden();
  await expect(page.locator('.endpoint').first()).toBeHidden();
  await expect(page.locator('#satellite')).toHaveAttribute('aria-pressed', 'true');
  await page.unroute('**/TCI.tif');
  await page.locator('#home').click();
  await expect(page.locator('#photo-notice')).toBeVisible();
  const block = page.waitForResponse(
    (r) =>
      r.url().endsWith('TCI.tif') &&
      r.status() === 206 &&
      r.request().headers()['range'] !== 'bytes=0-32767',
  );
  await page.locator('#photo-notice').click();
  await block;
  await expect(page.locator('#photo-notice')).toBeHidden();
});

test('touch pan, twist, pinch and double-tap leave the slope selection empty', async ({
  browser,
}) => {
  const page = await newPage(browser, {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const session = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', points: number[][]) =>
    session.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x: x!, y: y!, id })),
    });
  await page.goto('/#waverley');
  await loaded(page);
  await page.locator('#measure-tool').tap();
  const compass = page.locator('#compass');
  await page.touchscreen.tap(165, 360);
  const anchor = page.locator('#start-point');
  await expect(anchor).toBeVisible();
  const before = await anchor.boundingBox();
  await touch('touchStart', [[110, 471]]);
  await touch('touchMove', [[161, 471]]);
  await touch('touchEnd', []);
  await expect
    .poll(async () => (await anchor.boundingBox())?.x ?? 0)
    .toBeGreaterThan(before!.x + 20);
  await page.locator('#clear').tap();
  await touch('touchStart', [
    [100, 470],
    [220, 470],
  ]);
  await touch('touchMove', [
    [75, 396],
    [250, 463],
  ]);
  await touch('touchEnd', []);
  await expect(compass).toHaveAttribute('style', /rotate\(0\.\d+rad\)/);
  await page.touchscreen.tap(193, 425);
  await page.touchscreen.tap(193, 425);
  await page.waitForTimeout(550);
  await expect(page.locator('#start-point')).toBeHidden();
  await expect(page.locator('#measure')).toHaveClass(/empty/);
  await expect(page.locator('#grade')).toBeHidden();
  await page.close();
});
