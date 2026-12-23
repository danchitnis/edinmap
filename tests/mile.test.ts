import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { decode, type Tile } from '#city/data.ts';
import { mileCells, mileInventory, planMile, frontageMesh, mileCredits } from '#city/mile/index.ts';
import survey from '#city/mile/survey.json' with { type: 'json' };
import { city } from '#city/index.ts';
import { join } from 'node:path';
await test('Royal Mile relief has traceable examples, finite triangles and stable geometry without altering web footprints', async () => {
  const tiles = new Map<number, Tile>();
  for (const id of mileCells)
    tiles.set(
      id,
      await decode(new Response(readFileSync(join('public', city.webPath, id + '.bin'))), id),
    );
  const plans = planMile(tiles);
  const inventory = mileInventory(plans);
  const references = new Set(survey.map((s) => s.id));
  assert.equal(references.size, survey.length);
  assert.equal(inventory.filter((f) => f.source === 'observed').length, survey.length);
  assert.ok(inventory.length > survey.length);
  for (const record of inventory) {
    assert.equal(
      record.source === 'observed',
      survey.some((s) => s.id === record.id && s.edge === record.edge),
    );
    for (const n of record.neighbors) assert.ok(n !== record.id && references.has(n));
  }
  for (const item of survey) {
    assert.equal(item.reference.license, 'CC-BY-SA-2.0');
    assert.match(item.reference.sha256, /^[a-f0-9]{64}$/);
    assert.match(item.reference.page, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    assert.ok(mileCredits().includes(item.reference.author));
  }
  for (const tile of tiles.values()) {
    const before = JSON.stringify([tile.b, tile.p]);
    for (const [id] of tile.b)
      for (const plan of plans.get(id) ?? []) {
        const mesh = frontageMesh(tile, plan);
        assert.ok(
          mesh.positions.length > 0 &&
            mesh.positions.length % 9 === 0 &&
            mesh.positions.every(Number.isFinite),
        );
        assert.deepEqual(mesh, frontageMesh(tile, plan));
      }
    assert.equal(JSON.stringify([tile.b, tile.p]), before);
  }
});
