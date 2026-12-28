import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import minormap, { TO_DATABASE } from './integrations/minormap.mjs';
import hoverOnlyWithAMouse from './integrations/hover.mjs';
import { MOVED } from './integrations/moved.mjs';
import { HOME } from './src/lib/address.mjs';

// MM_TARGET picks how the site is built:
//   vercel (default on Vercel): static pages plus the server route in src/server
//   node: the same, served by Node, for local end-to-end tests
//   static: pages only, for the offline copy
const target = process.env.MM_TARGET || (process.env.VERCEL ? 'vercel' : 'static');
let adapter;
if (target === 'vercel') adapter = (await import('@astrojs/vercel')).default({ maxDuration: 30 });
if (target === 'node') adapter = (await import('@astrojs/node')).default({ mode: 'standalone' });

// The database's API, a Cloudflare Worker (see cloudflare/). Browsers never call it by this address: the site passes on
// the two calls it needs, listed in integrations/minormap.mjs.
const api = process.env.MM_API_URL || 'https://minormap-api.minormap.workers.dev';

export default defineConfig({
  // Said outright, because the Vercel project also answers at its old address and could name either as its own.
  site: process.env.SITE_URL || HOME,
  integrations: [preact(), minormap({ target, api })],
  adapter,
  trailingSlash: 'ignore',
  redirects: MOVED,
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  vite: {
    define: { 'import.meta.env.PUBLIC_MM_TARGET': JSON.stringify(target), 'import.meta.env.MM_API_URL': JSON.stringify(api) },
    css: { postcss: { plugins: [hoverOnlyWithAMouse] } },
    server: { proxy: { [TO_DATABASE]: { target: api, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } } },
  },
});
