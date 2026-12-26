import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateWebManifest } from './cities/edinburgh/pipeline/manifest.ts';
import { publicRoot, cityWeb } from './tools/paths.ts';
import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import { webOverview } from './tools/web-overview.ts';
import { checkPublic, checkWorker } from './tools/web-deploy.ts';
import { webBlender } from './tools/web-blender.ts';

const manifest = readFileSync(join(cityWeb, 'manifest.json'));
const files = validateWebManifest(JSON.parse(manifest));
const blender = webBlender(files);
// Pin just the public layers in the client. Opening Layers should never
// require the full inventory of city tiles and street sections.
const library = files['layers.dat']
  ? JSON.stringify(
      Object.fromEntries(
        Object.entries(files).filter(([k]) =>
          /^(layers|layer-\d+|calendar|departures-\d+)\.dat$/.test(k),
        ),
      ),
    )
  : '';
export default defineConfig({
  publicDir: publicRoot,
  srcDir: './apps/web',
  devToolbar: { enabled: false },
  vite: {
    define: {
      'import.meta.env.PUBLIC_LIBRARY': JSON.stringify(library),
      'import.meta.env.PUBLIC_BLENDER': JSON.stringify(JSON.stringify(blender.inventory)),
    },
    worker: { format: 'es' },
  },
  integrations: [
    {
      name: 'web-only',
      hooks: {
        'astro:build:start': () => checkPublic(),
        'astro:build:done': async () => checkWorker(await webOverview(cityWeb), blender.files),
        'astro:server:setup': ({ server }) => {
          for (const [name, bytes] of blender.files) {
            server.middlewares.use('/' + name, (_req, res) => {
              res.setHeader('Content-Type', 'application/octet-stream');
              res.end(bytes);
            });
          }
          let overview;
          server.middlewares.use('/city-overview.webp', async (_req, res, next) => {
            try {
              overview ??= webOverview(cityWeb);
              res.setHeader('Content-Type', 'image/webp');
              res.end(await overview);
            } catch (error) {
              overview = undefined;
              next(error);
            }
          });
        },
      },
    },
  ],
  adapter: cloudflare(),
});
