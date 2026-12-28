// Runs the Worker and its database on this machine, on the same engine Cloudflare uses (workerd), with a stand-in
// for Google. Nothing here touches the internet or a real account.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare, Response } from 'miniflare';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLIENT = 'test-client.apps.googleusercontent.com';

/** Statements of a migration. A trigger holds semicolons of its own and ends with "end;". */
function statements(sql) {
  const out = []; let cur = '';
  for (const line of sql.split('\n')) {
    if (!cur && (!line.trim() || line.startsWith('--'))) continue;
    cur += line + '\n';
    const bare = line.replace(/--.*$/, '').trimEnd();
    if (/^create trigger/.test(cur) ? /^end;$/.test(bare) : /;$/.test(bare)) { out.push(cur); cur = ''; }
  }
  if (cur.trim()) throw new Error('unfinished statement: ' + cur.slice(0, 80));
  return out;
}

export async function start({ site = 'https://minorpilani.test', oldSite = 'https://minormap.test', google = true, port } = {}) {
  const { outputFiles } = await build({ entryPoints: [path.join(root, 'src/index.ts')], bundle: true, format: 'esm', target: 'es2024', write: false, logLevel: 'error' });
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: [{ type: 'ESModule', path: 'index.js', contents: outputFiles[0].text }], compatibilityDate: '2026-12-01', d1Databases: { DB: 'test' }, ...(port ? { host: '127.0.0.1', port } : {}),
    bindings: { SITE: site, OLD_SITE: oldSite, ...(google ? { GOOGLE_CLIENT_ID: CLIENT, GOOGLE_CLIENT_SECRET: 'test-secret' } : {}) },
    // Google's side of the exchange. The "code" is the answer it should give, so each test decides who is signing in.
    async outboundService(req) {
      if (req.url !== 'https://oauth2.googleapis.com/token') return new Response('unexpected', { status: 599 });
      const f = new URLSearchParams(await req.text());
      if (f.get('client_secret') !== 'test-secret' || f.get('redirect_uri') !== `${site}/api/auth/callback` || !/^[\w-]{43}$/.test(f.get('code_verifier'))) return Response.json({ error: 'invalid_client' }, { status: 401 });
      if (f.get('code') === 'used') return Response.json({ error: 'invalid_grant' }, { status: 400 });
      const claims = { iss: 'https://accounts.google.com', aud: CLIENT, exp: Math.floor(Date.now() / 1000) + 3600, email_verified: true, hd: 'pilani.bits-pilani.ac.in', ...JSON.parse(Buffer.from(f.get('code'), 'base64url')) };
      return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` });
    },
  }));
  const db = await mf.getD1Database('DB');
  for (const f of readdirSync(path.join(root, 'migrations')).sort()) await db.batch(statements(readFileSync(path.join(root, 'migrations', f), 'utf8')).map((s) => db.prepare(s)));

  const jar = (res, old = {}) => { const c = { ...old }; for (const s of res.headers.getSetCookie()) { const [, k, v] = s.match(/^([^=]+)=([^;]*)/); if (/Max-Age=0/.test(s)) delete c[k]; else c[k] = v; } return c; };
  const header = (c) => Object.entries(c || {}).map(([k, v]) => `${k}=${v}`).join('; ');
  const raw = (p, { cookies, ...init } = {}) => mf.dispatchFetch(site + p, { redirect: 'manual', ...init, headers: { ...(cookies ? { cookie: header(cookies) } : {}), ...init.headers } });

  /** The whole trip to Google and back. Gives the cookies the browser ends up with, and where it lands. */
  async function signIn(email, { sub = 'g-' + email, next = '/community/', code, state, ...claims } = {}) {
    const a = await raw('/auth/google?next=' + encodeURIComponent(next));
    const to = new URL(a.headers.get('location')), cookies = jar(a), nonce = to.searchParams.get('nonce');
    code ??= Buffer.from(JSON.stringify({ sub, email, nonce, ...claims })).toString('base64url');
    const b = await raw(`/auth/callback?code=${code}&state=${state ?? to.searchParams.get('state')}`, { cookies });
    return { cookies: jar(b, cookies), at: b.headers.get('location'), google: to, set: b.headers.getSetCookie() };
  }
  /** Calls a function as someone (their cookies), or as a visitor. Throws the message the website would get. */
  async function rpc(cookies, fn, args = {}) {
    const r = await raw('/rpc/' + fn, { method: 'POST', cookies, headers: { 'content-type': 'application/json', origin: site }, body: JSON.stringify(args) });
    const j = await r.json();
    if (!r.ok) throw Object.assign(new Error(j.message), { status: r.status });
    return j;
  }
  const sql = (q, ...a) => db.prepare(q).bind(...a).all().then((r) => r.results);
  return { mf, db, sql, raw, rpc, signIn, jar, header, site, oldSite, stop: () => mf.dispose() };
}
