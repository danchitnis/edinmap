import { test, expect, type Page } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

// Keyboard and rendering checks must not start real device discovery.
// The gamepad-specific tests below supply their own browser stubs.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!Object.hasOwn(navigator, 'getGamepads'))
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
  });
});

// On the street, ten metres from the demo, facing the opposite direction.
const street = {
  ...decodeView(city, fixtures.map)!,
  x: 3280.596,
  y: 35.178,
  z: -2125.237,
  bearing: -0.575,
  heading: -0.575,
};
async function readMap(page: Page) {
  await page.locator('#share').click();
  await expect(page.locator('#share-url')).toBeVisible();
  const hash = new URL(await page.locator('#share-url').inputValue()).hash;
  await page.locator('#close-share').click();
  return decodeView(city, hash)!;
}

test('Car starts at the map target and travels along its bearing', async ({ page }) => {
  await page.goto('/' + encodeView(city, street));
  await expect(page.locator('#status')).toBeHidden();
  const meter = page.locator('#car-speed');
  await page.locator('#car').click();
  await expect(meter).toHaveText(/^0 mph .*D1 .*-/);
  await expect(meter).toContainText('Brake');
  await page.keyboard.press('m');
  expect(await readMap(page)).toMatchObject({ x: street.x, z: street.z, bearing: street.bearing });
  await page.locator('#car').click();
  await expect(page.locator('#walk-hint')).toContainText('steer');
  await page.keyboard.down('w');
  await expect(meter).toHaveText(/^([6-9]|\d{2,}) mph/);
  await expect(meter).not.toContainText('Brake');
  await page.keyboard.up('w');
  await page.keyboard.press('m');
  const after = await readMap(page);
  const dx = after.x - street.x,
    dz = after.z - street.z;
  expect(Math.hypot(dx, dz)).toBeGreaterThan(0.3);
  expect(Math.atan2(dx, -dz)).toBeCloseTo(street.bearing, 1);
});

test('Drive from the opening map, change view, brake and leave', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/WebGPU device lost|validation error|shader module|invalid pipeline/i.test(m.text()))
      errors.push(m.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#car').click();
  const meter = page.locator('#car-speed');
  await expect(meter).toContainText('mph');
  await expect(page.locator('#walk-hint')).toContainText('steer');
  await page.screenshot({ path: info.outputPath('chase.png') });
  await page.keyboard.down('w');
  await expect(meter).toHaveText(/^[1-9]\d* mph/);
  await page.keyboard.press('v');
  await expect(page.locator('#car-view')).toHaveText('Chase');
  await page.keyboard.up('w');
  await page.keyboard.down('Space');
  await expect(meter).toHaveText(/^0 mph/);
  await expect(meter).toContainText('D1');
  await page.keyboard.up('Space');
  await page.keyboard.down('s');
  await expect(meter).toContainText('mph · R ·');
  await expect(meter).not.toContainText('Brake');
  await page.keyboard.up('s');
  await page.screenshot({ path: info.outputPath('cabin.png') });
  await page.locator('#car-view').click();
  await expect(page.locator('#car-view')).toHaveText('Driver');
  await page.keyboard.press('m');
  await expect(meter).toBeHidden();
  await expect(page.locator('#car')).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
for (const [id, selector] of [
  ['walk', '#walk-profile'],
  ['drone', '#flight-panel'],
  ['car', '#car-speed'],
] as const) {
  test('Edinburgh demo ' + id, async ({ page }) => {
    await page.goto('/?demo=' + id);
    await expect(page.locator('#' + id)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(selector)).toBeVisible();
    await expect(page.locator('#walk-hint')).toContainText(/WASD|steer/);
  });
}

test('Driving wind controls update and reset without moving a parked car', async ({ page }) => {
  await page.goto('/?demo=car');
  await expect(page.locator('#car-speed')).toContainText('Brake');
  await page.locator('#walk-adjust').click();
  await page.locator('#wind-speed').fill('16');
  await page.locator('#wind-from').fill('90');
  await expect(page.locator('#wind-speed-value')).toHaveText('16 m/s');
  await expect(page.locator('#wind-from-value')).toHaveText('90° E');
  await expect(page.locator('#car-speed')).toHaveText(/^0 mph .*Brake$/);
  await page.locator('#walk-reset').click();
  await expect(page.locator('#wind-speed')).toHaveValue('0');
  await expect(page.locator('#wind-from')).toHaveValue('270');
  await page.locator('#walk-adjust').click();
  await page.keyboard.press('m');
  await page.locator('#walk').click();
  await page.locator('#walk-adjust').click();
  await expect(page.locator('#car-wind')).toBeHidden();
});

test('Embedded previews never poll gamepads', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { value: 'Chrome/146.0 Electron/40.0' });
    Object.defineProperty(navigator, 'getGamepads', {
      get() {
        document.documentElement.dataset.polled = 'yes';
        return () => [];
      },
    });
  });
  await page.goto('/' + encodeView(city, street));
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#settings').click();
  await expect(page.locator('#preferences')).toBeVisible();
  await expect(page.locator('html')).not.toHaveAttribute('data-polled');
});

test('Chrome gamepad hotplug, analogue driving, held buttons, drone and walking', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    const virtual = {
      id: 'Xbox test controller',
      index: 1,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0, touched: false })),
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [null, virtual] });
  });
  await page.goto('/' + encodeView(city, street));
  await expect(page.locator('#status')).toBeHidden();
  const press = (index: number, value: number) =>
    page.evaluate(
      async ([i, v]) => {
        const button = navigator.getGamepads()[1]!.buttons[i!]!;
        Object.assign(button, { value: v, pressed: v! > 0.5 });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      },
      [index, value],
    );
  const tap = async (i: number) => {
    await press(i, 1);
    await press(i, 0);
  };
  const help = page.locator('#gamepad-help');
  await expect(help).toBeVisible();
  // Unplug and reconnect between frames. A held X must not enter the car.
  await page.evaluate(() => {
    const gamepad = navigator.getGamepads()[1]!;
    Object.assign(gamepad.buttons[2]!, { value: 1, pressed: true });
    for (const type of ['gamepaddisconnected', 'gamepadconnected']) {
      window.dispatchEvent(Object.assign(new Event(type), { gamepad }));
    }
  });
  await press(2, 1);
  await expect(page.locator('#car-speed')).toBeHidden();
  await press(2, 0);
  await page.locator('#settings').click();
  await press(2, 1);
  await page.locator('#close-settings').click();
  await expect(page.locator('#car-speed')).toBeHidden();
  await press(2, 0);
  await tap(2);
  const meter = page.locator('#car-speed');
  await expect(meter).toContainText('mph');
  await expect(page.locator('#walk-hint')).toContainText('RT/LT');
  await expect(meter).toContainText('D1');
  await page.locator('#walk-adjust').click();
  await expect(page.locator('#walk-settings')).toBeVisible();
  await page.locator('#walk-adjust').click();
  await press(1, 0);
  await tap(1);
  expect(await readMap(page)).toMatchObject({ x: street.x, z: street.z, bearing: street.bearing });
  // The gamepad rearms on a neutral frame after closing a popover.
  await press(2, 0);
  // Zooming the map must not immediately drive the newly placed car.
  await press(7, 0.68);
  await tap(2);
  await expect(meter).toBeVisible();
  await expect(page.locator('#walk-hint')).toContainText('RT/LT');
  await expect(meter).toHaveText(/^0 mph .*Brake$/);
  await press(7, 0);
  await press(7, 0.68);
  await expect(meter).toContainText('D2');
  await expect(meter).not.toContainText('Brake');
  await expect(meter).toHaveText(/^(19|2[0-9]) mph/);
  await press(5, 1);
  await expect(meter).toContainText('D3');
  await press(5, 0);
  await press(7, 0);
  await press(3, 1);
  await expect(page.locator('#car-view')).toHaveText('Chase');
  await press(0, 1);
  await expect(meter).toHaveText(/^0 mph/);
  await expect(page.locator('#car-view')).toHaveText('Chase');
  await press(3, 0);
  await press(0, 0);
  await tap(1);
  await expect(help).toBeVisible();
  await tap(3);
  await expect(page.locator('#walk-hint')).toContainText('altitude');
  const alt = page.locator('#flight-altitude');
  const start = await alt.innerText();
  await press(7, 0.8);
  await expect(alt).not.toHaveText(start);
  await press(7, 0);
  await tap(1);
  await expect(help).toBeVisible();
  await tap(0);
  await expect(page.locator('#walk-hint')).toContainText('Sticks');
  await page.evaluate(() => {
    Object.assign(navigator.getGamepads()[1]!, { connected: false });
    window.dispatchEvent(new Event('gamepaddisconnected'));
  });
  await expect(page.locator('#walk-hint')).toContainText('WASD');
  await page.keyboard.press('m');
  await expect(page.locator('main')).not.toHaveAttribute('data-gamepad', '');
});

// Southbound at Alnwickhill Drive. The front axle used to hit an invisible
// barrier at z=3675 when the next cell (starting at z=3750) failed to load.
const alnwickhill = encodeView(city, {
  ...street,
  x: 4628.1,
  y: 125.5,
  z: 3671,
  bearing: 2.78,
  heading: 2.78,
  distance: 195,
});
test('Drive past Alnwickhill Drive after an interrupted road download', async ({ page }) => {
  let downloads = 0;
  await page.route('**/city/v1/747.bin', (route) =>
    ++downloads === 1 ? route.abort() : route.continue(),
  );
  await page.goto('/' + alnwickhill);
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#car').click();
  await expect(page.locator('#car-speed')).toContainText('Brake');
  await expect.poll(() => downloads).toBe(2);
  await page.keyboard.down('w');
  await expect(page.locator('#car-speed')).toHaveText(/^[3-9]\d mph/);
  await page.keyboard.up('w');
  await expect(page.locator('#city-notice')).toBeHidden();
  await page.keyboard.press('m');
  expect((await readMap(page)).z).toBeGreaterThan(3684);
});

test('Missing Alnwickhill collision data stops safely and can be retried', async ({ page }) => {
  const tile = '**/city/v1/747.bin';
  await page.route(tile, (route) => route.abort());
  await page.goto('/' + alnwickhill);
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#car').click();
  await expect(page.locator('#car-speed')).toContainText('Brake');
  await page.keyboard.down('w');
  await expect(page.locator('#walk-hint')).toContainText('Road data unavailable');
  await expect(page.locator('#car-speed')).toHaveText(/^0 mph/);
  await page.keyboard.up('w');
  await page.unroute(tile);
  await page.locator('#city-notice').click();
  await expect(page.locator('#city-notice')).toBeHidden();
  await page.keyboard.down('w');
  await expect(page.locator('#car-speed')).toHaveText(/^[2-9]\d mph/);
  await page.keyboard.up('w');
});
