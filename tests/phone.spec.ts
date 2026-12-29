import { newPage, test, expect } from './offline/browser.ts';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';

test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
for (const touch of [false, true]) {
  test('Arthur’s Seat camera ' + (touch ? 'portrait' : 'landscape'), async ({ browser }, info) => {
    const page = await newPage(browser, {
      viewport: touch ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      hasTouch: touch,
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (e) => {
      if (e.text().includes('WebGPU ')) errors.push(e.text());
    });
    const requests = new Set<string>();
    page.on('request', (r) => {
      if (r.url().includes('/city/v1/')) requests.add(r.url().split('/').at(-1)!);
    });
    await page.goto('/#pilot=327529,672946,250,1.348,180');
    await expect(page.locator('#status')).toBeHidden();
    await page.locator('#walk').click();
    const open = page.locator('#open-camera');
    await expect(open).toBeEnabled();
    const phone = page.locator('#phone');
    await expect(phone).toBeHidden();
    if (touch) await open.tap();
    else {
      await page.mouse.move(720, 450);
      await page.mouse.wheel(0, -100);
    }
    await expect(phone).toBeVisible();
    await expect(page.locator('main #world')).toHaveCount(0);
    await expect(page.locator('#minimap')).toBeHidden();
    const lens = phone.locator('canvas');
    await expect(lens).toBeVisible();
    const slider = phone.locator('#lens-zoom');
    await expect(slider).toHaveValue('1');
    await expect(phone.locator('#camera-status')).toBeHidden();
    await page.waitForTimeout(500);
    const box = (await lens.boundingBox())!;
    expect(box.width).toBeLessThan(page.viewportSize()!.width);
    expect(box.height).toBeLessThan(page.viewportSize()!.height);
    // At device scale 1, the drawing buffer should match the finder exactly.
    expect(
      await lens.evaluate(
        (c: HTMLCanvasElement) => c.width === c.clientWidth && c.height === c.clientHeight,
      ),
    ).toBe(true);
    await page.screenshot({ path: info.outputPath('phone.png') });
    if (touch) {
      await phone.locator('[data-lens="0.5"]').tap();
      await expect(slider).toHaveValue('0.5');
      await phone.locator('#camera-grid').tap();
      const session = await page.context().newCDPSession(page);
      const pinch = (type: 'touchStart' | 'touchMove' | 'touchEnd', xs: number[]) =>
        session.send('Input.dispatchTouchEvent', {
          type,
          touchPoints: xs.map((x, id) => ({ x, y: 360, id })),
        });
      await pinch('touchStart', [150, 240]);
      await pinch('touchMove', [105, 285]);
      await pinch('touchEnd', []);
      await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(0.5);
      await session.detach();
      await phone.locator('[data-lens="1"]').tap();
    } else {
      await page.mouse.wheel(0, -200);
      await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(1);
      await slider.fill('1');
    }
    const cx = box.x + box.width / 2,
      cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    // From the summit the castle is about 120 m below the camera and
    // 2.45 km away. Start at -0.09 rad and aim for -0.049 rad.
    await page.mouse.move(cx, cy - box.height * 0.029, { steps: 4 });
    await page.mouse.up();
    await phone.locator('[data-lens="10"]').click();
    await expect.poll(() => requests.has('castle.dat')).toBe(true);
    await expect(phone.locator('#camera-status')).toBeHidden();
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath('castle10.png') });
    await slider.fill('50');
    await expect(phone.locator('#magnification')).toHaveText('50×');
    await expect(phone.locator('#camera-status')).toBeHidden();
    await page.waitForTimeout(500);
    await page.screenshot({ path: info.outputPath('castle50.png') });
    expect(requests.has('475.bin')).toBe(false); // Beyond the summit, behind the phone.
    await phone.locator('#shutter').click();
    await expect(phone.locator('#photo')).toBeVisible();
    await page.screenshot({ path: info.outputPath('review.png') });
    const got = page.waitForEvent('download');
    await phone.locator('#save-photo').click();
    const download = await got;
    expect(download.suggestedFilename()).toMatch(/Edinburgh-.*-50x.jpg/);
    const filename = info.outputPath('photo.jpg');
    await download.saveAs(filename);
    const bytes = await readFile(filename);
    expect(bytes.readUInt16BE()).toBe(0xffd8);
    // Ignore the credits. A blank canvas or a shot of only sky can still
    // produce a perfectly valid JPEG with the requested dimensions.
    const ctx = createCanvas(96, 64).getContext('2d');
    ctx.drawImage(await loadImage(bytes), 0, 0, 96, 64);
    const pixels = ctx.getImageData(8, 8, 80, 48).data;
    const red = pixels.filter((_, i) => i % 4 === 0);
    expect(Math.max(...red) - Math.min(...red)).toBeGreaterThan(35);
    const size = await phone
      .locator('#photo')
      .evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
    expect(Math.max(...size)).toBeGreaterThanOrEqual(2399);
    expect(size[0]! / size[1]!).toBeCloseTo(box.width / box.height, 2);
    await phone.locator('#retake').click();
    await expect(phone.locator('#shutter')).toBeVisible();
    await expect
      .poll(() => lens.evaluate((c: HTMLCanvasElement) => c.width / c.clientWidth))
      .toBeLessThanOrEqual(1.61);
    await phone.locator('#last-photo').click();
    await expect(phone.locator('#photo')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(phone.locator('#photo')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(phone).toBeHidden();
    await expect(page.locator('main #world')).toBeVisible();
    await expect(page.locator('#minimap')).toBeVisible();
    if (!touch) {
      await page.keyboard.press('c');
      await expect(slider).toHaveValue('1');
      await slider.fill('25');
      await page.waitForTimeout(1100);
      await page.screenshot({ path: info.outputPath('castle25.png') });
      await page.keyboard.press('Space');
      await expect(phone.locator('#photo')).toBeVisible();
      const next = page.waitForEvent('download');
      await phone.locator('#save-photo').click();
      await (await next).saveAs(info.outputPath('castle25.jpg'));
      await phone.locator('#photo-done').click();
    }
    await page.locator('#walk-adjust').click();
    await expect(page.locator('#walk-visibility')).toHaveValue('500');
    await page.locator('#walk-exit').click();
    await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'false');
    expect(errors).toEqual([]);
    await page.close();
  });
}
