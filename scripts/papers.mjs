// Asks Google whether every past paper on the course pages still opens for anyone:   npm run check:papers
// It fails if one doesn't (deleted, or its folder is no longer shared with everyone who has the link).
// Only some of them:   npm run check:papers -- 'CS F212'   (or an id, or part of a file's name)
// It asks for each file's page without its contents, four at a time.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const want = process.argv.slice(2).join(' ').toLowerCase();
const all = parse(readFileSync(new URL('../src/content/papers.yaml', import.meta.url), 'utf8')).flatMap((c) => c.files.map((f) => ({ ...f, of: c.courses.join(', ') })));
const rows = [...new Map(all.filter((f) => `${f.of} ${f.id} ${f.file}`.toLowerCase().includes(want)).map((f) => [f.id, f])).values()];
const shut = [];
let next = 0;
const ask = (f) => fetch(`https://drive.google.com/file/d/${f.id}/preview`, { method: 'HEAD', redirect: 'manual' }).then((r) => r.status, (e) => e.cause?.code ?? e.message);
await Promise.all(Array.from({ length: 4 }, async () => {
  while (next < rows.length) {
    const f = rows[next++];
    let say = await ask(f);
    if (say !== 200) { await new Promise((r) => setTimeout(r, 3000)); say = await ask(f); } // a hiccup, or really shut?
    if (say !== 200) { shut.push(f); console.log(`SHUT  ${f.of}: ${f.file}\n      ${f.id}. Google answered ${say}.`); }
  }
}));
console.log(`${rows.length} files asked about. Not open to everyone: ${shut.length}.`);
process.exit(shut.length || !rows.length ? 1 : 0);
