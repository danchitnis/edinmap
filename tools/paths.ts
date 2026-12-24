// Node-only build paths, relative to the checkout. Keep raw inputs out of web assets.
import { join } from 'node:path';
import { city } from '#city/index.ts';

export const cityInputs = process.env.CITY_CACHE || join('data', city.id, 'inputs');
export const desktopPack = join('build', 'desktop', city.id);
export const checkDir = join('build', 'checks');
export const releaseDir = join('build', 'releases');
export const webStage = join('build', 'staging', 'web');
export const webBuild = join('build', 'web');
export const pythonEnv = join(process.env.CITY_CACHE || '.city-cache', 'venv');
export const cityPython = process.env.CITY_PYTHON || join(pythonEnv, 'bin', 'python');
