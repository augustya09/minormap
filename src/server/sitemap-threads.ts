// Every public thread, for search engines. The pages that don't change are in /sitemap.xml.
import type { APIRoute } from 'astro';
import { serverRpc } from '../lib/server';
import { urlset } from '../lib/sitemap';

export const prerender = false;
export const GET: APIRoute = async ({ site, url }) => {
  const base = site ?? new URL(url.origin);
  const rows: { path: string; date: string }[] = [];
  try {
    for (let offset = 0; offset < 1000; offset += 50) {
      const r = await serverRpc<{ items: { id: number; last_activity_at: string }[]; total: number }>('list_posts', { p_sort: 'new', p_limit: 50, p_offset: offset });
      rows.push(...r.items.map((p) => ({ path: `/community/thread/?id=${p.id}`, date: p.last_activity_at.slice(0, 10) })));
      if (rows.length >= r.total || r.items.length === 0) break;
    }
  } catch (e: any) {
    console.error('thread sitemap failed', e?.message);
    return new Response('Try again later', { status: 503, headers: { 'retry-after': '3600' } });
  }
  return new Response(urlset(base, rows), { headers: { 'content-type': 'application/xml', 'cache-control': 'public, max-age=0, s-maxage=3600' } });
};
