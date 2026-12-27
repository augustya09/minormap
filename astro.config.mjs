import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';
import minormap from './integrations/minormap.mjs';
import hoverOnlyWithAMouse from './integrations/hover.mjs';

// MM_TARGET picks how the site is built:
//   vercel (default on Vercel): static pages plus the server routes in src/server
//   node: the same, served by Node, for local end-to-end tests
//   static: pages only, for the offline copy. Community features say they are live on the website.
const target = process.env.MM_TARGET || (process.env.VERCEL ? 'vercel' : 'static');
let adapter;
if (target === 'vercel') adapter = (await import('@astrojs/vercel')).default({ maxDuration: 120 });
if (target === 'node') adapter = (await import('@astrojs/node')).default({ mode: 'standalone' });

// The database's API, a Cloudflare Worker (see cloudflare/). Browsers never call it by this address: the site passes
// /api/rpc/ and /api/auth/ on to it, so sign-in cookies belong to the site itself.
const api = process.env.MM_API_URL || 'https://minormap-api.minormap.workers.dev';
const ai = target !== 'static' && process.env.ANTHROPIC_API_KEY ? 'on' : 'off';

export default defineConfig({
  site: process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  integrations: [preact(), minormap({ target, api })],
  adapter,
  trailingSlash: 'ignore',
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  vite: {
    define: { 'import.meta.env.PUBLIC_MM_TARGET': JSON.stringify(target), 'import.meta.env.PUBLIC_MM_AI': JSON.stringify(ai), 'import.meta.env.MM_API_URL': JSON.stringify(api) },
    css: { postcss: { plugins: [hoverOnlyWithAMouse] } },
    server: { proxy: { '^/api/(rpc|auth)/': { target: api, changeOrigin: true, rewrite: (p) => p.replace(/^\/api/, '') } } },
  },
});
