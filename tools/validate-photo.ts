import assert from 'node:assert/strict';
import recipe from '#city/castle-photo.json' with { type: 'json' };

// Reject unrecognised fields so that only the reviewed metadata and measured
// dimensions can travel from an external reconstruction cache into a pack.
export function validatePhoto(photo: {
  recipe: unknown;
  rows: { offset: number; width: number }[][];
}) {
  assert.deepEqual(photo, { recipe, rows: photo.rows });
  assert.ok(Array.isArray(photo.rows));
  assert.equal(photo.rows.length, recipe.rows.length);
  for (const row of photo.rows) {
    assert.ok(Array.isArray(row));
    assert.equal(row.length, recipe.bays.length);
    for (const [i, bay] of row.entries()) {
      const { offset, width } = bay;
      assert.deepEqual(bay, { offset, width });
      assert.ok(Number.isFinite(offset) && Number.isFinite(width));
      const u = recipe.wall[0]! + offset * (recipe.wall[1]! - recipe.wall[0]!);
      assert.ok(Math.abs(u - recipe.bays[i]!) < 3 && width > 0.018 && width < 0.05);
    }
  }
}
