import { useMemo, useState } from 'preact/hooks';

const STOP = new Set(('a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its itself just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yes using use used given following find show prove explain define describe write briefly brief short note notes discuss state derive calculate compute determine obtain evaluate compare consider suppose assume let marks mark question questions answer answers part parts section q total time hours hour maximum max attempt all any two three four five one six seven eight nine ten neatly clearly suitable necessary must may also b c d e f g ii iii iv v vi etc fig figure respectively example eg ie'.split(' ')));
const VERBS = ['explain', 'define', 'derive', 'prove', 'calculate', 'compute', 'compare', 'design', 'describe', 'discuss', 'write', 'draw', 'find', 'show', 'evaluate', 'analyse', 'analyze', 'implement', 'list', 'justify'];

function analyse(papers: string[]) {
  const docs = papers.map((p) => p.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !/^\d+$/.test(w)));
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
  const ranked = [...tf.entries()].filter(([t, n]) => n >= 2 || docs.length === 1)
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

export default function Pyq() {
  const [papers, setPapers] = useState<string[]>(['', '']);
  const [ran, setRan] = useState(false);
  const filled = papers.filter((p) => p.trim().length > 40);
  const res = useMemo(() => (ran && filled.length ? analyse(filled) : null), [ran, papers]);
  const max = res?.terms[0]?.s ?? 1;
  const load = async (i: number, f: FileList | null) => {
    if (!f?.length) return;
    const texts = await Promise.all([...f].map((x) => x.text()));
    const next = [...papers]; texts.forEach((t, k) => (next[i + k] = t)); setPapers(next);
  };
  return (
    <div class="pq">
      <p class="note"><span>Everything runs in your browser. Nothing you paste is uploaded or stored.</span></p>
      <div class="pq-in">
        {papers.map((p, i) => (
          <div class="field">
            <label for={`pq-${i}`}>Paper {i + 1}</label>
            <textarea id={`pq-${i}`} rows={7} placeholder="Paste the text of one question paper" value={p} onInput={(e) => { const n = [...papers]; n[i] = (e.target as HTMLTextAreaElement).value; setPapers(n); setRan(false); }} />
            <input type="file" accept=".txt,text/plain" multiple aria-label={`Load paper ${i + 1} from a text file`} onChange={(e) => load(i, (e.target as HTMLInputElement).files)} />
          </div>
        ))}
      </div>
      <div class="row">
        <button class="btn ghost small" type="button" onClick={() => setPapers([...papers, ''])}>Add another paper</button>
        <button class="btn" type="button" disabled={!filled.length} onClick={() => setRan(true)}>Find the repeat topics</button>
        {papers.some(Boolean) && <button class="btn ghost small" type="button" onClick={() => { setPapers(['', '']); setRan(false); }}>Clear</button>}
      </div>
      <p class="small muted">Text files only. For a PDF, open it, select all, copy, and paste here. Three or more papers from the same course give the most useful results.</p>
      {res && (
        <div class="pq-out">
          <h2 class="h3">Topics that keep coming up</h2>
          <p class="muted small">From {filled.length} paper{filled.length > 1 ? 's' : ''} ({res.words} words). Ranked by how many papers mention a topic, then how often.</p>
          <ol class="pq-bars">{res.terms.map((t) => (
            <li><span class="pq-t">{t.t}</span><span class="pq-bar" aria-hidden="true"><i style={{ width: `${(t.s / max) * 100}%` }} /></span><span class="small muted">{t.d}/{filled.length} papers · {t.n}×</span></li>
          ))}</ol>
          {res.verbs.length > 0 && (<>
            <h2 class="h3">What the papers ask you to do</h2>
            <ul class="pills">{res.verbs.map((v) => <li>{v.v} <strong>{v.n}</strong></li>)}</ul>
            <p class="small muted">Lots of “derive” and “prove” means practising working; lots of “explain” and “compare” means practising writing.</p>
          </>)}
        </div>
      )}
    </div>
  );
}
