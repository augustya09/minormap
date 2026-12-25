import type { APIRoute } from 'astro';
import { LIVE_URL } from '../lib/config';

export const GET: APIRoute = ({ site }) => {
  const u = (p: string) => new URL(p, site ?? LIVE_URL).href;
  return new Response(`User-agent: *\nDisallow: /api/\nDisallow: /auth/\n\nSitemap: ${u('/sitemap.xml')}\nSitemap: ${u('/sitemap-threads.xml')}\n`, { headers: { 'content-type': 'text/plain' } });
};
