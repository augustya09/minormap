// Brings in the marks behind each grade from The Curve (curve.thepilani.online), a separate site, and writes them to
// src/content/grades.yaml. Run it when a semester's grades are out, then change the date in src/lib/sources.ts:
//   npm run read:grades
// It reads only the pages that site lists for search engines, one a second, and stops as soon as the site says no.
//   node scripts/grades.mjs <folder>   uses pages already saved there, as CS-F320.html, and goes nowhere
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const SITE = 'https://curve.thepilani.online';
export const LETTERS = ['A', 'A-', 'B', 'B-', 'C', 'C-', 'D', 'E'];

/** The course a page is about, out of the data the page carries for its own script. */
export function fromPage(html) {
  const data = [...html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)].map((m) => JSON.parse(m[1])).join('');
  const at = data.indexOf('"course":{"code":');
  if (at < 0) throw new Error('This page has changed: its numbers are not where they were.');
  // The course ends where its brackets close.
  let depth = 0, text = false, i = at + 9;
  const start = i;
  for (; i < data.length; i++) {
    if (text) { if (data[i] === '\\') i++; else if (data[i] === '"') text = false; continue; }
    if (data[i] === '"') text = true;
    else if (data[i] === '{') depth++;
    else if (data[i] === '}' && --depth === 0) break;
  }
  return JSON.parse(data.slice(start, i + 1));
}

/** One semester's class, or null if it was so small that its numbers are only a few people's marks:
    fewer than four grades given, or half of them or more each earned by a single mark. */
export function toClass(o) {
  const marks = LETTERS.map((g) => (o[g] ? o[g].split('-').map(Number) : null)), given = marks.filter(Boolean);
  if (!o['Class Average'] || given.length < 4 || given.filter(([hi, lo]) => hi === lo).length * 2 >= given.length) return null;
  // Only the lowest mark for each grade: the highest is somebody's own.
  return { year: Number(o['Academic Year'].slice(0, 4)), sem: o.Semester, avg: o['Class Average'], from: marks.map((m) => m && m[1]) };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} answered ${r.status}, so this stops here.`);
  return r.text();
}

async function main(folder) {
  const ours = parse(readFileSync('src/content/courses.yaml', 'utf8')).map((c) => c.code), page = (c) => c.replace(' ', '-');
  let listed, read;
  if (folder) { listed = (c) => existsSync(path.join(folder, `${page(c)}.html`)); read = async (c) => readFileSync(path.join(folder, `${page(c)}.html`), 'utf8'); }
  else {
    if (/^disallow:\s*\/(\s|$|course)/im.test(await get(`${SITE}/robots.txt`))) throw new Error('The Curve now asks programs to stay out, so this stops here.');
    const map = new Set([...(await get(`${SITE}/sitemap.xml`)).matchAll(/<loc>[^<]*\/course\/([^<]+)<\/loc>/g)].map((m) => m[1]));
    listed = (c) => map.has(page(c)); read = async (c) => { await wait(1000); return get(`${SITE}/course/${page(c)}`); };
  }
  const rows = [];
  let n = 0, small = 0;
  for (const code of ours.filter(listed)) {
    const html = await read(code), course = fromPage(html);
    if (course.code !== code) throw new Error(`Asked for ${code} and got ${course.code}`);
    const classes = course.offerings.map(toClass).filter(Boolean).sort((a, b) => b.year - a.year || b.sem - a.sem);
    n += classes.length; small += course.offerings.length - classes.length;
    rows.push(`- course: ${code}\n${html.includes('Component averages') ? '  parts: true\n' : ''}  classes:${classes.length ? '' : ' []'}\n${classes.map((k) => `    - { year: ${k.year}, sem: ${k.sem}, avg: ${k.avg}, from: [${k.from.join(', ').replace(/(^|, )(?=,|$)/g, '$1null')}] }\n`).join('')}`);
  }
  const head = readFileSync('src/content/grades.yaml', 'utf8').match(/^(#.*\n)+/)[0];
  writeFileSync('src/content/grades.yaml', head + rows.join(''));
  console.log(`${rows.length} of our ${ours.length} courses are on The Curve. Wrote ${n} classes and left out ${small} that were too small or have no grades yet.`);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv[2]).catch((e) => { console.error(e.message); process.exit(1); });
