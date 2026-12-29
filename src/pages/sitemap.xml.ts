import type { APIRoute } from 'astro';
import { loadAll, slug } from '../lib/data';
import { TOOLS } from '../lib/nav';
import { HOME } from '../lib/config';

export const GET: APIRoute = async ({ site }) => {
  const { minors, courses } = await loadAll();
  const paths = [
    '/', '/courses/', '/papers/', '/plan/', '/rules/', '/about/', '/privacy/',
    ...minors.map((m) => `/minors/${m.id}/`), ...courses.map((c) => `/courses/${slug(c.code)}/`), ...TOOLS.map((t) => t.u),
  ];
  const urls = paths.map((p) => `<url><loc>${new URL(p, site ?? HOME).href}</loc></url>`).join('\n');
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`, { headers: { 'content-type': 'application/xml' } });
};
