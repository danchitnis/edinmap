import { test, expect } from './offline/browser.ts';
import { city } from '#city/index.ts';
import { decodeView, encodeView } from '../shared/view-link.ts';
import fixtures from './view-links.json' with { type: 'json' };

const views = [
  ['Biggar Road', 2420.674, 163.965, 4903.929, -1.320698, -0.46],
  ['Biggar upper', 2395, 154.85, 4915, -0.344, -0.12],
  ['Biggar lower', 2405, 146.25, 4907, -0.99, -0.035],
  ['Biggar reverse', 2370, 146.95, 4870, 2.15, -0.025],
  ['Gogar Roundabout', -4974.785, 53.787, -118.944, 0.967607, -0.46],
  ['Murrayburn Drive', -2892.465, 84.119, 2333.285, -1.917247, -0.46],
  ['Cameron west', 4953, 65, 1248, 0.77, -0.4],
  ['Western underpass', 4968, 49.5, 1233, 0.72, 0.03],
  ['Cameron east', 5059.8, 49.3, 1239.2, 2.52, 0.04],
  ['Market Street', 3376, 60.3, -1278.6, 1.82, 0.052],
  ['Station tracks', 3442, 78, -1300, -1.32, -0.38],
  ['North Bridge deck', 3408, 80, -1247, -0.26, -0.25],
  ['North Ramp', 3184, 63.7, -1352, 1.31, -0.14],
  ['South Ramp', 3192, 62.5, -1307.4, 1.32, -0.126],
  ['Waverley approach', 3142, 110, -1300, 1.43, -0.54],
  ['Nucleus', 4259, 79, 1940, -0.6, 0.12],
  ['Nucleus roof', 4261, 120, 1947, -0.55, -0.53],
  ['Nucleus terrace', 4224, 76, 1925, -0.21, 0.34],
  ['Garden divisions', 4377, 62, 1013, 0.24, -0.48],
  ['Timber', 4616, 59.4, 1060, -2.97, -0.28],
  ['Stonework', 2670, 93, 206, -0.38, -0.33],
  ['Campus fence', 4068, 81, 1753, -2.83, -0.42],
  ['Garden hedge', 4026.9, 66.4, 1156.8, 2.55, -0.68],
  ['Hedge wall', 4271, 89.3, 74, -1, -0.337],
  ['Roadside hedge', 4617, 60.5, 1129.2, 2.6, -0.55],
  ['Green boundary', 4325, 67.7, 1394.6, -0.46, -0.33],
] as const;
for (const [name, x, y, z, bearing, pitch] of views) {
  test('City survey · ' + name, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (
        /WebGPU device lost|validation error|shader module|invalid pipeline|City detail unavailable/i.test(
          msg.text(),
        )
      )
        errors.push(msg.text());
    });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const view = {
      ...decodeView(city, fixtures.drone)!,
      x,
      y,
      z,
      bearing,
      pitch,
      heading: bearing,
      eye: 1.68,
    };
    await page.goto('/' + encodeView(city, view));
    await expect(page.locator('#status')).toBeHidden();
    await page.screenshot({ path: info.outputPath(name + '.png') });
    expect(errors).toEqual([]);
  });
}
