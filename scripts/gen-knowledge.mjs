// Builds the handbook assistant's knowledge pack: one entry per printed handbook page, with the
// course tables (images in the PDF) written out from the site's data so the assistant can read them.
// Usage: node scripts/gen-knowledge.mjs [path/to/minor-doc.txt]   (default: ../source/minor-doc.txt)
// The output, src/generated/handbook.json, is committed, so building the site doesn't need the PDF.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const src = path.resolve(process.argv[2] || '../source/minor-doc.txt');
const text = await fs.readFile(src, 'utf8');
const chunks = text.split('\f'); // pdftotext puts a form feed between pages; chunk N is printed page N

const courses = new Map(YAML.parse(await fs.readFile('src/content/courses.yaml', 'utf8')).map((c) => [c.code, c]));
const dir = 'src/content/minors';
const minors = [];
for (const f of (await fs.readdir(dir)).filter((f) => f.endsWith('.yaml'))) minors.push(YAML.parse(await fs.readFile(path.join(dir, f), 'utf8')));

const fmt = (code) => { const c = courses.get(code); if (!c) throw new Error(`Unknown course ${code}`); return `${code} ${c.title} (${c.l}-${c.p}-${c.u})`; };
const slot = (s) => (Array.isArray(s) ? { options: s } : s);
function table(m) {
  const lines = [`Course table for the Minor in ${m.name}, transcribed by MinorMap from the table image on this page (L-P-U in brackets). To complete it: at least ${m.requirement.courses} courses and ${m.requirement.units} units.`];
  lines.push('Core courses (take all; where a line lists alternatives, any one counts):');
  for (const s of m.core.map(slot)) lines.push(`- ${s.options.map(fmt).join(' OR ')}`);
  lines.push('Electives:');
  for (const s of m.electives.map(slot)) lines.push(`- ${s.options.map(fmt).join(' OR ')}${s.pool ? ` [pool: ${s.pool}]` : ''}`);
  return lines.join('\n');
}

const pages = [];
for (let n = 1; n < chunks.length; n++) {
  let body = chunks[n].replace(/\s+\d+\s*$/, '').replace(/\n{3,}/g, '\n\n').trim(); // drop the page number footer
  if (!body) continue;
  for (const m of minors.filter((x) => x.pages.table === n)) body += `\n\n${table(m)}`;
  pages.push({ page: n, text: body });
}
await fs.writeFile('src/generated/handbook.json', JSON.stringify({ source: 'Minors handbook, BITS Pilani (Dec 2022)', pages }, null, 1) + '\n');
console.log(`knowledge: ${pages.length} pages, ${pages.reduce((a, p) => a + p.text.length, 0)} characters`);
