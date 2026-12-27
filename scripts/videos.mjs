// Asks YouTube whether every video on the course pages still exists and may play on other sites:   npm run check:videos
// It fails if one is gone (removed, made private, or stopped from playing anywhere but YouTube).
// Only some of them, with what YouTube calls each one:   npm run check:videos -- 'CS F320'   (or an id, or part of a title)
// It uses oEmbed, the address YouTube gives programs for this, and asks for one at a time.
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const want = process.argv.slice(2).join(' ').toLowerCase();
const rows = parse(readFileSync(new URL('../src/content/videos.yaml', import.meta.url), 'utf8')).filter((v) => JSON.stringify(v).toLowerCase().includes(want));
const words = (s) => s.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
let gone = 0, differ = 0;
for (const v of rows) {
  const page = `https://www.youtube.com/${v.list ? `playlist?list=${v.list}` : `watch?v=${v.video}`}`;
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(page)}`).catch((e) => ({ status: e.cause?.code ?? e.message }));
  const at = `${v.title} (${v.by})\n      ${page}`;
  if (!r.ok) { gone++; console.log(`GONE  ${at}\n      YouTube answered ${r.status}.`); continue; }
  const { title, author_name } = await r.json(), same = words(v.title).some((w) => words(title).includes(w));
  if (!same) differ++;
  if (!same || want) console.log(`${same ? 'ok  ' : 'LOOK'}  ${at}\n      YouTube calls it “${title}”, on ${author_name}.`);
}
console.log(`${rows.length} asked about. Gone: ${gone}. Called something else on YouTube, which is fine if it's the right one: ${differ}.`);
process.exit(gone || !rows.length ? 1 : 0);
