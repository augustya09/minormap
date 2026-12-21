import { defineConfig } from 'astro/config';
import preact from '@astrojs/preact';

// MM_TARGET picks how the site is built:
//   vercel (default on Vercel): static pages plus the /api/assistant function
//   node: the same, served by Node, for local end-to-end tests
//   static: pages only, for the offline copy. Community features say they are live on the website.
const target = process.env.MM_TARGET || (process.env.VERCEL ? 'vercel' : 'static');
let adapter;
if (target === 'vercel') adapter = (await import('@astrojs/vercel')).default({ maxDuration: 120 });
if (target === 'node') adapter = (await import('@astrojs/node')).default({ mode: 'standalone' });

// The assistant endpoint exists only when there's a server to run it.
const api = {
  name: 'minormap-api',
  hooks: {
    'astro:config:setup': ({ injectRoute }) => {
      if (target !== 'static') injectRoute({ pattern: '/api/assistant', entrypoint: './src/server/assistant.ts', prerender: false });
    },
  },
};

export default defineConfig({
  site: process.env.SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined),
  integrations: [preact(), api],
  adapter,
  trailingSlash: 'ignore',
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
  vite: { define: { 'import.meta.env.PUBLIC_MM_TARGET': JSON.stringify(target) } },
});
