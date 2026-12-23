import { test } from 'node:test';
import assert from 'node:assert/strict';
import { city } from '#city/index.ts';
import { angle, decodeView, encodeView } from '../shared/view-link.ts';
import links from './view-links.json' with { type: 'json' };

await test('shared desktop and web camera fixtures round trip at the same precision', () => {
  for (const fragment of Object.values(links)) {
    const view = decodeView(city, fragment);
    assert.ok(view);
    assert.equal(encodeView(city, view), fragment);
  }
  assert.equal(decodeView(city, links.terrain)?.bearing, -2.14);
  assert.ok(Math.abs(angle(4 * Math.PI - 0.73) + 0.73) < 1e-10);
});

await test('invalid or incompatible view links are rejected before moving', () => {
  const { map } = links;
  for (const invalid of [
    map.replace('view=1', 'view=2'),
    map.replace('edinburgh', 'other'),
    map.replace(',map,', ',flight,'),
    map.replace('city-view', 'unknown'),
    map.replace('2650000', '99999000'),
    map.replace('134000', 'NaN'),
    map.replace('3000,1', '3000,2'),
    map.replace('1239184', '0'),
    map.slice(0, map.lastIndexOf(',')),
    map + ',1',
    map + '0'.repeat(400),
    links.drone.replace('199517', '-500'),
  ])
    assert.equal(decodeView(city, invalid), undefined, invalid);
});
