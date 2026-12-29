// Small fuzzy search, typo-tolerant ("eocn" finds ECON) and code-aware ("csf320" finds CS F320).
export type Doc = { t: string; k: 'minor' | 'course' | 'term' | 'rule' | 'tool' | 'paper'; u: string; s?: string; x?: string; /** what there is of its old papers */ p?: string };

/** Words that ask for old papers ("dbms pyq", "cs f212 midsem"), and the ones that go along with them. */
const ASKS = /^(pyqs?|papers?|previous|midsems?|compres?|quiz(zes)?)$/;
const ALONG = /^(past|old|years?|20\d\d|questions?|solutions?|answers?|keys?|exams?|tests?|tutorials?|labs?|sheets?|pdfs?|downloads?|of|for|the|from|in)$/;

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Damerau-Levenshtein distance, early exit above `max`. */
export function dist(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let rowMin = Infinity;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      rowMin = Math.min(rowMin, d[i][j]);
    }
    if (rowMin > max) return max + 1;
  }
  return d[a.length][b.length];
}

function wordScore(q: string, words: string[]): number {
  let best = 0;
  for (const w of words) {
    if (w === q) return 10;
    if (w.startsWith(q)) best = Math.max(best, 8);
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 6);
    else if (q.length >= 4 && dist(q, w.slice(0, q.length), 1) <= 1) best = Math.max(best, 5);
    else if (q.length >= 3 && dist(q, w, q.length > 5 ? 2 : 1) <= (q.length > 5 ? 2 : 1)) best = Math.max(best, 4);
  }
  return best;
}

/** The best matches. Asked for a course's or a minor's old papers, it leads to those. */
export function search(docs: Doc[], query: string, limit = 12) {
  const q = norm(query), words = q.split(' ');
  if (!words.some((w) => ASKS.test(w))) return rank(docs, q, limit);
  const of = words.filter((w) => !ASKS.test(w) && !ALONG.test(w)).join(' ');
  const old = docs.flatMap((d): Doc[] => (!d.p ? [] : d.k === 'minor' ? [{ t: d.t, k: 'paper', u: `/papers/#${d.u.split('/')[2]}`, s: d.p }] : [{ ...d, k: 'paper', u: `${d.u}#papers`, s: d.p }]));
  for (const found of [rank(old, of, limit), rank(docs, q, limit)]) if (found.length) return found;
  return rank(docs, of, limit); // it has none, so to the course itself
}

function rank(docs: Doc[], q: string, limit: number) {
  if (!q) return [];
  const qs = q.split(' ');
  const compact = q.replace(/ /g, '');
  const scored = docs.map((d) => {
    const title = norm(d.t);
    const words = title.split(' ');
    const extra = norm(d.x ?? '').split(' ').filter(Boolean);
    const code = title.replace(/ /g, '');
    let score = 0;
    if (code.startsWith(compact) && compact.length >= 3) score += 30;
    if (title.startsWith(q)) score += 20;
    // Words in the title count fully; keywords (skills, synonyms) count for less.
    const per = qs.map((w) => Math.max(wordScore(w, words), wordScore(w, extra) * 0.5));
    if (per.every((p) => p > 0)) score += per.reduce((a, b) => a + b, 0);
    else if (!score) return null;
    score += { minor: 4, tool: 3, paper: 3, rule: 2, course: 1, term: 1 }[d.k];
    return { d, score };
  }).filter(Boolean) as { d: Doc; score: number }[];
  return scored.sort((a, b) => b.score - a.score || a.d.t.localeCompare(b.d.t)).slice(0, limit).map((x) => x.d);
}
