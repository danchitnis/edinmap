import {
  test as base,
  type Browser,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { PbfWriter } from 'pbf';
import { createCanvas } from '@napi-rs/canvas';
import { rangeResponse } from './survey.ts';
export { expect, type Page } from '@playwright/test';

// Synthetic horizontal roads span a tile. This exercises the real protobuf
// decoder, projection, label placement and failure handling without a tile host.
function vectorTile(place = false) {
  const tile = new PbfWriter();
  // A place near the reference view in tile 14/8046/5105.
  if (place)
    tile.writeMessage(
      3,
      (_, layer) => {
        layer.writeVarintField(15, 2);
        layer.writeStringField(1, 'place');
        layer.writeVarintField(5, 4096);
        layer.writeMessage(
          2,
          (_, feature) => {
            feature.writePackedVarint(2, [0, 0, 1, 1]);
            feature.writeVarintField(3, 1);
            feature.writePackedVarint(4, [9, 6202, 7624]);
          },
          null,
        );
        layer.writeStringField(3, 'class');
        layer.writeStringField(3, 'name');
        for (const v of ['quarter', 'Old Town'])
          layer.writeMessage(4, (_, value) => value.writeStringField(1, v), null);
      },
      null,
    );
  for (const name of ['transportation', 'transportation_name']) {
    tile.writeMessage(
      3,
      (_, layer) => {
        layer.writeVarintField(15, 2);
        layer.writeStringField(1, name);
        layer.writeVarintField(5, 4096);
        for (let y = 16; y < 4096; y += 32)
          layer.writeMessage(
            2,
            (_, feature) => {
              feature.writePackedVarint(2, [0, 0, 1, 1]);
              feature.writeVarintField(3, 2);
              feature.writePackedVarint(4, [
                9,
                0,
                y * 2,
                64 * 8 + 2,
                ...Array.from({ length: 64 }, () => [128, 0]).flat(),
              ]);
            },
            null,
          );
        layer.writeStringField(3, 'class');
        layer.writeStringField(3, 'name');
        for (const v of ['primary', 'Fixture Road'])
          layer.writeMessage(4, (_, value) => value.writeStringField(1, v), null);
      },
      null,
    );
  }
  return Buffer.from(tile.finish());
}
const roads = vectorTile(),
  centre = vectorTile(true);
const offline = process.env.EDINMAP_OFFLINE === '1';
async function prepare(page: Page) {
  await page.addInitScript(() => {
    const canvases: object[] = [HTMLCanvasElement.prototype];
    if (typeof OffscreenCanvas !== 'undefined') canvases.push(OffscreenCanvas.prototype);
    for (const canvas of canvases) {
      const original = Object.getOwnPropertyDescriptor(canvas, 'getContext')!
        .value as typeof HTMLCanvasElement.prototype.getContext;
      Object.defineProperty(canvas, 'getContext', {
        value: new Proxy(original, {
          apply(target, self, args) {
            if (/^(experimental-)?webgl2?$/i.test(String(args[0]))) {
              console.error('Forbidden graphics context ' + String(args[0]));
              return null;
            }
            return Reflect.apply(target, self, args) as unknown;
          },
        }),
      });
    }
  });
  page.on('console', (message) => {
    if (message.text().startsWith('Forbidden graphics context')) throw Error(message.text());
  });
  if (!offline) return page;
  await page.context().route(/^https?:\/\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === 'http://127.0.0.1:4387') return route.continue();
    const headers = { 'access-control-allow-origin': '*' };
    if (url.pathname.endsWith('.tif')) {
      const body = rangeResponse(url.href, req.headers()['range'] ?? '');
      return route.fulfill({ status: 206, headers, body });
    }
    if (url.hostname === 'tiles.openfreemap.org') {
      if (url.pathname === '/planet')
        return route.fulfill({
          headers,
          json: { tiles: ['https://tiles.openfreemap.org/planet/offline/{z}/{x}/{y}.pbf'] },
        });
      if (url.pathname.startsWith('/planet/offline/'))
        return route.fulfill({
          headers,
          body: url.pathname.endsWith('/14/8046/5105.pbf') ? centre : roads,
        });
    }
    if (url.hostname === 'image.discomap.eea.europa.eu' && url.pathname.endsWith('/WMSServer')) {
      const size = Number(url.searchParams.get('WIDTH'));
      if (![512, 1024, 2048].includes(size)) throw Error('Unexpected WMS dimensions');
      const canvas = createCanvas(size, size);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#989b85';
      ctx.fillRect(0, 0, size, size);
      return route.fulfill({
        headers,
        contentType: 'image/jpeg',
        body: canvas.toBuffer('image/jpeg'),
      });
    }
    await route.abort();
    throw Error('Unexpected external request ' + url.origin);
  });
  return page;
}
export async function newPage(browser: Browser, options: BrowserContextOptions) {
  return prepare(await browser.newPage(options));
}
export const test = base.extend({
  page: async ({ page }, use) => {
    await use(await prepare(page));
  },
});
