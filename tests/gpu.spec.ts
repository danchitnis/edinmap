import { test, expect } from './offline/browser.ts';
import fixtures from './view-links.json' with { type: 'json' };
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';

test('WebGPU requirements preserve a shared Royal Mile link through retry', async ({ page }) => {
  const hash = encodeView(city, { ...decodeView(city, fixtures.map)!, x: 4315.2, z: -1428, y: 45 });
  await page.addInitScript(() => {
    const gpu = navigator.gpu;
    Object.defineProperty(navigator, 'gpu', {
      configurable: true,
      get: () => (sessionStorage.getItem('enabled') ? gpu : undefined),
    });
  });
  await page.goto('/' + hash);
  const screen = page.locator('#gpu-requirements');
  await expect(screen).toBeVisible();
  await expect(screen).toContainText('WebGPU required');
  await page.evaluate(() => sessionStorage.setItem('enabled', 'yes'));
  await screen.getByRole('button', { name: 'Retry' }).click();
  await expect(screen).toBeHidden();
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#share').click();
  expect(new URL(await page.locator('#share-url').inputValue()).hash).toBe(hash);
});

test('A device lost during startup leaves Retry available', async ({ page }) => {
  await page.addInitScript(() => {
    const request = Object.getOwnPropertyDescriptor(GPUAdapter.prototype, 'requestDevice')!
      .value as typeof GPUAdapter.prototype.requestDevice;
    let first = true;
    GPUAdapter.prototype.requestDevice = async function (options) {
      const device = await request.call(this, options);
      if (first) {
        first = false;
        Object.defineProperty(device, 'lost', {
          value: Promise.resolve({ message: 'Lost before first frame' }),
        });
      }
      return device;
    };
  });
  await page.goto('/');
  const screen = page.locator('#gpu-requirements');
  await expect(screen).toBeVisible();
  await screen.getByRole('button', { name: 'Retry' }).click();
  await expect(screen).toBeHidden();
  await expect(page.locator('#status')).toBeHidden();
});

test('Restore a walk after device loss and handle a failed replacement', async ({ page }) => {
  await page.addInitScript(() => {
    const request = Object.getOwnPropertyDescriptor(GPUAdapter.prototype, 'requestDevice')!
      .value as typeof GPUAdapter.prototype.requestDevice;
    let latest: GPUDevice | undefined;
    let count = 0;
    GPUAdapter.prototype.requestDevice = async function (options) {
      if (sessionStorage.getItem('fail')) throw Error('test device unavailable');
      latest = await request.call(this, options);
      const generation = String(++count);
      document.body.dataset.devices = generation;
      const queue = latest.queue;
      const submit = queue.submit.bind(queue);
      queue.submit = (commands) => {
        submit(commands);
        queue.submit = submit;
        void queue.onSubmittedWorkDone().then(() => {
          document.body.dataset.presented = generation;
        });
      };
      return latest;
    };
    window.addEventListener('destroy-test-device', () => latest?.destroy());
  });
  await page.goto('/' + fixtures.walk);
  const walk = page.locator('#walk-hint');
  await expect(walk).toContainText('WASD');
  const snapshot = async () => {
    await page.locator('#share').click();
    const value = await page.locator('#share-url').inputValue();
    await page.locator('#close-share').click();
    return value;
  };
  const view = await snapshot();
  const destroy = () => page.evaluate(() => window.dispatchEvent(new Event('destroy-test-device')));
  await expect(page.locator('body')).toHaveAttribute('data-presented', '1');
  await destroy();
  await expect(page.locator('body')).toHaveAttribute('data-presented', '2');
  await expect(page.locator('#gpu-requirements')).toBeHidden();
  await expect(walk).toContainText('WASD');
  expect(await snapshot()).toBe(view);
  await page.evaluate(() => sessionStorage.setItem('fail', '1'));
  await destroy();
  const screen = page.locator('#gpu-requirements');
  await expect(screen).toContainText('could not restore');
  await page.evaluate(() => sessionStorage.removeItem('fail'));
  await screen.getByRole('button', { name: 'Retry' }).click();
  await expect(screen).toBeHidden();
  await expect(page.locator('body')).toHaveAttribute('data-presented', '3');
  expect(await snapshot()).toBe(view);
  await page.locator('#render-toggle').click();
  await page.locator('#render-settings [data-setting="4"]').fill('0');
  await page.locator('#render-toggle').click();
  await page.keyboard.press('F3');
  await expect(page.locator('#frame-summary')).toContainText(/\d+ FPS/);
  await expect(page.locator('body')).toHaveAttribute('data-devices', '3');
});

test('A rejected optional timing feature leaves CPU diagnostics available', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Object.getOwnPropertyDescriptor(GPUAdapter.prototype, 'requestDevice')!
      .value as typeof GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (options) {
      if (Array.from(options?.requiredFeatures ?? []).includes('timestamp-query'))
        throw Error('timing unavailable');
      return original.call(this, options);
    };
  });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  await page.keyboard.press('F3');
  await expect(page.locator('#frame-rows')).toContainText('CPU draw');
  await expect(page.locator('#frame-rows')).toContainText('GPU timing unavailable');
});
