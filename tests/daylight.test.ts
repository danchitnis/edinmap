import { test } from 'node:test';
import assert from 'node:assert/strict';
import { civil, fromCivil, skyAt, CityClock } from '../shared/daylight.ts';
import references from './sky.json' with { type: 'json' };

void test('The map opens paused at Edinburgh solar noon on the June solstice', () => {
  const clock = new CityClock();
  const noon = fromCivil('2026-06-21T13:15');
  assert.equal(clock.rate, 0);
  assert.equal(clock.instant(), noon);
  assert.equal(clock.instant(86400000), noon);
  for (const offset of [-60, 60]) {
    assert.ok(skyAt(noon).sun.y > skyAt(noon + offset).sun.y);
  }
});

// USNO celnav Hc - parallax - refraction (centre), Zn from true north.
// USNO one-day fraction is evaluated at 12 UTC, times at a flat horizon.
void test('Edinburgh solar and lunar reference instants', () => {
  for (const { utc, alt, az, ma, mz, phase, date, rise, set } of references) {
    const { sun, moon } = skyAt(utc);
    for (const [p, height, bearing] of [
      [sun, alt, az],
      [moon, ma, mz],
    ] as const) {
      if (height === null || bearing === null) continue;
      assert.ok(Math.abs((Math.asin(p.y) * 180) / Math.PI - height) < 0.5);
      assert.ok(
        Math.abs((((Math.atan2(p.x, -p.z) * 180) / Math.PI - 1.029193 + 360) % 360) - bearing) <
          0.5,
      );
    }
    const at = (time: string) => Date.parse(date + 'T' + time + 'Z') / 1000;
    assert.ok(Math.abs(skyAt(at('12:00')).phase * 100 - phase) < 1);
    for (const time of [rise, set]) {
      const direction = time === rise ? 1 : -1;
      assert.ok(skyAt(at(time) - direction * 180).sun.y < -0.00465);
      assert.ok(skyAt(at(time) + direction * 180).sun.y > -0.00465);
    }
  }
});
void test('Manual, accelerated and repeated hours use Edinburgh time', () => {
  for (const [local, iso] of [
    ['2024-02-29T23:30', '2024-02-29T23:30'],
    ['2026-03-29T01:30', '2026-03-29T02:30'],
    ['2026-10-25T01:30', '2026-10-25T01:30'],
  ] as const)
    assert.equal(new Date(civil(fromCivil(local)) * 1000).toISOString().slice(0, 16), iso);
  assert.equal(fromCivil('2026-10-25T01:30'), Date.parse('2026-10-25T00:30Z') / 1000);
  const c = new CityClock();
  const base = fromCivil('2026-06-21T23:55');
  c.set(600, base, 0);
  for (let i = 0; i < 144; i++) c.instant((1000 * i) / 144);
  assert.equal(c.instant(1000), base + 600);
  c.set(0, base, 0);
  assert.equal(c.instant(86400000), base);
  assert.ok(
    skyAt(fromCivil('2026-12-21T20:00')).homes > skyAt(fromCivil('2026-12-22T03:00')).homes,
  );
});

void test('Landmark colours use the exact local evening, including the year', () => {
  const evening = (time: string) => skyAt(fromCivil(time)).eventDate;
  assert.equal(evening('2020-11-30T02:15'), -1);
  assert.equal(evening('2020-11-30T20:00'), 201130);
  assert.equal(evening('2020-12-01T00:00'), -1);
  assert.equal(evening('2026-11-30T20:00'), 261130);
  assert.equal(evening('2025-03-21T20:00'), 250321);
  assert.equal(evening('2026-06-21T12:00'), 260621);
});
