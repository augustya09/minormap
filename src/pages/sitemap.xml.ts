import type { APIRoute } from 'astro';
import { loadAll, slug } from '../lib/data';
import { GUIDES, TOOLS } from '../lib/nav';
import { LIVE_URL } from '../lib/config';
import { urlset } from '../lib/sitemap';

export const GET: APIRoute = async ({ site }) => {
  const { minors, courses } = await loadAll();
  const paths = [
    '/', '/minors/', '/courses/', '/plan/', '/guides/', '/community/', '/community/ratings/', '/community/guidelines/', '/about/', '/sources/', '/contribute/', '/privacy/',
    ...minors.map((m) => `/minors/${m.id}/`), ...courses.map((c) => `/courses/${slug(c.code)}/`), ...GUIDES.map((g) => g.u), ...TOOLS.map((t) => t.u),
  ];
  return new Response(urlset(site ?? new URL(LIVE_URL), paths.map((path) => ({ path }))), { headers: { 'content-type': 'application/xml' } });
};
