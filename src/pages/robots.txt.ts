import type { APIRoute } from 'astro';
import { HOME } from '../lib/config';

export const GET: APIRoute = ({ site }) => {
  const u = (p: string) => new URL(p, site ?? HOME).href;
  return new Response(`User-agent: *\nDisallow: /api/\n\nSitemap: ${u('/sitemap.xml')}\n`, { headers: { 'content-type': 'text/plain' } });
};
