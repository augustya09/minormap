// The built site on this machine, the way Vercel serves it: Node on 4401, and in front of it a small proxy on 4400
// that adds the security headers and passes the database's calls on to whatever is listening on 9911.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TO_DATABASE } from '../../integrations/minormap.mjs';

export const SITE = 'http://127.0.0.1:4400';
export const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../dist');

export async function startSite() {
  if (!existsSync(path.join(dist, 'headers.json'))) { console.error('Build first: npm run build:e2e'); process.exit(1); }
  const headers = JSON.parse(readFileSync(path.join(dist, 'headers.json'), 'utf8'));
  const server = spawn(process.execPath, [path.join(dist, 'server/entry.mjs')], { env: { ...process.env, HOST: '127.0.0.1', PORT: '4401' }, stdio: ['ignore', 'ignore', 'inherit'] });
  process.on('exit', () => server.kill()); // also when the checks crash, or the next run would talk to this one's old build
  let stopped = false;
  server.on('exit', () => { if (!stopped) { console.error('The site stopped or could not start. Is another copy still running on 4401?'); process.exit(1); } });
  const proxy = http.createServer((q, s) => {
    const call = q.url.match(TO_DATABASE)?.[1];
    const r = http.request({ host: '127.0.0.1', port: call ? 9911 : 4401, path: call ? `/rpc/${call}` : q.url, method: q.method, headers: { ...q.headers, host: '127.0.0.1:4400' } }, (a) => { s.writeHead(a.statusCode, { ...a.headers, ...headers }); a.pipe(s); });
    r.on('error', () => { s.writeHead(502); s.end(); });
    q.pipe(r);
  }).listen(4400, '127.0.0.1');
  for (let i = 0; i < 50; i++) { if (await fetch(SITE).then((r) => r.ok, () => false)) break; await new Promise((r) => setTimeout(r, 100)); }
  return () => { stopped = true; server.kill(); proxy.close(); proxy.closeAllConnections(); };
}
