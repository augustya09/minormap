// minor.pilani's API: the one door to the database. The website uses send_feedback, log_error and heartbeat. The other
// functions, and sign-in, belonged to the community, which is no longer on the site.
//   POST /rpc/<name>      one of the functions in api.ts, with its arguments as JSON
//   GET  /auth/google     start signing in          GET  /auth/callback   where Google sends people back
//   GET  /auth/status     is sign-in switched on?   POST /auth/signout
import { api, tidy } from './api';
import { clearCookies, fromGoogle, googleOn, signOut, toGoogle, whoIs } from './auth';
import { Ctx, Fail, type Env } from './db';

const MAX_BODY = 64 * 1024;

function json(value: unknown, status = 200, cookies: string[] = []) {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(JSON.stringify(value ?? null), { status, headers: h });
}

async function handle(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);
  if (req.method === 'GET') {
    if (pathname === '/auth/status') return json({ google: googleOn(env) });
    if (pathname === '/auth/google') return toGoogle(req, env);
    if (pathname === '/auth/callback') return fromGoogle(req, env);
    return json({ message: 'Not found' }, 404);
  }
  if (req.method !== 'POST') return json({ message: 'Not allowed' }, 405);
  // Browsers say which site a request comes from. Another site must not be able to act for someone who is signed in here.
  const origin = req.headers.get('origin');
  if (origin && origin !== env.SITE && origin !== env.OLD_SITE) return json({ message: 'MM_FORBIDDEN: wrong site' }, 403);
  if (!/^application\/json\b/.test(req.headers.get('content-type') || '')) return json({ message: 'Send JSON' }, 415);
  if (pathname === '/auth/signout') return json({ ok: true }, 200, await signOut(req, env));

  const name = pathname.match(/^\/rpc\/([a-z_]+)$/)?.[1];
  if (!name || !Object.hasOwn(api, name)) return json({ message: 'Not found' }, 404);
  if (Number(req.headers.get('content-length')) > MAX_BODY) return json({ message: 'MM_INPUT: that is too long' }, 413);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ message: 'MM_INPUT: that is too long' }, 413);
  let args: any;
  try { args = raw ? JSON.parse(raw) : {}; } catch { return json({ message: 'Send JSON' }, 400); }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return json({ message: 'Send JSON' }, 400);

  const { me, cookies } = await whoIs(req, env);
  try {
    const value = await api[name](new Ctx(env, me), args);
    return json(value, 200, name === 'delete_me' ? clearCookies(env) : cookies);
  } catch (e) {
    if (e instanceof Fail) return json({ message: e.message }, e.status, cookies);
    throw e;
  }
}

export default {
  async fetch(req, env) {
    try { return await handle(req, env); } catch (e: any) {
      console.error(new URL(req.url).pathname, e?.message);
      return json({ message: 'Something went wrong' }, 500);
    }
  },
  async scheduled(_event, env) { await tidy(new Ctx(env, null)); },
} satisfies ExportedHandler<Env>;
