import { test, expect } from './offline/browser.ts';
test('Explore a credited photo without fetching source imagery', async ({ page }) => {
  const images: string[] = [];
  page.on('request', (r) => {
    if (/geograph\.org|wikimedia\.org/.test(r.url())) images.push(r.url());
  });
  await page.goto('/');
  await page.locator('#about').click();
  await page.locator('#open-survey').click();
  const map = page.locator('#photo-survey');
  await expect(map.locator('canvas')).toBeVisible();
  await map.locator('select').selectOption('Landmarks');
  await map.locator('[type=search]').fill('unicorn');
  await map.locator('#survey-results button').first().click();
  await expect(map.locator('article a')).toHaveAttribute(
    'href',
    /^https:\/\/www.geograph.org.uk\/photo\//,
  );
  await expect(map.locator('article')).toContainText('CC-BY-SA-2.0');
  await expect(map.locator('input[type=checkbox]')).toHaveCount(0);
  await page.locator('#survey-in').click();
  await page.locator('#survey-back').click();
  await expect(map).toBeHidden();
  await page.locator('#open-survey').click();
  await map.getByText('Explore camera location').click();
  await expect(page.locator('dialog')).toBeHidden();
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#satellite')).toHaveAttribute('aria-pressed', 'false');
  expect(images).toEqual([]);
});

test('Camera-less credits have no location action or subject fallback', async ({ page }) => {
  await page.goto('/');
  await page.locator('#about').click();
  const pending = page.waitForResponse((r) => r.url().endsWith('/photo-survey.json'));
  await page.locator('#open-survey').click();
  const rows = (await (await pending).json()) as Record<string, unknown>[];
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual(
      [
        'author',
        'detail',
        'license',
        'page',
        'tags',
        'title',
        ...(row.camera ? ['camera'] : []),
      ].sort(),
    );
  }
  const map = page.locator('#photo-survey');
  await map.locator('[type=search]').fill('John Knox House');
  await map
    .locator('#survey-results')
    .getByText('John Knox House', { exact: true })
    .first()
    .click();
  await expect(map.locator('article')).toContainText('Camera location unavailable');
  await expect(map.locator('article button')).toHaveCount(0);
  await expect(map.locator('article a')).toBeVisible();
  await map.locator('[type=search]').fill('Ross Fountain');
  await map.locator('#survey-results button').first().click();
  await expect(map.locator('article button')).toBeVisible();
});

test('Mobile camera jump keeps the active layer and never requests satellite imagery', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  const requests: string[] = [];
  page.on('request', (r) => {
    if (/earth-search-sentinel|discomap|wikimedia|geograph/.test(r.url())) requests.push(r.url());
  });
  await page.goto('/');
  await page.locator('#layers').click();
  await page.locator('#elevation').click();
  await page.locator('#close-layers').click();
  await page.locator('#about').click();
  await page.locator('#open-survey').click();
  await page.locator('#photo-survey input[type=search]').fill('Ross Fountain');
  await page.locator('#survey-results button').first().click();
  await page.getByText('Explore camera location').click();
  await expect(page.locator('#elevation')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#buildings')).toHaveAttribute('aria-pressed', 'true');
  expect(requests).toEqual([]);
});

test('Citywide searches distinguish landmarks and furniture credits', async ({ page }) => {
  await page.goto('/');
  await page.locator('#about').click();
  await page.locator('#open-survey').click();
  const map = page.locator('#photo-survey');
  for (const [tag, term, detail] of [
    ['Landmarks', 'Airport · terminal', 'departures'],
    ['Landmarks', 'Scott Monument', 'East Princes Street Gardens'],
    ['Landmarks', 'Inveresk', 'St Michael'],
    ['Landmarks', 'Inchgarvie', 'island masonry'],
    ['Landmarks', 'RBS', 'Dundas House'],
    ['Landmarks', 'Bute House', 'Charlotte Square'],
    ['Landmarks', 'The Dome', 'George Street'],
    ['Landmarks', 'EICC', 'Edinburgh International Conference Centre'],
    ['Landmarks', 'Muirhouse Mansion', 'Muirhouse Mansion'],
    ['Furniture', 'Telephone kiosk', 'postbox'],
  ] as const) {
    await map.locator('select').selectOption(tag);
    await map.locator('[type=search]').fill(term);
    await map.locator('#survey-results button').first().click();
    await expect(map.locator('article')).toContainText(detail);
    await expect(map.locator('article button')).toBeVisible();
  }
});
