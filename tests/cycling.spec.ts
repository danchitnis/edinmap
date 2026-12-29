import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

test('trace a route, ride in Demo and verify simulated FTMS control', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (/validation error|shader module|invalid pipeline|device lost/i.test(m.text()))
      errors.push(m.text());
  });
  const view = {
    ...decodeView(city, fixtures.map)!,
    x: 3280.596,
    y: 35.178,
    z: -2125.237,
    bearing: -0.575,
    heading: -0.575,
    tilt: 0.64,
    distance: 140,
  };
  // Exercise the actual Bluetooth adapter and WASM command queue without
  // pairing or writing to nearby hardware.
  await page.addInitScript(() => {
    const writes: number[][] = [];
    const view = (data: number[]) => new DataView(Uint8Array.from(data).buffer);
    class Characteristic extends EventTarget {
      id: number;
      value?: DataView;
      constructor(id: number) {
        super();
        this.id = id;
      }
      readValue() {
        if (this.id === 0x2a98) return Promise.resolve(view([128, 62])); // 80 kg
        return Promise.resolve(
          view(
            this.id === 0x2acc
              ? [0, 0, 0, 0, 12, 32, 0, 0]
              : this.id === 0x2ad8
                ? [0, 0, 208, 7, 1, 0]
                : [0, 100, 1],
          ),
        );
      }
      send(data: number[]) {
        this.value = view(data);
        this.dispatchEvent(new Event('characteristicvaluechanged'));
      }
      startNotifications() {
        if (this.id === 0x2ad2) {
          const sample = () => this.send([68, 0, 8, 7, 160, 0, 215, 0]);
          sample();
          window.setInterval(sample, 250);
        }
        return Promise.resolve();
      }
      writeValueWithResponse(cmd: Uint8Array) {
        writes.push(Array.from(cmd));
        document.documentElement.dataset.writes = JSON.stringify(writes);
        window.setTimeout(() => this.send([128, cmd[0]!, 1]), 10);
        return Promise.resolve();
      }
    }
    const device = Object.assign(new EventTarget(), {
      name: 'Test CORE',
      gatt: {
        connect: () =>
          Promise.resolve({
            getPrimaryService(id: number) {
              if (id !== 0x1826 && id !== 0x181c) throw Error('Unavailable');
              return Promise.resolve({
                getCharacteristic: (key: number) => Promise.resolve(new Characteristic(key)),
              });
            },
          }),
        disconnect: () => {
          document.documentElement.dataset.disconnected = 'true';
          device.dispatchEvent(new Event('gattserverdisconnected'));
        },
      },
    });
    Object.defineProperty(navigator, 'bluetooth', {
      value: {
        requestDevice: () => {
          delete document.documentElement.dataset.disconnected;
          return Promise.resolve(device);
        },
      },
    });
  });
  await page.goto('/' + encodeView(city, view));
  await expect(page.locator('#status')).toBeHidden();
  await page.locator('#bike').click();
  await expect(page.locator('#perspective')).toHaveText('3D');
  const visibility = page.locator('#walk-visibility');
  await expect(visibility).toBeVisible();
  await visibility.press('Home');
  await visibility.press('ArrowRight');
  await expect(visibility).toHaveValue('300');
  const screen = page.locator('#cycling .course');
  await expect(async () => {
    await page.mouse.click(720, 450);
    await expect(screen.locator('circle')).toHaveCount(1, { timeout: 400 });
  }).toPass({ timeout: 20000 });
  await page.mouse.click(720, 550);
  await expect(screen.locator('circle')).toHaveCount(2);
  const last = await screen.locator('circle').last().boundingBox();
  if (!last) throw Error('Second waypoint missing');
  await page.keyboard.down('Shift');
  await page.mouse.click(last.x + last.width / 2, last.y + last.height / 2);
  await page.keyboard.up('Shift');
  await expect(screen.locator('circle')).toHaveCount(1);
  await page.mouse.click(720, 565);
  await page.mouse.click(720, 715);
  await expect(screen.locator('circle')).toHaveCount(3);
  await expect(page.locator('#bike-confirm')).toBeEnabled();
  const snap = page.locator('#bike-snap');
  await expect(snap).toBeChecked();
  const pin = async (index: number) => {
    const box = await screen.locator('circle').nth(index).boundingBox();
    if (!box) throw Error('Waypoint missing');
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const first = await pin(0),
    middle = await pin(1);
  // Broughton St between the two surveyed kerbs. An estimated way
  // alone would put this on a painted divider near x=685.
  expect(middle.x).toBeGreaterThan(697);
  expect(middle.x).toBeLessThan(710);
  const drag = async (x: number, y: number) => {
    const from = await pin(1);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 6 });
    await page.mouse.up();
    await expect(screen.locator('circle')).toHaveCount(3);
    await expect(page.locator('#bike-confirm')).toBeEnabled();
  };
  await drag(middle.x + 6, middle.y + 46);
  await expect.poll(async () => (await pin(1)).y).toBeGreaterThan(middle.y + 20);
  expect((await pin(0)).y).toBeCloseTo(first.y, 0);
  await page.locator('#bike-undo').click();
  await expect.poll(async () => (await pin(1)).y).toBeCloseTo(middle.y, 0);
  // The slab on the east side of this street is a filled pavement.
  await drag(792, middle.y);
  await expect.poll(async () => (await pin(1)).x).toBeGreaterThan(770);
  await page.screenshot({ path: info.outputPath('pavement.png') });
  await page.locator('#bike-undo').click();
  await expect.poll(async () => (await pin(1)).x).toBeCloseTo(middle.x, 0);
  await snap.uncheck();
  await drag(middle.x + 190, middle.y);
  await expect.poll(async () => (await pin(1)).x).toBeCloseTo(middle.x + 190, 0);
  await snap.check();
  expect((await pin(1)).x).toBeCloseTo(middle.x + 190, 0);
  await page.locator('#bike-undo').click();
  await expect.poll(async () => (await pin(1)).x).toBeCloseTo(middle.x, 0);
  await expect(page.locator('#cycling .grade-key')).toHaveCSS('display', 'grid');
  // This stretch of Broughton Street climbs in the direction of travel.
  await expect(screen.locator('.grades path[stroke^="#ff"]').first()).toBeAttached();
  await page.screenshot({ path: info.outputPath('route.png') });
  // Reproduce Chrome losing capture after a move and undo. The drag must
  // continue over the map even after the pointer leaves the marker.
  await screen.evaluate((svg) => {
    svg.addEventListener(
      'gotpointercapture',
      (e) => {
        if (e instanceof PointerEvent && svg.hasPointerCapture(e.pointerId))
          svg.releasePointerCapture(e.pointerId);
      },
      {
        once: true,
      },
    );
  });
  // Ride the mixed road/pavement course, including the kerb transitions.
  await drag(792, middle.y);
  await expect.poll(async () => (await pin(1)).x).toBeGreaterThan(770);
  await page.locator('#bike-confirm').click();
  await expect(visibility).toBeVisible();
  await expect(visibility).toHaveValue('300');
  await visibility.press('ArrowRight');
  await expect(visibility).toHaveValue('400');
  await expect(page.locator('#bike-start')).toBeEnabled();
  await expect(page.locator('#bike-erg')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#erg-target')).toHaveText('30 W');
  const drivetrain = page.locator('#cycling .drivetrain svg');
  await expect(drivetrain).toBeVisible();
  await expect(page.locator('#gear-ratio')).toHaveText('2.57');
  await page.locator('#gear').click();
  await expect(page.locator('#wheel')).toHaveValue('1515');
  await expect(page.locator('#chainring')).toHaveValue('36');
  await expect(page.locator('#chainring option')).toHaveCount(3);
  await expect(page.locator('#cassette option')).toHaveCount(12);
  await expect(page.locator('#cassette option').first()).toHaveAttribute('value', '54');
  await expect(page.locator('#cassette option').last()).toHaveAttribute('value', '11');
  await page.locator('#custom').click();
  await expect(page.locator('#custom-note')).toHaveText('Gearing updated');
  await page.locator('#gear').click();
  await page.locator('#bike-start').click();
  await expect(page.locator('#cadence')).toHaveText('80');
  await expect(page.locator('#velocity')).not.toHaveText('0.0');
  await expect(page.locator('#power')).toHaveText('30');
  await expect(drivetrain).toBeVisible();
  const chain = page.locator('#chain');
  const phase = await chain.getAttribute('stroke-dashoffset');
  await expect(chain).not.toHaveAttribute('stroke-dashoffset', phase!);
  await expect(page.locator('#gear-ratio')).not.toHaveText('2.57');
  await page.screenshot({ path: info.outputPath('drivetrain.png') });
  await expect(page.locator('#bike-profile .walk-chart')).toBeVisible();
  await expect(page.locator('#walk-line')).toHaveAttribute('d', /110,22\.0 L/);
  await expect(page.locator('#slope')).toHaveText(/^\+\d+\.\d%$/);
  await page.locator('#gear').click();
  await page.locator('#bike-virtual').click();
  const auto = page.locator('#gear-easiest');
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#gear')).toContainText('Auto ');
  await expect(page.locator('#gear')).not.toContainText('36 / 14');
  const front = await page.locator('#chainring').inputValue();
  const selected = await page.locator('#cassette').inputValue();
  await expect(page.locator('#gear-up')).toBeDisabled();
  await expect(page.locator('#cassette')).toBeDisabled();
  await page.keyboard.press(']');
  await expect(page.locator('#cassette')).toHaveValue(selected);
  await page.screenshot({ path: info.outputPath('automatic.png') });
  await auto.click();
  await expect(page.locator('#gear')).toContainText('Gear ' + front + ' / ' + selected);
  await page.locator('#gear').click();
  await page.locator('#gear-up').click();
  await expect(page.locator('#gear')).not.toContainText('Gear ' + front + ' / ' + selected);
  await page.screenshot({ path: info.outputPath('ride.png') });
  await page.locator('#bike-pause').click();
  await expect(page.locator('#motion')).toHaveText('Paused');
  await page.locator('#gear').click();
  await expect(page.locator('#mass')).toHaveValue('70');
  await page.locator('#rings').selectOption({ index: 0 });
  await expect(page.locator('#cassette option')).toHaveCount(9);
  await expect(page.locator('#chainring')).toHaveValue('40');
  await page.locator('#rings').selectOption({ index: 1 });
  await expect(page.locator('#cassette option')).toHaveCount(12);
  await page.locator('#front-list').fill('36, 52');
  await page.locator('#custom').click();
  await expect(page.locator('#chainring')).toHaveValue('36');
  await page.locator('#cassette').selectOption('15');
  await page.locator('#gear').click();
  await page.locator('#bike-connect').click();
  await expect(page.locator('#bike-status')).toContainText('Test CORE');
  const root = page.locator('html');
  expect(await root.getAttribute('data-writes')).toBeNull();
  await page.locator('#bike-start').click();
  await expect(page.locator('#motion')).toHaveText('Live');
  await expect(page.locator('#power')).toHaveText('215');
  await expect(page.locator('#cadence')).toHaveText('80');
  await expect(root).toHaveAttribute(
    'data-writes',
    /^\[\[0\],\[17,0,0,0,0,0,0\],\[17,0,0,\d+,\d+,40,51\]/,
  );
  await page.locator('#gear').click();
  await expect(page.locator('#front-list')).toBeDisabled();
  await expect(page.locator('#gear-report')).toContainText('usable pairs');
  await expect(page.locator('#trainer-report')).toContainText('80.0 kg');
  await expect(page.locator('#trainer-report')).toContainText('25.7 N·m measured');
  await expect(drivetrain).toBeVisible();
  await expect(page.locator('#gear-ratio')).toHaveText('2.40');
  await page.screenshot({ path: info.outputPath('gears.png') });
  await page.locator('#gear').click();
  await page.locator('#bike-pause').click();
  await expect(root).toHaveAttribute('data-writes', /\[4,0\]\]$/);
  await expect(page.locator('#bike-start')).toBeEnabled();
  await page.locator('#bike-erg').click();
  await expect(page.locator('#erg-target')).toHaveText('30 W');
  await expect(page.locator('#gear-down')).toBeDisabled();
  await page.locator('#bike-start').click();
  await expect(root).toHaveAttribute('data-writes', /\[0\],\[5,30,0\]\]$/);
  await expect(page.locator('#bike-status')).toContainText('Minimum load · 42 W');
  await expect(page.locator('#power')).toHaveText('215');
  await page.locator('#gear-up').click();
  await expect(page.locator('#erg-target')).toHaveText('35 W');
  await expect(root).toHaveAttribute('data-writes', /\[5,30,0\],\[5,35,0\]\]$/);
  await expect(page.locator('#gear')).toContainText('Auto');
  await page.screenshot({ path: info.outputPath('erg.png') });
  await page.locator('#bike-pause').click();
  await expect(root).toHaveAttribute('data-writes', /\[5,35,0\],\[4,0\]\]$/);
  await expect(page.locator('#bike-start')).toBeEnabled();
  await page.locator('#bike-virtual').click();
  await page.locator('#bike-connect').click();
  await expect(page.locator('#bike-status')).toHaveText('Disconnected');
  await page.locator('#bike-start').click();
  await expect(page.locator('#walk-line')).toHaveAttribute('d', /^M0,.*L110,22\.0.*L220,/);
  await page.screenshot({ path: info.outputPath('slope.png') });
  // The full 130 m demo takes ~27 s at 17.5 km/h, plus starting and turns.
  await expect(page.locator('#motion')).toHaveText('Finished', { timeout: 45000 });
  await expect(page.locator('#minimap')).toBeVisible();
  await expect(page.locator('#travel-modes button[aria-pressed]:visible')).toHaveCount(5);
  await expect(page.locator('#travel-modes [aria-pressed="true"]')).toHaveAttribute('id', 'bike');
  await page.locator('#walk').click();
  await expect(page.locator('#travel-modes [aria-pressed="true"]')).toHaveAttribute('id', 'walk');
  await expect(page.locator('#cycling')).toBeHidden();
  await expect(page.locator('#bike-profile #walk-profile')).toHaveCount(0);
  await expect(page.locator('#walk-settings #walk-visibility')).toHaveCount(1);
  await page.locator('#walk-adjust').click();
  await expect(visibility).toBeVisible();
  await expect(visibility).toHaveValue('400');
  await expect(page.locator('#walk-profile .walk-readings')).toBeVisible();
  await expect(page.locator('#walk-profile .walk-chart')).toBeVisible();
  await page.keyboard.press('m');
  await expect(page.locator('#preferences #walk-visibility')).toHaveCount(1);
  // Reuse the pins, then leave during a live ride with the narrow layout.
  await page.locator('#bike').click();
  await expect(screen.locator('circle')).toHaveCount(3);
  await page.locator('#bike-confirm').click();
  await expect(page.locator('#motion')).toHaveText('Paused');
  await page.locator('#bike-connect').click();
  await expect(page.locator('#bike-status')).toContainText('Test CORE');
  await page.locator('#bike-start').click();
  await expect(page.locator('#motion')).toHaveText('Live');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#motorbike').click();
  await expect(page.locator('#car-view')).toHaveText('Cockpit');
  await expect(root).toHaveAttribute('data-writes', /\[4,0\]\]$/);
  await expect(root).toHaveAttribute('data-disconnected', 'true');
  await expect(page.locator('#cycling')).toBeHidden();
  expect(errors).toEqual([]);
});
