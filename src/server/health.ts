// "Is it working?" for the daily job on Vercel and the check on GitHub. Asking the database also clears old rows
// and counts as activity, so the free plan doesn't pause it.
import type { APIRoute } from 'astro';
import { publicRpc } from '../lib/server';

export const prerender = false;
export const GET: APIRoute = async () => {
  const started = Date.now();
  let db: { ok: boolean; courses: number; minors: number } | null = null;
  try { db = await publicRpc('heartbeat', {}, 15000); } catch (e: any) { console.error('health check failed', e?.message); }
  const ok = Boolean(db?.ok && db.courses > 0);
  return new Response(JSON.stringify({ ok, database: ok ? 'up' : 'down', courses: db?.courses ?? null, minors: db?.minors ?? null, assistant: process.env.ANTHROPIC_API_KEY ? 'on' : 'off', ms: Date.now() - started }), {
    status: ok ? 200 : 503,
    headers: { 'content-type': 'application/json', 'cache-control': ok ? 'public, max-age=0, s-maxage=60' : 'no-store' },
  });
};
