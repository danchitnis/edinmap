// Run explicitly to keep ordinary browser regression tests short.
import { test, expect } from '@playwright/test';
import { compile, matrix, serve } from '../tools/trial.ts';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

for (const suite of ['smoke', 'matrix'])
  test('renderer trial ' + suite, async ({ page }, info) => {
    const artifact = process.env.TEST_ARTIFACT_DIR;
    test.skip(process.env.EDINMAP_TRIAL !== '1', 'Explicit hardware benchmark');
    test.setTimeout(60 * 60 * 1000);
    await compile();
    const dir = join(
      artifact ?? info.outputDir,
      suite === 'matrix' ? 'renderer' : 'renderer-' + suite,
    );
    const jobs = matrix(suite === 'smoke');
    const base = process.env.TEST_PORT_BASE;
    const runner = await serve(dir, jobs, base ? Number(base) + 1 : 0);
    try {
      page.on('pageerror', (err) => console.error(err.message));
      await page.bringToFront();
      await page.goto(runner.url);
      await runner.promise;
      expect(existsSync(join(dir, 'Ultra-mile-base-webgpu-0.json'))).toBe(true);
    } finally {
      runner.close();
    }
  });
