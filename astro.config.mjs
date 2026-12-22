import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  srcDir: './apps/web',
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' } },
  adapter: cloudflare(),
});