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

test('High is optional, survives a reload and releases its second shadow cascade', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (/WebGPU initialization failed|WebGPU device lost|GPUValidationError/.test(message.text()))
      errors.push(message.text());
  });
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(GPUDevice.prototype, 'createTexture')!;
    const create = descriptor.value as typeof GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture = function (options) {
      const texture = create.call(this, options);
      if (texture.format === 'depth32float' && texture.sampleCount === 1) {
        document.body.dataset.shadow = texture.width + 'x' + texture.height;
        if (texture.width === 4096 && texture.height === 2048) {
          const destroy = texture.destroy.bind(texture);
          texture.destroy = () => {
            document.body.dataset.released = 'yes';
            destroy();
          };
        }
      }
      return texture;
    };
    const viewport = Object.getOwnPropertyDescriptor(GPURenderPassEncoder.prototype, 'setViewport')!
      .value as typeof GPURenderPassEncoder.prototype.setViewport;
    GPURenderPassEncoder.prototype.setViewport = function (...args) {
      if (args[0] === 2048 && args[2] === 2048) document.body.dataset.district = 'yes';
      viewport.apply(this, args);
    };
  });
  await page.goto('/');
  const toggle = page.locator('#render-toggle');
  const profile = page.getByLabel('Profile', { exact: true });
  const body = page.locator('body');
  const settings = page.locator('#render-settings');
  await expect(page.locator('#status')).toBeHidden();
  await toggle.click();
  await expect(profile).toHaveValue('Ultra');
  await expect(page.locator('#high-note')).toBeHidden();
  const policy = page.getByLabel('Slow frames');
  await policy.selectOption('Resolution first');
  await profile.selectOption('High');
  const verifyHigh = async () => {
    await expect(profile).toHaveValue('High');
    await expect(policy).toBeDisabled();
    await expect(policy).toHaveValue('Fixed quality');
    await expect(page.locator('#high-note')).toBeVisible();
    await expect(settings.getByLabel('Detail m')).toHaveValue('750');
    await expect(settings.getByLabel('Shadows')).toHaveValue('4');
    await expect(body).toHaveAttribute('data-shadow', '4096x2048');
    await expect(body).toHaveAttribute('data-district', 'yes');
  };
  await verifyHigh();
  await page.reload();
  await toggle.click();
  await verifyHigh();
  await settings.getByLabel('Shadows').fill('3');
  await expect(profile).toHaveValue('Custom');
  await expect(policy).toBeEnabled();
  await expect(policy).toHaveValue('Resolution first');
  await expect(body).toHaveAttribute('data-shadow', '2048x2048');
  await expect(body).toHaveAttribute('data-released', 'yes');
  await profile.selectOption('Ultra');
  await expect(body).toHaveAttribute('data-shadow', '1024x1024');
  await expect(settings.getByLabel('Detail m')).toHaveValue('310');
  await expect(page.locator('#gpu-requirements')).toBeHidden();
  expect(errors).toEqual([]);
});

test('Blender textures follow the requested profile while walking', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', (req) => {
    const key = /\/blender-(\w+)-/.exec(req.url())?.[1];
    if (key) requests.push(key);
  });
  await page.addInitScript(() => {
    localStorage.setItem(
      'edinmap.graphics.v1',
      JSON.stringify({
        profile: 'Performance',
        policy: 'Fixed quality',
        values: [70, 190, 1, 1, 1, 1, 1, 1, 0],
        stats: false,
      }),
    );
    const create = Object.getOwnPropertyDescriptor(GPUDevice.prototype, 'createTexture')!
      .value as typeof GPUDevice.prototype.createTexture;
    GPUDevice.prototype.createTexture = function (options) {
      const tex = create.call(this, options);
      if (tex.label === 'Blender materials') {
        document.body.dataset.bake = String(tex.width);
        const destroy = tex.destroy.bind(tex);
        tex.destroy = () => {
          document.body.dataset.dropped = String(tex.width);
          destroy();
        };
      }
      return tex;
    };
  });
  await page.goto('/' + fixtures.walk);
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  expect(requests).toEqual([]);
  const toggle = page.locator('#render-toggle');
  await toggle.click();
  const profile = page.getByLabel('Profile', { exact: true });
  const body = page.locator('body');
  await profile.selectOption('Ultra');
  test.skip(await page.locator('#blender-note').isHidden(), 'Optional Blender pack unavailable');
  await expect(body).toHaveAttribute('data-bake', '256');
  expect(requests).not.toContain('fine');
  await profile.selectOption('Cinematic');
  await expect(body).toHaveAttribute('data-bake', '512');
  await profile.selectOption('High');
  await profile.selectOption('Ultra');
  await expect(body).toHaveAttribute('data-dropped', '512');
  await profile.selectOption('Performance');
  await expect(body).toHaveAttribute('data-dropped', '256');
  expect(requests.filter((x) => x === 'base')).toHaveLength(1);
  expect(requests.filter((x) => x === 'fine')).toHaveLength(1);
  await expect(page.locator('#gpu-requirements')).toBeHidden();
});

test('Slow frames keep the Lauriston Place landmark through Ultra, Cinematic and High', async ({
  page,
}) => {
  const view = encodeView(city, {
    ...decodeView(city, fixtures.walk)!,
    x: 3086,
    y: 85,
    z: -600,
    bearing: 2.95,
    heading: 2.95,
    pitch: 0.35,
    names: false,
    network: false,
  });
  await page.addInitScript(() => {
    // Check the scene submitted each frame. A texture can stay allocated even
    // when the renderer has stopped drawing the landmark.
    const pass = GPURenderPassEncoder.prototype;
    const original = Object.getOwnPropertyDescriptor(pass, 'setPipeline')!
      .value as typeof pass.setPipeline;
    let landmark = false;
    pass.setPipeline = function (pipeline) {
      if (pipeline.label === 'landmarkVertex') landmark = true;
      if (pipeline.label === 'sky') {
        document.body.dataset.landmark = String(landmark);
        landmark = false;
      }
      original.call(this, pipeline);
    };
  });
  await page.goto('/' + view);
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await page.locator('#render-toggle').click();
  test.skip(await page.locator('#blender-note').isHidden(), 'Optional Blender pack unavailable');
  const body = page.locator('body');
  const profile = page.getByLabel('Profile', { exact: true });
  const policy = page.getByLabel('Slow frames');
  const levels = page.locator('#render-sliders output');
  await page.locator('#render-stats').click();
  await expect(body).toHaveAttribute('data-landmark', 'true');
  // Let the display cadence measurement finish, then simulate a slow GPU.
  await page.evaluate(async () => {
    for (let i = 0; i < 26; i++) await new Promise(requestAnimationFrame);
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => window.setTimeout(() => frame(callback), 80);
  });
  await expect(policy).toHaveValue('Automatic');
  await expect(levels.nth(1)).toHaveText('217');
  await expect(levels.nth(2)).toHaveText('2');
  await expect(levels.nth(5)).toHaveText('2');
  await expect(body).toHaveAttribute('data-landmark', 'true');
  await profile.selectOption('Cinematic');
  await expect(policy).toHaveValue('Fixed quality');
  await expect(levels).toHaveText(['100', '500', '3', '3', '3', '3', '3', '3', '3']);
  await expect(body).toHaveAttribute('data-landmark', 'true');
  await profile.selectOption('High');
  await page.evaluate(async () => {
    for (let i = 0; i < 32; i++) await new Promise(requestAnimationFrame);
  });
  await expect(levels).toHaveText(['100', '750', '3', '3', '4', '3', '3', '3', '3']);
  await expect(body).toHaveAttribute('data-landmark', 'true');
  await profile.selectOption('Performance');
  await expect(policy).toHaveValue('Automatic');
  await expect(body).toHaveAttribute('data-landmark', 'false');
});

for (const supported of [true, false]) {
  test(
    'HDR profiles, canvas switching and ' + (supported ? 'extended output' : 'SDR fallback'),
    async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (/validation error|invalid pipeline|WebGPU device lost/i.test(message.text()))
          errors.push(message.text());
      });
      await page.addInitScript((allow) => {
        // Simulate moving the same window between two screens. Keep the real
        // browser context, shader compiler, render passes and colour formats.
        const media = window.matchMedia.bind(window);
        const range = media('(dynamic-range: high)');
        let high = false;
        Object.defineProperty(range, 'matches', { get: () => high });
        window.matchMedia = (q) =>
          q === range.media || q === '(dynamic-range: high)' ? range : media(q);
        window.addEventListener('change-test-display', () => {
          high = !high;
          range.dispatchEvent(new Event('change'));
        });
        const configure = Object.getOwnPropertyDescriptor(GPUCanvasContext.prototype, 'configure')!
          .value as typeof GPUCanvasContext.prototype.configure;
        GPUCanvasContext.prototype.configure = function (config) {
          if (config.toneMapping?.mode === 'extended' && !allow)
            throw new TypeError('No extended canvas');
          configure.call(this, config);
          document.body.dataset.output = this.getConfiguration()?.toneMapping?.mode ?? 'standard';
        };
        const write = Object.getOwnPropertyDescriptor(GPUQueue.prototype, 'writeBuffer')!
          .value as typeof GPUQueue.prototype.writeBuffer;
        GPUQueue.prototype.writeBuffer = function (...args) {
          const data = args[2];
          if (
            data instanceof Float32Array &&
            data.length >= 400 &&
            args[0].usage & GPUBufferUsage.UNIFORM
          )
            document.body.dataset.range = String(data[388]);
          write.apply(this, args);
        };
      }, supported);
      await page.goto('/' + fixtures.walk);
      await expect(page.locator('#status')).toBeHidden();
      const body = page.locator('body');
      const profile = page.getByLabel('Profile', { exact: true });
      await page.keyboard.press('F3');
      const check = async (n: number) => {
        await expect(body).toHaveAttribute('data-range', String(n));
        await expect(page.locator('#frame-hdr')).toHaveText(
          n > 1 ? 'HDR ON · Extended' : n ? 'HDR OFF · Tone-mapped SDR' : 'HDR OFF · SDR',
        );
        await expect(body).toHaveAttribute('data-output', n > 1 ? 'extended' : 'standard');
        await expect(page.locator('#gpu-requirements')).toBeHidden();
      };
      await check(1);
      await page.evaluate(() => window.dispatchEvent(new Event('change-test-display')));
      await check(supported ? 4 : 1);
      await page.locator('#render-toggle').click();
      for (const name of ['Balanced', 'Cinematic', 'Performance', 'High']) {
        await profile.selectOption(name);
        await check(['Balanced', 'Performance'].includes(name) ? 0 : supported ? 4 : 1);
      }
      await page.locator('#render-settings').getByLabel('Shadows').fill('3');
      await check(0);
      await profile.selectOption('Ultra');
      await check(supported ? 4 : 1);
      await page.evaluate(() => window.dispatchEvent(new Event('change-test-display')));
      await check(1);
      expect(errors).toEqual([]);
    },
  );
}
