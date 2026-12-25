// Signing in with Google, and staying signed in.
//
// 1. /auth/google sends the browser to Google with a one-time code kept in a cookie.
// 2. Google sends it back to /auth/callback. We swap Google's code for the person's address, directly with
//    Google, and check that it is a BITS account.
// 3. The browser gets a session in two cookies. `mm` is out of reach of scripts on the page. `mm-in` isn't, and
//    both are needed, so the page can sign someone out by itself even when this server can't be reached.
import { base64url, Ctx, NOW, random, sha256, TODAY, type Env, type Me } from './db';

const DAYS = 60;
const secure = (env: Env) => env.SITE.startsWith('https:');
const cookie = (env: Env, name: string, value: string, age: number, opts = '') =>
  `${name}=${value}; Path=/; Max-Age=${age}; SameSite=Lax${secure(env) ? '; Secure' : ''}${opts}`;
// The __Host- prefix makes browsers refuse a copy of this cookie set by anyone else.
const MAIN = (env: Env) => (secure(env) ? '__Host-mm' : 'mm');
const read = (req: Request) => Object.fromEntries((req.headers.get('cookie') || '').split(/;\s*/).filter(Boolean).map((c) => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));

const sessionCookies = (env: Env, a: string, b: string) => [cookie(env, MAIN(env), a, DAYS * 86400, '; HttpOnly'), cookie(env, 'mm-in', b, DAYS * 86400)];
export const clearCookies = (env: Env) => [cookie(env, MAIN(env), '', 0, '; HttpOnly'), cookie(env, 'mm-in', '', 0)];

function token(req: Request, env: Env): [string, string] | null {
  const bearer = req.headers.get('authorization')?.match(/^Bearer ([\w-]{20,})\.([\w-]{10,})$/); // the website's own server, asking for a student
  if (bearer) return [bearer[1], bearer[2]];
  const c = read(req), a = c[MAIN(env)], b = c['mm-in'];
  return a && b ? [a, b] : null;
}

/** Who is asking. `cookies` keeps the browser's in step: longer for people who are active, gone when a session has ended. */
export async function whoIs(req: Request, env: Env): Promise<{ me: Me | null; cookies: string[] }> {
  const t = token(req, env);
  if (!t) return { me: null, cookies: [] };
  const hash = await sha256(t.join('.'));
  const row = await env.DB.prepare(`select p.id, p.handle, p.role, p.banned, s.seen_at from sessions s join profiles p on p.id = s.user_id where s.hash = ? and s.expires_at > ${NOW}`).bind(hash).first<Me & { seen_at: string }>();
  if (!row) return { me: null, cookies: clearCookies(env) };
  const { seen_at, ...me } = row;
  if (Date.now() - Date.parse(seen_at) < 86400e3) return { me, cookies: [] };
  await env.DB.prepare(`update sessions set seen_at = ${NOW}, expires_at = ? where hash = ?`).bind(expiry(), hash).run();
  return { me, cookies: sessionCookies(env, ...t) };
}
const expiry = () => new Date(Date.now() + DAYS * 86400e3).toISOString();

export const googleOn = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

function go(to: string, cookies: string[] = []) {
  const h = new Headers({ location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
}
/** Only ever return to a page on the site. */
function safeNext(env: Env, next: string | null) {
  try {
    const u = new URL(next || '/community/', env.SITE);
    if (u.origin === new URL(env.SITE).origin && !u.pathname.startsWith('/api/') && u.href.length < 600) return u.pathname + u.search + u.hash;
  } catch {}
  return '/community/';
}
const sorry = (env: Env, why: string, next: string, cookies: string[] = []) => go(`${env.SITE}/community/signin/?error=${why}&next=${encodeURIComponent(next)}`, cookies);

export async function toGoogle(req: Request, env: Env) {
  const next = safeNext(env, new URL(req.url).searchParams.get('next'));
  if (!googleOn(env)) return sorry(env, 'off', next);
  const [state, nonce, verifier] = [random(18), random(18), random(32)];
  const domains = await allowed(env);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const to = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  to.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!, redirect_uri: `${env.SITE}/api/auth/callback`, response_type: 'code', scope: 'openid email',
    state, nonce, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account', hd: domains.length === 1 ? domains[0] : '*',
  }).toString();
  return go(to.href, [cookie(env, 'mm-oauth', [state, nonce, verifier, base64url(new TextEncoder().encode(next))].join('.'), 600, '; HttpOnly')]);
}

export async function fromGoogle(req: Request, env: Env) {
  const p = new URL(req.url).searchParams;
  const done = [cookie(env, 'mm-oauth', '', 0, '; HttpOnly')];
  const [state, nonce, verifier, packed] = (read(req)['mm-oauth'] || '').split('.');
  let next = '/community/';
  try { next = safeNext(env, new TextDecoder().decode(Uint8Array.from(atob(packed.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))); } catch {}
  if (!state || p.get('state') !== state) return sorry(env, 'expired', next, done);
  if (p.get('error')) return sorry(env, p.get('error') === 'access_denied' ? 'cancelled' : 'failed', next, done);
  if (!googleOn(env)) return sorry(env, 'off', next, done);

  let claims: any;
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({ grant_type: 'authorization_code', code: p.get('code') || '', client_id: env.GOOGLE_CLIENT_ID!, client_secret: env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${env.SITE}/api/auth/callback`, code_verifier: verifier }),
    });
    const j: any = await r.json();
    if (!r.ok) throw new Error(`${r.status} ${j.error}`);
    // The token came straight from Google over TLS, so its signature needs no separate check (OpenID Connect Core, 3.1.3.7).
    claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), (c: string) => c.charCodeAt(0))));
    if (!/^(https:\/\/)?accounts\.google\.com$/.test(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID || claims.nonce !== nonce || claims.exp * 1000 < Date.now()) throw new Error('unexpected token');
  } catch (e: any) {
    console.error('google sign-in failed:', e?.message);
    return sorry(env, 'failed', next, done);
  }
  // `hd` is only there for accounts run by an organisation. Without it, this could be a private Google account that
  // was opened with a college address.
  const email = String(claims.email || '').toLowerCase();
  if (!claims.sub || claims.email_verified !== true || !claims.hd || !(await allowed(env)).includes(email.split('@')[1])) return sorry(env, 'domain', next, done);

  const user = await join(env, String(claims.sub), email);
  const [a, b] = [random(32), random(12)];
  await env.DB.prepare('insert into sessions (hash, user_id, expires_at) values (?, ?, ?)').bind(await sha256(`${a}.${b}`), user, expiry()).run();
  return go(env.SITE + next, [...done, ...sessionCookies(env, a, b)]);
}

const allowed = async (env: Env): Promise<string[]> => JSON.parse((await env.DB.prepare('select allowed_domains from settings').first<string>('allowed_domains')) || '[]');

/** Finds the person's account, or opens one with a random handle. */
async function join(env: Env, sub: string, email: string): Promise<string> {
  const c = new Ctx(env, null);
  const old = await c.one<{ id: string; sub: string; email: string }>('select id, sub, email from users where sub = ?1 or email = ?2 order by sub = ?1 desc limit 1', sub, email);
  if (old) {
    if (old.sub !== sub || old.email !== email) await c.q('update users set sub = ?, email = ? where id = ?', sub, email, old.id).run();
    return old.id;
  }
  const fp = await sha256(`${await env.DB.prepare('select secret from settings').first<string>('secret')}:${email}`);
  const m = email.match(/^([fhp])(\d{4})/);
  const batch = m && Number(m[2]) >= 1964 && Number(m[2]) <= 2100 ? Number(m[2]) : null;
  const id = crypto.randomUUID();
  for (let i = 0; ; i++) {
    try {
      await c.write(
        c.q('insert into users (id, sub, email, fp) values (?, ?, ?, ?)', id, sub, email, fp),
        c.q('insert into profiles (id, handle, batch, degree, banned) values (?1, ?2, ?3, ?4, coalesce((select banned from former where fp = ?5), 0))', id, i < 5 ? handle() : `Member${random(8).replace(/\W/g, '')}`, batch, m?.[1], fp),
        c.q(`insert into quotas (user_id, bucket, n, lim) select ?1, e.key, e.value ->> 'n', e.value ->> 'lim' from former f, json_each(f.quotas) e where f.fp = ?2 and f.day = ${TODAY}`, id, fp),
        c.q('delete from former where fp = ?', fp),
      );
      return id;
    } catch (e: any) {
      if (/UNIQUE constraint failed: profiles.handle/.test(e?.message) && i < 6) continue; // that handle is taken
      const now = await c.one<{ id: string }>('select id from users where sub = ?', sub); // two tabs at once
      if (now) return now.id;
      throw e;
    }
  }
}

const FIRST = 'Amber Azure Brisk Calm Clever Cobalt Coral Crimson Daring Deft Eager Fern Gentle Golden Hazel Indigo Jade Keen Lively Lunar Maple Mellow Nimble Olive Plucky Quiet Rapid Rustic Saffron Sage Solar Steady Swift Teal Tidy Vivid Wise Zesty Bold Bright'.split(' ');
const SECOND = 'Kestrel Otter Falcon Lynx Heron Ibex Marten Osprey Panda Quail Raven Sparrow Tiger Viper Wombat Yak Zebra Bison Crane Dingo Egret Finch Gecko Hare Koala Lemur Mongoose Narwhal Oriole Puffin Robin Swift Tapir Urial Vole Weasel Badger Cheetah Dolphin Peacock'.split(' ');
function handle() {
  const pick = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
  return FIRST[pick(FIRST.length)] + SECOND[pick(SECOND.length)] + (10 + pick(990));
}

export async function signOut(req: Request, env: Env) {
  const t = token(req, env);
  if (t) await env.DB.prepare('delete from sessions where hash = ?').bind(await sha256(t.join('.'))).run();
  return clearCookies(env);
}
