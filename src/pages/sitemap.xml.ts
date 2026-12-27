import type { APIRoute } from 'astro';
import { loadAll, slug } from '../lib/data';
import { GUIDES, TOOLS } from '../lib/nav';
import { LIVE_URL } from '../lib/config';

export const GET: APIRoute = async ({ site }) => {
  const { minors, courses } = await loadAll();
  const paths = [
    '/', '/minors/', '/courses/', '/study/', '/plan/', '/guides/', '/about/', '/sources/', '/contribute/', '/privacy/',
    ...minors.map((m) => `/minors/${m.id}/`), ...courses.map((c) => `/courses/${slug(c.code)}/`), ...GUIDES.map((g) => g.u), ...TOOLS.map((t) => t.u),
  ];
  const urls = paths.map((p) => `<url><loc>${new URL(p, site ?? LIVE_URL).href}</loc></url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, { headers: { 'content-type': 'application/xml' } });
};
