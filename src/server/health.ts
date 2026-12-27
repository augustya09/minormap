// "Is it working?", for the check on GitHub and anyone watching the site.
import type { APIRoute } from 'astro';

export const prerender = false;
export const GET: APIRoute = async () => {
  const started = Date.now();
  let db: { ok: boolean; courses: number; minors: number } | null = null;
  try {
    const r = await fetch(`${import.meta.env.MM_API_URL}/rpc/heartbeat`, { method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!r.ok) throw new Error(`the database answered ${r.status}`);
    db = await r.json();
  } catch (e: any) { console.error('health check failed', e?.message); }
  const ok = Boolean(db?.ok && db.courses > 0);
  return new Response(JSON.stringify({ ok, database: ok ? 'up' : 'down', courses: db?.courses ?? null, minors: db?.minors ?? null, ms: Date.now() - started }), {
    status: ok ? 200 : 503,
    headers: { 'content-type': 'application/json', 'cache-control': ok ? 'public, max-age=0, s-maxage=60' : 'no-store' },
  });
};
