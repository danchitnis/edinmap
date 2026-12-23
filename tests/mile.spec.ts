import { test, expect, newPage } from './offline/browser.ts';
import { mileViews } from '#city/mile/index.ts';
import { city } from '#city/index.ts';

// Use this with the native --benchmark 60 20 high Holyrood. Browser timings
// include compositor pacing. A frame callback does not measure GPU time.
for (const [index, v] of mileViews.entries())
  test('Royal Mile at 10 km · ' + v.label, async ({ browser }, info) => {
    test.skip(process.env.PUBLIC_CITY_PILOT !== '1', 'Requires a pilot build');

    const page = await newPage(browser, {
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
      reducedMotion: 'reduce',
    });
    const start = Date.now();
    await page.goto(
      '/#pilot=' +
        [city.centre[0] + v.pos[0]!, city.centre[1] - v.pos[2]!, v.pos[1], -v.yaw].join(','),
    );
    await expect(page.locator('#status')).toBeHidden();
    await page.locator('#layers').click();
    await page.locator('#buildings').click();
    await page.locator('#close-layers').click();
    await expect(page.locator('#status')).toBeHidden();
    await page.screenshot({ path: info.outputPath('map.png') });
    await page.locator('#walk').click();
    await expect(page.locator('#walk-hint')).toContainText('WASD');
    await page.waitForTimeout(1200);
    await page.locator('#walk-adjust').click();
    const visibility = page.getByRole('slider', { name: 'Visibility' });
    await visibility.press('End');
    await expect(visibility).toHaveAttribute('aria-valuetext', '10 km');
    await page.locator('#walk-adjust').click();
    await expect(page.locator('#status')).toBeHidden();
    const ready = Date.now() - start;
    await page.waitForTimeout(3000);
    await page.screenshot({ path: info.outputPath('walk.png') });
    // Both viewers start walking at −0.09 rad. Match the saved native view
    // using the real drag sensitivity before comparing the street elevations.
    await page.mouse.move(640, 400);
    await page.mouse.down();
    await page.mouse.move(640, 400 - Math.round((v.pitch + 0.09) / 0.005));
    await page.mouse.up();
    await page.waitForTimeout(450);
    await page.screenshot({ path: info.outputPath('facade-' + index + '.png') });
    if (index !== 0) {
      await page.close();
      return;
    }
    await page.mouse.move(640, 400);
    await page.mouse.down();
    await page.mouse.move(640, 400 + Math.round((v.pitch + 0.09) / 0.005));
    await page.mouse.up();
    await page.keyboard.down('w');
    const results = await page.evaluate(
      () =>
        new Promise<number[]>((done) => {
          const frames: number[] = [];
          requestAnimationFrame((start) => {
            let last = start;
            function tick(t: number) {
              frames.push(t - last);
              last = t;
              if (t - start < 5000) requestAnimationFrame(tick);
              else done(frames);
            }
            requestAnimationFrame(tick);
          });
        }),
    );
    await page.keyboard.up('w');
    results.sort((a, b) => a - b);
    await expect(page.locator('#city-notice')).toBeHidden();
    expect(results.length).toBeGreaterThan(0);
    const metrics = {
      ready,
      frames: results.length,
      fps: (1000 * results.length) / results.reduce((a, b) => a + b, 0),
      p95: results[Math.floor(results.length * 0.95)],
      worst: results.at(-1),
      slow: results.filter((t) => t > 1000 / 60).length,
    };
    console.log('Holyrood', JSON.stringify(metrics));
    await info.attach('frames', { body: JSON.stringify(metrics), contentType: 'application/json' });
    await page.close();
  });
