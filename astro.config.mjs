import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';
import { checkPublic, checkWorker } from './tools/web-deploy.ts';

export default defineConfig({
  srcDir: './apps/web',
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' } },
  integrations: [
    {
      name: 'web-only',
      hooks: {
        'astro:build:start': () => checkPublic(),
        'astro:build:done': () => checkWorker(),
      },
    },
  ],
  adapter: cloudflare(),
});
