import { newPage, test, expect } from './offline/browser.ts';

for (const touch of [false, true]) {
  test(
    'Walk and return to the map ' + (touch ? 'on touch' : 'on desktop'),
    async ({ browser }, info) => {
      const page = await newPage(browser, {
        viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 },
        hasTouch: touch,
      });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.text().includes('WebGPU ')) errors.push(m.text());
        if (m.type() === 'error') console.log(m.text().slice(0, 800));
      });
      const assets: string[] = [];
      page.on('request', (r) => {
        // The opening map loads water and public overlay symbols independently
        // of the buildings switch. City geometry must still load lazily.
        const path = new URL(r.url()).pathname;
        if (path.startsWith('/city/v1/') && !/\/(water|layers|layer-\d+)\.dat$/.test(path))
          assets.push(path);
      });
      await page.goto('/#waverley');
      await expect(page.locator('#status')).toBeHidden();
      expect(assets).toHaveLength(0);
      if (!touch) {
        await page.locator('#layers').click();
        await page.locator('#buildings').click();
        await page.locator('#close-layers').click();
        await expect.poll(() => assets.some((url) => url.includes('balmoral.mesh'))).toBe(true);
        await expect(page.locator('#status')).toBeHidden();
        expect(assets.some((url) => url.endsWith('/425.bin'))).toBe(true);
        expect(
          assets.filter((url) =>
            /\/(giles|gallery|academy|holyrood|parliament|scott)\.mesh$/.test(url),
          ),
        ).toEqual([]);
        await page.screenshot({ path: info.outputPath('aerial.png') });
      }
      await page.locator('#walk').click();
      await expect(page.locator('#walk-hint')).toContainText(/Drag to look|Use the pad/, {
        timeout: 45000,
      });
      await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('#vhr-credit')).toBeVisible();
      await expect(page.locator('#status')).toBeHidden();
      await page.waitForTimeout(1200);
      await expect(page.locator('#walk-profile')).toBeVisible();
      await expect(page.locator('#walk-pace')).toHaveText('0.0 m/s');
      await page.screenshot({ path: info.outputPath('street.png') });
      const adjust = page.locator('#walk-adjust');
      const speed = page.getByRole('slider', { name: 'Walking speed' });
      const height = page.getByRole('slider', { name: 'Eye height' });
      const visibility = page.getByRole('slider', { name: 'Visibility' });
      if (touch) await adjust.tap();
      else await adjust.click();
      await expect(speed).toHaveValue('2.6');
      await expect(height).toHaveValue('1.68');
      await expect(visibility).toHaveAttribute('aria-valuetext', '500 m');
      if (touch) {
        await visibility.tap({ position: { x: 120, y: 19 } });
        expect(Number(await visibility.inputValue())).toBeGreaterThan(2000);
        await speed.tap({ position: { x: 18, y: 19 } });
        await height.tap({ position: { x: 210, y: 19 } });
        expect(Number(await speed.inputValue())).toBeLessThan(2.6);
        expect(Number(await height.inputValue())).toBeGreaterThan(1.68);
      } else {
        await visibility.press('Home');
        await expect(visibility).toHaveAttribute('aria-valuetext', '200 m');
        await visibility.press('ArrowRight');
        await expect(visibility).toHaveValue('300');
        await speed.press('ArrowRight');
        await expect(speed).toHaveAttribute('aria-valuetext', '2.7 m/s');
        await height.press('Home');
        await page.keyboard.press('q');
        await expect(height).toHaveValue('0.8');
        await page.keyboard.press('e');
        await expect(height).toHaveAttribute('aria-valuetext', '0.85 m');
        await height.press('End');
        await page.keyboard.press('e');
        await expect(height).toHaveValue('2.5');
        await page.keyboard.press('Escape');
        await expect(page.locator('#walk-settings')).toBeHidden();
        await adjust.click();
        await expect(height).toHaveValue('2.5');
      }
      await page.screenshot({ path: info.outputPath('settings.png') });
      await page.locator('#walk-reset').click();
      await expect(speed).toHaveValue('2.6');
      await expect(height).toHaveValue('1.68');
      await expect(visibility).toHaveAttribute('aria-valuetext', '500 m');
      await adjust.click();
      await expect(page.locator('#walk-settings')).toBeHidden();
      if (process.env['CITY_BENCHMARK'] && !touch) {
        test.setTimeout(205000);
        for (const run of ['first', 'repeat']) {
          const frames = page.evaluate(
            () =>
              new Promise<number[]>((resolve) => {
                const times: number[] = [];
                const start = performance.now();
                let prev = start;
                function frame(t: number) {
                  times.push(t - prev);
                  prev = t;
                  if (t - start < 60000) requestAnimationFrame(frame);
                  else resolve(times);
                }
                requestAnimationFrame(frame);
              }),
          );
          await page.keyboard.down('w');
          await page.waitForTimeout(30000);
          await page.keyboard.up('w');
          await page.keyboard.down('s');
          const values = (await frames).sort((a, b) => a - b);
          await page.keyboard.up('s');
          const stats = {
            run,
            frames: values.length,
            medianFps: 1000 / values[Math.floor(values.length * 0.5)]!,
            p95: values[Math.floor(values.length * 0.95)],
            stalls: values.filter((v) => v > 100).length,
          };
          console.log(stats);
          await info.attach(run, { body: JSON.stringify(stats), contentType: 'application/json' });
        }
      }
      if (touch) {
        const box = (await page.locator('#walk-pad').boundingBox())!;
        await page.mouse.move(box.x + 49, box.y + 12);
        await page.mouse.down();
      } else await page.keyboard.down('w');
      await page.waitForTimeout(1500);
      if (touch) await page.mouse.up();
      else await page.keyboard.up('w');
      await page.mouse.move(190, 370);
      await page.mouse.down();
      await page.mouse.move(340, 410, { steps: 8 });
      await page.mouse.up();
      await page.screenshot({ path: info.outputPath('moved.png') });
      await page.locator('#walk-exit').click();
      await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'false');
      await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', String(!touch));
      await expect(page.locator('#walk-profile')).toBeHidden();
      await expect(page.locator('#scale')).toHaveValue('3');
      expect(errors).toEqual([]);
      await page.close();
    },
  );
}

test('Retry a missing landmark and walk without changing a measurement', async ({ page }) => {
  const landmark = '**/city/v1/balmoral.mesh';
  await page.route(landmark, (route) => route.abort());
  await page.goto('/#waverley');
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#measure-tool').click();
  await page.mouse.click(620, 493);
  await page.mouse.click(855, 345);
  const grade = page.locator('#grade');
  await expect(grade).toHaveText(/%$/);
  const before = await grade.textContent();
  await page.locator('#walk').click();
  await expect(page.locator('#city-notice')).toBeVisible();
  await page.unroute(landmark);
  await page.locator('#city-notice').click();
  await expect(page.locator('#city-notice')).toBeHidden();
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await expect(page.locator('#status')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(page.locator('#walk')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'false');
  await expect(grade).toHaveText(before!);
});
