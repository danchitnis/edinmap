import test from 'node:test';
import assert from 'node:assert/strict';
import { insideBypass } from '#city/survey/bypass.ts';

await test('survey area follows the A720 and closes north of the coast', () => {
  assert.ok(insideBypass([3000, -1600])); // New Town
  assert.ok(insideBypass([4600, -3980])); // Leith
  assert.ok(insideBypass([-4090, -3610])); // Cramond
  assert.ok(insideBypass([-4450, 57])); // Gyle
  assert.ok(insideBypass([1350, 3900])); // south of Braid Hills
  assert.ok(insideBypass([8100, -1070])); // Portobello
  assert.ok(!insideBypass([-7500, -950])); // airport
  assert.ok(!insideBypass([11923, 491])); // Inveresk
  assert.ok(!insideBypass([10500, 5000])); // Dalkeith
  assert.ok(!insideBypass([-4450, 3000])); // west of the carriageway
  assert.ok(!insideBypass([4600, -7000])); // Forth
});
