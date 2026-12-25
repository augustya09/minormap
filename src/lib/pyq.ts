// Counts the topics that repeat across past papers. Pure text in, ranked list out.
const STOP = new Set(('a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yes using use used given following find show prove explain define describe write briefly brief short note notes discuss state derive calculate compute determine obtain evaluate compare consider suppose assume let marks mark question questions answer answers part parts section q total time hours hour maximum max attempt two three four five one six seven eight nine ten neatly clearly suitable necessary must may b c d e f g ii iii iv v vi etc fig figure respectively example eg ie').split(' '));
const VERBS = ['explain', 'define', 'derive', 'prove', 'calculate', 'compute', 'compare', 'design', 'describe', 'discuss', 'write', 'draw', 'find', 'show', 'evaluate', 'analyse', 'analyze', 'implement', 'list', 'justify'];
/** Lines printed on every paper, which would otherwise look like the most common topic. */
const HEADER = /birla institute|technology\s*(and|&)\s*science|bits,?\s*pilani|(pilani|goa|hyderabad|dubai)\s+campus|\b(first|second|i|ii|1st|2nd)\s+sem(ester)?\b|\bsem(ester)?\s*(1|2|i|ii)\b|academic year|comprehensive\s+(exam|test)|\bcompre\b|mid[\s-]*sem|end[\s-]*sem|(open|closed)[\s-]*book|max(imum)?\.?\s*marks|\bweightage\b|\bduration\b|\bdate\s*:|instructions?\s*(:|to)|page\s+\d+|\bid\s*(no|number)|course\s+(no|code|title|number)|do not write/i;
/** "Q3. Find the duration of..." is a question, whatever words it uses. */
const QUESTION = /^\s*(q(uestion)?\s*\.?\s*)?\(?(\d{1,2}|[a-h])\s*[.)]\s*\S/i;
export const stripHeaders = (s: string) => s.split(/\r?\n/).filter((l) => QUESTION.test(l) || !HEADER.test(l)).join('\n');

export function analyse(papers: string[]) {
  const docs = papers.map((p) => stripHeaders(p).toLowerCase().replace(/(\w)-\n(\w)/g, '$1$2').replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^[\d-]+$/.test(w)));
  const tf = new Map<string, number>(), df = new Map<string, number>();
  docs.forEach((ws) => {
    const seen = new Set<string>();
    const terms: string[] = [];
    ws.forEach((w, i) => {
      if (!STOP.has(w)) terms.push(w);
      const n = ws[i + 1];
      if (n && !STOP.has(w) && !STOP.has(n)) terms.push(`${w} ${n}`);
    });
    terms.forEach((t) => { tf.set(t, (tf.get(t) ?? 0) + 1); seen.add(t); });
    seen.forEach((t) => df.set(t, (df.get(t) ?? 0) + 1));
  });
  // Prefer phrases over their parts when the phrase explains most uses of the word.
  const ranked = [...tf.entries()].filter(([, n]) => n >= 2 || docs.length === 1)
    .map(([t, n]) => ({ t, n, d: df.get(t)!, s: (df.get(t)! / docs.length) * Math.log2(1 + n) * (t.includes(' ') ? 1.25 : 1) }))
    .sort((a, b) => b.s - a.s);
  const out: typeof ranked = [];
  for (const r of ranked) {
    if (out.length >= 30) break;
    if (!r.t.includes(' ') && out.some((o) => o.t.includes(' ') && o.t.split(' ').includes(r.t) && o.n >= r.n * 0.6)) continue;
    out.push(r);
  }
  const all = docs.flat();
  const verbs = VERBS.map((v) => ({ v, n: all.filter((w) => w === v).length })).filter((x) => x.n).sort((a, b) => b.n - a.n);
  return { terms: out, verbs, words: all.length };
}
