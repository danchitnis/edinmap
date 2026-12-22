import { test, expect } from './offline/browser.ts';
test.skip(process.env['PUBLIC_CITY_PILOT'] !== '1', 'Requires a pilot build');
for (const [place, location] of [
  ['middle', '325163,673666,53.6,1.25,77'],
  ['north', '325887,673852,70.8,-1.34,255'],
  ['south', '325980,673492,74.6,0.26,93'],
  ['bernard', '324515,674366,20,-.82,98'],
  ['belford-walkway', '323786.4,673762.1,34.6,0.21,66'],
  ['belford', '323792,673771,39,0.2,125'],
  ['regent', '325970,674023,53,0.28,108'],
  ['waverley', '325681,673831,60,1.65,210'],
  ['village', '324229,673957,35,2.8,355'],
  ['brae', '324200,673939,41,0.65,105'],
  ['arches', '324279,673983,35,-1.16,245'],
  ['mill', '324276,673966,25,-1.58,105'],
  ['path', '324122,673925,32,-1,98'],
  ['deck', '324280,673982,52.7,0.4,98'],
] as const)
  test('Street reconstruction ' + place, async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.text().includes('Shader Error')) errors.push(m.text());
    });
    await page.goto('/#pilot=' + location);
    await page.locator('#about').click();
    await page.locator('[data-view="satellite"]').click();
    if (place !== 'village') {
      await page.locator('#layers').click();
      await page.locator('#scale').press('Home');
      await page.locator('#close-layers').click();
    }
    await expect(page.locator('#status')).toBeHidden();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: info.outputPath(place + '.png') });
    if (
      place === 'belford-walkway' ||
      place === 'north' ||
      place === 'south' ||
      place === 'regent' ||
      place === 'mill' ||
      place === 'deck' ||
      place === 'brae'
    ) {
      await page.locator('#walk').click();
      await expect(page.locator('#walk-hint')).toContainText('WASD');
      await page.waitForTimeout(1400);
      await page.screenshot({ path: info.outputPath(place + '-walk.png') });
    }
    await expect(page.locator('#city-notice')).toBeHidden();
    expect(errors).toEqual([]);
  });
