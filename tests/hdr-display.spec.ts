import { test, expect } from './offline/browser.ts';
import views from './view-links.json' with { type: 'json' };

// Playwright normally forces sRGB, even on an HDR panel. Exercise Chrome's
// real display negotiation here, independently of the simulated transitions.
test.use({
  deviceScaleFactor: 2,
  viewport: { width: 1280, height: 800 },
});

test('HDR display presents city highlights above SDR white', async ({ page }) => {
  test.skip(process.env.EDINMAP_HDR_DISPLAY !== '1', 'Requires a physical HDR display');
  await page.goto('/' + views.walk);
  await expect(page.locator('#status')).toBeHidden();
  expect(await page.evaluate(() => matchMedia('(dynamic-range: high)').matches)).toBe(true);
  await page.keyboard.press('F3');
  await expect(page.locator('#frame-hdr')).toHaveText('HDR ON · Extended');
  const count = await page.evaluate(async () => {
    const ctx = document.querySelector('canvas')!.getContext('webgpu')!;
    const config = ctx.getConfiguration()!;
    if (config.format !== 'rgba16float' || config.toneMapping?.mode !== 'extended')
      throw Error('Expected an extended floating-point canvas');
    const { device } = config;
    // A screenshot would be converted to SDR. Copy one completed frame
    // before the browser presents it and invalidates the canvas texture.
    const queue = device.queue;
    const submit = queue.submit.bind(queue);
    const buffer = await new Promise<GPUBuffer>((resolve) => {
      queue.submit = (commands) => {
        submit(commands);
        queue.submit = submit;
        const texture = ctx.getCurrentTexture();
        const bytesPerRow = Math.ceil(texture.width / 32) * 256;
        const target = device.createBuffer({
          size: bytesPerRow * texture.height,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        const encoder = device.createCommandEncoder();
        encoder.copyTextureToBuffer({ texture }, { buffer: target, bytesPerRow }, [
          texture.width,
          texture.height,
        ]);
        submit([encoder.finish()]);
        resolve(target);
      };
      window.dispatchEvent(new Event('resize'));
    });
    await buffer.mapAsync(GPUMapMode.READ);
    const pixels = new Uint16Array(buffer.getMappedRange());
    let bright = 0;
    // Positive finite binary16 values above 1.0, ignoring alpha.
    for (let i = 0; i < pixels.length; i += 4) {
      const peak = Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
      if (peak > 0x3c00 && peak < 0x7c00) bright++;
    }
    buffer.unmap();
    buffer.destroy();
    return bright;
  });
  expect(count).toBeGreaterThan(0);
});
