import { newPage, test, expect } from './offline/browser.ts';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { webStage } from '../tools/paths.ts';
import pilots from '../cities/edinburgh/pipeline/pilots.json' with { type: 'json' };

// Preview staged cells without replacing the release or exposing raw data to the page.
const root = resolve(webStage);
const stage =
  process.env['CITY_PREVIEW'] || (process.env.EDINMAP_OFFLINE === '1' ? 'release' : 'pilot');
const staged =
  stage === 'release' ? resolve('public/city/v1') : join(root, stage, 'public/city/v1');
const runs = Number(process.env['CITY_TRIALS'] || 1);
test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
const streets = process.env.CITY_STREET_TEST === '1';
const streetSites = [
  { name: 'Princes Street crossing', east: 325577, north: 673937, height: 65.2 },
  { name: 'Leith Walk crossing', east: 326386, north: 674889, height: 28.2 },
  { name: 'Fleshmarket Close', east: 325858, north: 673755, height: 61 },
];
for (const site of streets ? streetSites : pilots) {
  test('Survey walk ' + site.name, async ({ browser }, info) => {
    expect(Number.isInteger(runs) && runs > 0).toBe(true);
    expect(existsSync(staged), 'Missing staged city assets').toBe(true);
    test.setTimeout(120000 * runs);
    for (let i = 0; i < runs; i++) {
      const page = await newPage(browser, {
        viewport: { width: 1280, height: 800 },
        reducedMotion: 'reduce',
      });
      let peakHeap = 0;
      const monitor = await page.context().newCDPSession(page);
      const measure = async () => {
        const usage = await monitor.send('Runtime.getHeapUsage');
        peakHeap = Math.max(peakHeap, usage.usedSize);
      };
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.text().includes('Shader Error')) errors.push(m.text());
      });
      const assets = new Map<string, number>();
      await page.route(
        streets ? '**/city/v1/*.{bin,dat,mesh}' : '**/city/v1/*.bin',
        async (route) => {
          const name = new URL(route.request().url()).pathname.split('/').pop()!;
          const file = join(staged, name);
          if (streets) expect(existsSync(file), name).toBe(true);
          const body = readFileSync(existsSync(file) ? file : join('public/city/v1', name));
          assets.set(name, body.length);
          await route.fulfill({ body, contentType: 'application/octet-stream' });
        },
      );
      const start = Date.now();
      await page.goto('/#pilot=' + [site.east, site.north, site.height].join(','));
      await page.locator('#layers').click();
      await page.locator('#buildings').click();
      await page.locator('#satellite').click();
      await page.locator('#close-layers').click();
      await expect.poll(() => assets.size).toBeGreaterThan(0);
      await expect(page.locator('#status')).toBeHidden({ timeout: 60000 });
      if (streets) await expect.poll(() => assets.has('streets-26.dat')).toBe(true);
      const cold = Date.now() - start;
      await measure();
      await page.waitForTimeout(1300);
      if (!i) await page.screenshot({ path: info.outputPath('aerial.png') });
      await page.locator('#walk').click();
      await expect(page.locator('#walk-hint')).toContainText('WASD', { timeout: 45000 });
      await page.waitForTimeout(1200);
      if (!i) await page.screenshot({ path: info.outputPath('street.png') });
      await measure();
      const frames = page.evaluate(
        () =>
          new Promise<number[]>((done) => {
            let prev = performance.now();
            const start = prev,
              times: number[] = [];
            function tick(t: number) {
              times.push(t - prev);
              prev = t;
              if (t - start < 4000) requestAnimationFrame(tick);
              else done(times);
            }
            requestAnimationFrame(tick);
          }),
      );
      await page.keyboard.down('w');
      await page.waitForTimeout(2000);
      await page.keyboard.up('w');
      await page.keyboard.down('s');
      const timings = (await frames).sort((a, b) => a - b);
      await page.keyboard.up('s');
      await measure();
      expect(errors).toEqual([]);
      await expect(page.locator('#city-notice')).toBeHidden();
      const bytes = [...assets.values()].reduce((s, n) => s + n, 0);
      console.log(
        JSON.stringify({
          site: site.name,
          stage,
          i,
          cold,
          peakHeap,
          bytes,
          frames: timings.length,
          p95: timings[Math.floor(0.95 * timings.length)],
        }),
      );
      await page.close();
    }
  });
}
