// Run against one pack with the union of the current and previous flags.
// Use the CSV inventory rather than a glob so stale JSON cannot add probes.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const [pack, report, baseline] = process.argv.slice(2);
if (!pack || !report)
  throw Error('Supply a pack and a crossing report, optionally a baseline report');
const viewer = join('build', 'desktop', 'target', 'release', 'edinmap');
const out = join(report, 'walks');
mkdirSync(out, { recursive: true });
function inventory(folder: string) {
  const [, ...rows] = readFileSync(join(folder, 'crossings.csv'), 'utf8').trim().split(/\r?\n/);
  return rows.map((row, i) => {
    const fields = row.split(',');
    if (fields[0] !== String(i) || fields.length !== 9) throw Error('Invalid crossing row ' + i);
    return { pair: fields.slice(1, 3).join(','), flagged: fields[8] === 'true' };
  });
}
const current = inventory(report);
const previous = baseline ? inventory(baseline) : current;
if (current.length !== previous.length || current.some((r, i) => r.pair !== previous[i]!.pair))
  throw Error('Compare reports made from the same route survey');
const results = ['index,upper_id,lower_id,start_end'];
let failed = 0;
// Keep a single native viewer active even on large surveys.
for (const [i, row] of current.entries()) {
  const wasFlagged = previous[i]!.flagged;
  if (!row.flagged && !wasFlagged) continue;
  const source = (wasFlagged && baseline) || report;
  const path = JSON.parse(readFileSync(join(source, i + '.json'), 'utf8')) as [number, number][];
  // Overlapping routes have the same x/z. A cold start can select the
  // upper deck. Never splice two halves or teleport at the far end.
  let outcome = 'failed';
  for (const direction of ['forward', 'reverse']) {
    const name = join(out, i + '-' + direction);
    const route = [...path, ...path.slice(0, -1).reverse()];
    writeFileSync(name + '.json', JSON.stringify(route) + '\n');
    const run = spawnSync(viewer, [pack, '--walk-route', name + '.json'], {
      encoding: 'utf8',
      timeout: 90000,
    });
    if (run.error) throw run.error;
    if (run.signal) throw Error('Walk interrupted by ' + run.signal);
    writeFileSync(name + '.log', run.stdout + run.stderr);
    if (run.status === 0) {
      outcome = direction;
      break;
    }
    path.reverse();
  }
  results.push([i, row.pair, outcome].join(','));
  if (outcome === 'failed') {
    console.error('Failed both starts for crossing', i);
    failed++;
  }
}
writeFileSync(join(report, 'walks.csv'), results.join('\n') + '\n');
console.log({ roundTrips: results.length - 1, failed });
if (failed) process.exitCode = 1;
