import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { analyse } from '../lib/pyq';

type Paper = { id: number; name: string; text: string; busy?: string; note?: string; err?: string };
let next = 1;
const blank = (over: Partial<Paper> = {}): Paper => ({ id: next++, name: '', text: '', ...over });

export default function Pyq() {
  const [papers, setPapers] = useState<Paper[]>(() => [blank()]);
  const [ran, setRan] = useState(false);
  const [over, setOver] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const out = useRef<HTMLDivElement>(null);
  const filled = papers.filter((p) => p.text.trim().length > 40);
  const reading = papers.some((p) => p.busy);
  const res = useMemo(() => (ran && filled.length ? analyse(filled.map((p) => p.text)) : null), [ran, papers]);
  const patch = (id: number, p: Partial<Paper>) => setPapers((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)));
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => { if (res) out.current?.focus(); }, [!!res]);

  // One file at a time: reading scans is heavy work for a phone.
  const add = async (list: FileList | File[] | null | undefined) => {
    const files = [...(list ?? [])];
    if (!files.length || reading) return;
    setRan(false);
    const rows = files.map((f) => blank({ name: f.name, busy: 'Waiting' }));
    setPapers((all) => [...all.filter((p) => p.text.trim() || p.name), ...rows]);
    const c = (ctl.current = new AbortController());
    const { readPaper, closeOcr } = await import('../lib/read-paper');
    for (let i = 0; i < files.length; i++) {
      const id = rows[i].id;
      if (c.signal.aborted) { patch(id, { busy: undefined, err: 'Stopped.' }); continue; }
      try {
        const r = await readPaper(files[i], (busy) => patch(id, { busy }), c.signal);
        const short = r.text.trim().length <= 40;
        patch(id, { busy: undefined, text: r.text.trim(), note: r.note, err: short ? 'No readable text in this file. You can paste the text instead.' : undefined });
      } catch (e: any) {
        patch(id, { busy: undefined, err: e?.name === 'AbortError' ? 'Stopped.' : e?.message || "This file couldn't be read." });
      }
    }
    closeOcr();
  };

  return (
    <div class="pq">
      <div class={`pq-drop${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); add(e.dataTransfer?.files); }}>
        <p><strong>Add two or more papers for the same course.</strong> PDFs, scans, photos or text files. They're read on this device and never uploaded.</p>
        <label class={`btn${reading ? ' off' : ''}`}>
          {reading ? 'Reading…' : 'Choose files'}
          <input class="sr-only" type="file" multiple disabled={reading} accept=".pdf,.txt,.md,application/pdf,text/plain,image/png,image/jpeg,image/webp" onChange={(e) => { const el = e.target as HTMLInputElement; add([...(el.files ?? [])]); el.value = ''; }} />
        </label>
      </div>
      <div class="pq-in">
        {papers.map((p, i) => (
          <div class="field">
            <div class="pq-h"><label for={`pq-${p.id}`}>Paper {i + 1}{p.name && <span class="muted">: {p.name}</span>}</label>
              {(papers.length > 1 || p.text) && !p.busy && <button class="linkish" type="button" aria-label={`Remove paper ${i + 1}`} onClick={() => { setRan(false); setPapers((all) => { const n = all.filter((x) => x.id !== p.id); return n.length ? n : [blank()]; }); }}>Remove</button>}</div>
            {p.busy ? <p class="pq-busy" role="status"><span class="pq-spin" aria-hidden="true" />{p.busy}…</p> : (
              <textarea id={`pq-${p.id}`} rows={p.name ? 5 : 7} placeholder="Or paste the text of one paper" value={p.text} onInput={(e) => { patch(p.id, { text: (e.target as HTMLTextAreaElement).value, err: undefined }); setRan(false); }} />
            )}
            {p.err && <p class="pq-err" role="alert">{p.err}</p>}
            {p.note && !p.err && <p class="muted">{p.note}</p>}
          </div>
        ))}
      </div>
      <div class="row">
        <button class="btn" type="button" disabled={!filled.length || reading} onClick={() => setRan(true)}>Find the repeat topics</button>
        {reading ? <button class="btn ghost" type="button" onClick={() => ctl.current?.abort()}>Stop reading</button> : <button class="btn ghost" type="button" onClick={() => setPapers([...papers, blank()])}>Paste another paper</button>}
        {!reading && filled.length > 0 && <button class="btn ghost" type="button" onClick={() => { setPapers([blank()]); setRan(false); }}>Clear all</button>}
      </div>
      {res && (
        <div class="pq-out" ref={out} tabindex={-1}>
          <h2>Topics that keep coming up</h2>
          {res.length === 0 ? <p>Nothing repeats yet. Add another paper from the same course.</p> : (
            <div class="pq-t"><table>
              <thead><tr><th scope="col">Topic</th><th scope="col">Papers it's in</th><th scope="col" class="num">Mentions</th></tr></thead>
              <tbody>{res.map((t) => <tr><th scope="row"><span>{t.t}</span></th><td>{filled.length <= 8 && <span class="pq-n" aria-hidden="true">{filled.map((_, i) => <i class={i < t.d ? 'on' : ''} />)}</span>}{t.d} of {filled.length}</td><td class="num">{t.n}</td></tr>)}</tbody>
            </table></div>
          )}
        </div>
      )}
    </div>
  );
}
