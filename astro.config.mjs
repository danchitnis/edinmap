import { defineConfig } from 'astro/config';

import cloudflare from '@astrojs/cloudflare';

export default defineConfig({
  devToolbar: { enabled: false },
  vite: { worker: { format: 'es' } },
  adapter: cloudflare(),
});