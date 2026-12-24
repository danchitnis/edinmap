import { desktopPack, checkDir } from './paths.ts';
// Smoke-test the actual walking controller, including the extra city obstacles.
// Run after tools/verify.ts has matched views and hashes against this checkout.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import views from '#city/district-views.json' with { type: 'json' };

const pack = process.argv[2] ?? desktopPack;
const index = JSON.parse(readFileSync(join(pack, 'city.json'), 'utf8')) as { kit?: string };
if (index.kit) {
  mkdirSync(checkDir, { recursive: true });
  const dir = mkdtempSync(join(checkDir, 'walks-'));
  const file = join(dir, 'walk.json');
  try {
    for (const { label, pos, yaw } of views) {
      const x = pos[0]!;
      const z = pos[2]!;
      const end = [x + 6 * Math.sin(yaw), z - 6 * Math.cos(yaw)];
      writeFileSync(file, JSON.stringify([[x, z], end]));
      console.log('Checking walk from', label);
      execFileSync('build/desktop/target/release/edinmap', [pack, '--walk-route', file], {
        stdio: 'inherit',
      });
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
}
