import { test, expect } from './offline/browser.ts';
import { writeFileSync } from 'node:fs';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import views from './view-links.json' with { type: 'json' };

type Frame = {
  interval: number;
  cpu: number;
  completion: number;
  gpu: number;
  scene: number;
  passes: number;
  calls: number;
  vertices: Record<string, number>;
};
declare global {
  interface Window {
    bench: { frames: Frame[]; skip: string; adapter: string };
  }
}

// Instrument the shipped renderer, including offscreen car cameras. A GPU
// timestamp is independent of display refresh. Never wait in the draw loop.
function instrument() {
  const bench: Window['bench'] = (window.bench = { frames: [], skip: '', adapter: '' });
  localStorage.setItem(
    'edinmap.graphics.v1',
    JSON.stringify({
      profile: 'Ultra',
      policy: 'Fixed quality',
      values: [100, 310, 2, 2, 2, 2, 2, 2, 2],
      stats: true,
    }),
  );
  let start = 0,
    last = 0;
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) =>
    raf((t) => {
      start = performance.now();
      fn(t);
    });
  const request = Object.getOwnPropertyDescriptor(GPUAdapter.prototype, 'requestDevice')!
    .value as typeof GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (options) {
    const device = await request.call(this, options);
    bench.adapter = [
      this.info.vendor,
      this.info.architecture,
      this.info.description,
      navigator.userAgent,
      screen.width,
      screen.height,
    ].join(' ');
    if (!device.features.has('timestamp-query'))
      throw Error('Frame test requires WebGPU timestamps');
    const querySet = device.createQuerySet({ type: 'timestamp', count: 24 });
    const resolve = device.createBuffer({
      size: 192,
      usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
    });
    const pool = Array.from({ length: 6 }, () =>
      device.createBuffer({ size: 192, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }),
    );
    const create = device.createCommandEncoder.bind(device);
    const submit = device.queue.submit.bind(device.queue);
    let done: (() => void) | undefined;
    device.queue.submit = (cmd) => {
      submit(cmd);
      const f = done;
      done = undefined;
      f?.();
    };
    device.createCommandEncoder = (opts) => {
      const e = create(opts),
        begin = e.beginRenderPass.bind(e),
        finish = e.finish.bind(e);
      const f: Frame = {
        cpu: 0,
        interval: 0,
        completion: 0,
        gpu: 0,
        scene: 0,
        passes: 0,
        calls: 0,
        vertices: {},
      };
      e.beginRenderPass = (desc) => {
        const i = 2 * f.passes++;
        const pass = begin({
          ...desc,
          timestampWrites: { querySet, beginningOfPassWriteIndex: i, endOfPassWriteIndex: i + 1 },
        });
        let pipeline = '';
        const set = pass.setPipeline.bind(pass);
        pass.setPipeline = (p) => {
          pipeline = p.label || 'vehicle';
          set(p);
        };
        const draw = pass.draw.bind(pass),
          indexed = pass.drawIndexed.bind(pass);
        function count(n: number, k = 1) {
          if (bench.skip === pipeline) return false;
          f.calls++;
          f.vertices[pipeline] = (f.vertices[pipeline] ?? 0) + n * k;
          return true;
        }
        pass.draw = (n, k, a, b) => {
          if (count(n, k)) draw(n, k, a, b);
        };
        pass.drawIndexed = (n, k, a, b, c) => {
          if (count(n, k)) indexed(n, k, a, b, c);
        };
        return pass;
      };
      e.finish = (d) => {
        const read = f.passes && pool.pop();
        if (read) {
          e.resolveQuerySet(querySet, 0, f.passes * 2, resolve, 0);
          e.copyBufferToBuffer(resolve, 0, read, 0, f.passes * 16);
          done = () => {
            const now = performance.now(),
              frameStart = start;
            f.cpu = now - frameStart;
            f.interval = now - last;
            last = now;
            void device.queue.onSubmittedWorkDone().then(() => {
              f.completion = performance.now() - frameStart;
            });
            void read.mapAsync(GPUMapMode.READ).then(() => {
              const stamps = new BigUint64Array(read.getMappedRange());
              for (let i = 0; i < f.passes; i++) {
                f.scene = Number(stamps[i * 2 + 1]! - stamps[i * 2]!) / 1e6;
                f.gpu += f.scene;
              }
              read.unmap();
              pool.push(read);
              bench.frames.push(f);
            });
          };
        }
        return finish(d);
      };
      return e;
    };
    return device;
  };
}

test.use({ viewport: { width: 1194, height: 834 }, deviceScaleFactor: 2, hasTouch: true });
test('Castle frame costs by mode and profile', async ({ page }, info) => {
  test.skip(process.env.EDINMAP_FRAME_TEST !== '1', 'Explicit hardware benchmark');
  test.setTimeout(240000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => {
    if (
      /GPUValidationError|WebGPU initialization failed|WebGPU device lost|City detail unavailable/.test(
        m.text(),
      )
    )
      errors.push(m.text().slice(0, 250));
  });
  await page.addInitScript(instrument);
  await page.bringToFront();
  const results = [];
  const base = decodeView(city, views.map)!;
  for (const mode of ['map', 'walk', 'drone', 'car'] as const) {
    const view =
      mode === 'map'
        ? { ...base, distance: 360 }
        : mode === 'car'
          ? { ...base, x: 3280.596, y: 35.178, z: -2125.237, bearing: -0.575, heading: -0.575 }
          : decodeView(city, views[mode])!;
    await page.goto('/?frame=' + mode + encodeView(city, view));
    await expect(page.locator('#status')).toBeHidden();
    if (mode === 'car') {
      await page.locator('#car').click();
      await expect(page.locator('#car-speed')).toContainText('mph');
    }
    if (mode !== 'map') await expect(page.locator('main')).toHaveAttribute('data-walking', '');
    await expect.poll(() => page.evaluate(() => window.bench.frames.length)).toBeGreaterThan(20);
    if (mode === 'map') console.log('GPU', await page.evaluate(() => window.bench.adapter));
    const options = await page.locator('[aria-label=Profile] option').allTextContents();
    const profiles = [
      'Ultra',
      'Performance',
      ...(options.includes('Balanced') ? ['Balanced'] : []),
    ];
    for (const profile of profiles) {
      await page.evaluate((p) => {
        const select = document.querySelector(
          '[aria-label=Profile]',
        ) as unknown as HTMLSelectElement;
        select.value = p;
        select.dispatchEvent(new Event('change'));
      }, profile);
      await page.waitForTimeout(1600);
      for (const skip of profile === 'Ultra' && mode === 'map'
        ? ['', 'profileVertex', 'local', 'survey']
        : mode === 'car'
          ? ['', 'driving']
          : ['']) {
        if (skip === 'driving') await page.keyboard.down('w');
        const { samples, width, height } = await page.evaluate(async (omit) => {
          const b = window.bench;
          b.skip = omit;
          const next = () => new Promise(requestAnimationFrame);
          for (let j = 0; j < 8; j++) await next();
          b.frames = [];
          for (let i = 0; i < 200 && b.frames.length < 48; i++) await next();
          b.skip = '';
          const canvas = document.querySelector('canvas')!;
          return { samples: b.frames, width: canvas.width, height: canvas.height };
        }, skip);
        if (skip === 'driving') await page.keyboard.up('w');
        expect(samples.length).toBeGreaterThanOrEqual(45);
        expect(samples.filter((s) => s.gpu > 0 && s.completion > 0).length).toBeGreaterThan(35);
        const summary = (key: Exclude<keyof Frame, 'vertices'>) => {
          const a = samples.map((s) => s[key]).sort((a, b) => a - b);
          return [0.5, 0.95].map((x) => +a[Math.floor(a.length * x)]!.toFixed(2));
        };
        const row = {
          mode,
          profile,
          skip,
          width,
          height,
          gpu: summary('gpu'),
          cpu: summary('cpu'),
          completion: summary('completion'),
          scene: summary('scene'),
          interval: summary('interval'),
          calls: summary('calls'),
          passes: summary('passes'),
          vertices: samples[24]!.vertices,
        };
        results.push({ ...row, samples });
        console.log('FRAME', JSON.stringify(row));
      }
      if (profile === 'Ultra') await page.screenshot({ path: info.outputPath(mode + '.png') });
    }
  }
  writeFileSync(info.outputPath('frames.json'), JSON.stringify(results));
  expect(errors).toEqual([]);
});
