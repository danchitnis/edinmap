import fixtures from './view-links.json' with { type: 'json' };
import { test, expect, type Page } from './offline/browser.ts';
import { decodeView } from '../shared/view-link.ts';
import { city } from '#city/index.ts';

async function capture(page: Page) {
  await page.locator('#share').click();
  await expect(page.locator('#share-url')).toBeVisible();
  const url = new URL(await page.locator('#share-url').inputValue());
  const view = decodeView(city, url.hash)!;
  expect(view).toBeTruthy();
  await page.locator('#close-share').click();
  return { url, view };
}

test('Share the map with its exact pivot, flat projection and layers', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  const first = await capture(page);
  expect(first.view).toMatchObject({
    mode: 'map',
    layer: 'city-view',
    bearing: 0.1,
    tilt: 1.02,
    distance: 620,
  });
  await page.locator('#settings').click();
  await page.locator('#names').uncheck();
  await page.locator('#retina').uncheck();
  await page.keyboard.press('Escape');
  await page.locator('#perspective').click();
  await page.locator('#layers').click();
  await page.locator('#slope-view').click();
  await page.locator('#scale').press('End');
  await page.locator('#close-layers').click();
  const { view, url } = await capture(page);
  expect(view).toMatchObject({ layer: 'slope-view', scale: 10, names: false, flat: true });
  await page.goto('/?fresh=1' + url.hash);
  await expect(page.locator('#status')).toBeHidden();
  await expect(page.locator('#retina')).toBeChecked();
  expect((await capture(page)).url.href).toEqual(url.href);
  await page.goto('/#view=wrong');
  await expect(page.locator('#share-note')).toContainText('invalid');
  await expect(page.locator('#copy-view')).toBeHidden();
});
for (const mode of ['drone', 'walk'] as const)
  test('Open a shared ' + mode + ' view on a fresh page', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#status')).toBeHidden();
    await page.locator('#' + mode).click();
    await expect(page.locator('#walk-hint')).toContainText('WASD', { timeout: 30000 });
    await page.waitForTimeout(950);
    await page.mouse.move(470, 320);
    await page.mouse.down();
    await page.mouse.move(564, 302);
    await page.mouse.up();
    if (mode === 'walk') await page.keyboard.press('e');
    const { url, view } = await capture(page);
    expect(view.mode).toBe(mode);
    if (mode === 'drone') expect(Math.abs(view.heading - view.bearing)).toBeGreaterThan(0.2);
    else expect(view.eye).toBeCloseTo(1.73);
    await page.goto('/?fresh=1' + url.hash);
    await expect(page.locator('#walk-hint')).toContainText('WASD', { timeout: 30000 });
    const second = await capture(page);
    expect(second.view).toEqual(view);
    if (mode === 'drone') {
      await page.keyboard.press('f');
      expect((await capture(page)).view.bearing).toBe(view.heading);
    }
    await page.keyboard.press('m');
    await expect(page.locator('main')).not.toHaveAttribute('data-walking', '');
  });

test('Open a desktop drone link in place and copy it with the current address and original field of view', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.copied = text;
        },
      },
    });
  });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  const hash = fixtures.drone.replace('1239184', '1060000');
  await page.evaluate((fragment) => {
    history.replaceState(null, '', '/preview/?private=omit');
    location.hash = fragment;
  }, hash);
  await expect(page.locator('#walk-hint')).toContainText('WASD', { timeout: 30000 });
  await page.locator('#share').click();
  await page.locator('#copy-view').click();
  await expect(page.locator('#share-note')).toHaveText('Link copied');
  const base = new URL('/preview/', page.url());
  await expect(page.locator('html')).toHaveAttribute('data-copied', base.href + hash);
});
