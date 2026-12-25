// Everything about hosting that Astro doesn't do by itself: server routes, OCR files, security headers,
// and the Vercel settings (region, the way to the database) that go with them.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const pkgDir = (name, file = 'package.json') => path.dirname(require.resolve(`${name}/${file}`));

/** Files the past-paper tool needs to read scans in the browser. Copied from the packages, so they aren't in git. */
function copyOcr(root) {
  const out = path.join(root, 'public', 'ocr');
  mkdirSync(path.join(out, 'pdf'), { recursive: true });
  const core = pkgDir('tesseract.js-core');
  for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) cpSync(path.join(core, f), path.join(out, f));
  cpSync(path.join(pkgDir('tesseract.js'), 'dist', 'worker.min.js'), path.join(out, 'worker.min.js'));
  cpSync(path.join(pkgDir('@tesseract.js-data/eng'), '4.0.0_best_int', 'eng.traineddata.gz'), path.join(out, 'eng.traineddata.gz'));
  const wasm = path.join(pkgDir('pdfjs-dist'), 'wasm');
  for (const f of readdirSync(wasm)) if (/^(jbig2|openjpeg|qcms)/.test(f)) cpSync(path.join(wasm, f), path.join(out, 'pdf', f));
}

const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));

/** Hashes of the small scripts written into the pages, so the browser runs those and no others. */
function inlineHashes(dir) {
  const found = new Set();
  for (const f of walk(dir)) {
    if (!f.endsWith('.html')) continue;
    const html = readFileSync(f, 'utf8');
    for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\bsrc=/.test(attrs) || /type="application\/(ld\+)?json"/.test(attrs) || !body) continue;
      found.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
    }
  }
  return [...found].sort();
}

export function securityHeaders(hashes) {
  const csp = {
    'default-src': ["'self'"],
    'script-src': ["'self'", ...hashes, "'wasm-unsafe-eval'"],
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'", 'data:'],
    'connect-src': ["'self'", 'data:', 'blob:'],
    'worker-src': ["'self'", 'blob:'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  return {
    'content-security-policy': Object.entries(csp).map(([k, v]) => `${k} ${v.join(' ')}`).join('; '),
    'x-frame-options': 'DENY',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
  };
}

export default function minormap({ target, api }) {
  let root;
  const server = target !== 'static';
  return {
    name: 'minormap',
    hooks: {
      'astro:config:setup': ({ config, injectRoute }) => {
        root = fileURLToPath(config.root);
        if (!server) return;
        copyOcr(root);
        const add = (pattern, file) => injectRoute({ pattern, entrypoint: `./src/server/${file}.ts`, prerender: false });
        add('/api/assistant', 'assistant');
        add('/api/health', 'health');
        add('/sitemap-threads.xml', 'sitemap-threads');
      },
      // Threads are drawn by the server, so shared links show the question and missing ones are real 404s.
      'astro:route:setup': ({ route }) => {
        if (server && route.component.replaceAll('\\', '/').endsWith('src/pages/community/thread/index.astro')) route.prerender = false;
      },
      // Runs after the adapter has written its output.
      'astro:build:done': ({ dir, logger }) => {
        const out = fileURLToPath(dir);
        if (!server) return;
        const headers = securityHeaders(inlineHashes(out));
        if (target === 'node') { writeFileSync(path.join(out, '..', 'headers.json'), JSON.stringify(headers, null, 2)); return; }
        const file = path.join(root, '.vercel', 'output', 'config.json');
        if (!existsSync(file)) throw new Error('No .vercel/output/config.json: the security headers would be missing from the live site.');
        const cfg = JSON.parse(readFileSync(file, 'utf8'));
        cfg.routes = [
          { src: '^/.*$', headers, continue: true },
          { src: '^/ocr/.*$', headers: { 'cache-control': 'public, max-age=604800' }, continue: true },
          // The database and sign-in, on Cloudflare. Passed on from here so that their cookies are this site's own.
          { src: '^/api/(rpc|auth)/([a-z_]+)/?$', dest: `${api}/$1/$2` },
          ...cfg.routes,
        ];
        writeFileSync(file, JSON.stringify(cfg, null, 2));
        // Run in Mumbai, near the students and the database, instead of in the US.
        const fns = path.join(root, '.vercel', 'output', 'functions');
        for (const f of walk(fns)) {
          if (!f.endsWith('.vc-config.json')) continue;
          const vc = JSON.parse(readFileSync(f, 'utf8'));
          if (vc.runtime !== 'edge') writeFileSync(f, JSON.stringify({ ...vc, regions: ['bom1'] }, null, 2));
        }
        logger.info('Added security headers, the way to the database and the Mumbai region.');
      },
    },
  };
}
