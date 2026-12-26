// Node-only build paths, relative to the checkout. Keep raw inputs out of web assets.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { city } from '#city/index.ts';

export const cityInputs = process.env.CITY_CACHE || join('data', city.id, 'inputs');
export const blenderRoot = join('data', city.id, 'blender');
export const desktopPack = join('build', 'desktop', city.id);
export const checkDir = join('build', 'checks');
export const releaseDir = join('build', 'releases');
export const webStage = join('build', 'staging', 'web');
// Only local development and installed-pack checks follow the app. Never
// supply local timetable data to a production web build implicitly.
export function installedStage() {
  const resources = join('build', 'desktop', 'Edinmap.app', 'Contents', 'Resources');
  const marker = join(resources, 'street-stage.txt');
  if (!existsSync(marker)) return;
  const name = readFileSync(marker, 'utf8').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,48}$/.test(name)) throw Error('Invalid street stage');
  const stage = join(webStage, name);
  const bytes = readFileSync(join(stage, 'public', city.webPath, 'manifest.json'));
  const pack = JSON.parse(readFileSync(join(resources, city.id, 'city.json'), 'utf8')) as {
    revision: string;
  };
  if (createHash('sha256').update(bytes).digest('hex') !== pack.revision)
    throw Error('The installed app and local street stage have different revisions.');
  return stage;
}
const stage =
  process.env.CITY_STREET_STAGE ||
  (process.env.npm_lifecycle_event === 'dev' ? installedStage() : undefined);
export const publicRoot = stage ? join(stage, 'public') : 'public';
export const cityWeb = join(publicRoot, city.webPath);
export function webForPack(folder: string) {
  if (
    folder !== desktopPack ||
    process.env.CITY_STREET_STAGE ||
    !lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink()
  )
    return cityWeb;
  const installed = installedStage();
  return installed ? join(installed, 'public', city.webPath) : cityWeb;
}
export const webBuild = process.env.CITY_STREET_STAGE
  ? join(process.env.CITY_STREET_STAGE, 'site')
  : join('build', 'web');
export const pythonEnv = join(process.env.CITY_CACHE || '.city-cache', 'venv');
export const cityPython = process.env.CITY_PYTHON || join(pythonEnv, 'bin', 'python');
