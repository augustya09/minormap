// The handbook assistant: a chat that answers from the minors handbook with page citations,
// or from notes the student attaches. Streams from /api/assistant.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { sb } from '../../lib/community';
import { LIVE } from '../../lib/config';
import { link, toast, copy } from '../util';
import { useSession, Gate, Offline, I, inline } from './ui';

type Cite = { doc: string; from?: number; to?: number; quote: string };
type Msg = { role: 'user' | 'assistant'; text: string; cites?: Cite[]; state?: 'stream' | 'done' | 'error' | 'refused'; note?: string };
type Att = { name: string; type: string; size: number; data: string };
type Mode = 'handbook' | 'notes';

const MAX_BYTES = 3 * 1024 * 1024;
const OK_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'];
const MARK = /\u2063(\d+)\u2063/g;

const STARTERS: Record<Mode, string[]> = {
  handbook: [
    'Which minors does the handbook list, and who runs each one?',
    'What are the core courses for the Data Science minor?',
    'How many units do I need to complete a minor?',
    'Can a course count towards both my degree and a minor?',
  ],
  notes: [
    'Summarise these notes in ten bullet points.',
    'Quiz me with five questions from this material.',
    'Explain the hardest idea here in simple terms.',
    'Which topics look most likely to come up in an exam?',
  ],
};

const kb = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const store = (m: Mode) => `mm:chat:${m}`;
const pageLabel = (c: Cite) => (c.from ? (c.to && c.to !== c.from ? `pp. ${c.from}–${c.to}` : `p. ${c.from}`) : 'source');

function readFile(f: File): Promise<string> {
  return new Promise((ok, bad) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => bad(new Error('Could not read that file.'));
    r.readAsDataURL(f);
  });
}

// ── Answer text: paragraphs, headings, lists, inline formatting and citation chips ──────────────
function Chip({ c, n }: { c: Cite; n: number }) {
  const label = c.doc === 'Handbook' ? pageLabel(c) : `${c.doc.length > 18 ? c.doc.slice(0, 16) + '…' : c.doc}${c.from ? ' ' + pageLabel(c) : ''}`;
  const title = c.quote ? `“${c.quote.slice(0, 220)}${c.quote.length > 220 ? '…' : ''}”` : label;
  if (c.doc === 'Handbook' && c.from) return <a class="cite" href={link(`/sources/#p${c.from}`)} title={title} aria-label={`Source ${n}: handbook ${pageLabel(c)}`}>{label}</a>;
  return <span class="cite" title={title} tabIndex={0} aria-label={`Source ${n}: ${label}`}>{label}</span>;
}
function withChips(s: string, cites: Cite[]) {
  const out: ComponentChildren[] = [];
  let last = 0;
  for (const m of s.matchAll(MARK)) {
    if (m.index! > last) out.push(...inline(s.slice(last, m.index)));
    const c = cites[Number(m[1])];
    if (c) out.push(<Chip c={c} n={Number(m[1]) + 1} />);
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push(...inline(s.slice(last)));
  return out;
}
function Answer({ text, cites = [] }: { text: string; cites?: Cite[] }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const out: ComponentChildren[] = [];
  let list: { tag: 'ul' | 'ol'; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => { if (para.length) { out.push(<p>{para.map((l, i) => <>{i > 0 && <br />}{withChips(l, cites)}</>)}</p>); para = []; } };
  const flushList = () => { if (list) { const L = list; out.push(L.tag === 'ul' ? <ul>{L.items.map((t) => <li>{withChips(t, cites)}</li>)}</ul> : <ol>{L.items.map((t) => <li>{withChips(t, cites)}</li>)}</ol>); list = null; } };
  for (const raw of lines) {
    const l = raw.trimEnd();
    const b = l.match(/^\s*[-*•]\s+(.*)$/);
    const n = l.match(/^\s*\d+[.)]\s+(.*)$/);
    const h = l.match(/^#{1,4}\s+(.*)$/);
    if (!l.trim()) { flushPara(); flushList(); continue; }
    if (h) { flushPara(); flushList(); out.push(<h4>{withChips(h[1].replace(/\*\*/g, ''), cites)}</h4>); continue; }
    if (b || n) {
      flushPara();
      const tag = b ? 'ul' : 'ol';
      if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
      list.items.push((b || n)![1]);
      continue;
    }
    if (list && /^\s{2,}\S/.test(raw)) { list.items[list.items.length - 1] += ' ' + l.trim(); continue; }
    flushList();
    para.push(l);
  }
  flushPara(); flushList();
  return <div class="rich ans-t">{out}</div>;
}

function Sources({ cites }: { cites: Cite[] }) {
  const seen = new Set<string>();
  const uniq = cites.filter((c) => { const k = `${c.doc}|${c.from}|${c.to}`; if (seen.has(k)) return false; seen.add(k); return true; });
  if (!uniq.length) return null;
  return (
    <details class="ans-src">
      <summary>{uniq.length === 1 ? '1 source' : `${uniq.length} sources`}</summary>
      <ol>
        {uniq.map((c) => (
          <li>
            <span class="ans-src-h">
              {c.doc === 'Handbook' && c.from ? <a href={link(`/sources/#p${c.from}`)}>Handbook, {pageLabel(c)}</a> : <span>{c.doc}{c.from ? `, ${pageLabel(c)}` : ''}</span>}
            </span>
            {c.quote && <q>{c.quote.length > 280 ? c.quote.slice(0, 278) + '…' : c.quote}</q>}
          </li>
        ))}
      </ol>
    </details>
  );
}

// ── The chat ───────────────────────────────────────────────────────────────────────────────
export default function Assistant() {
  return LIVE ? <Live /> : <Offline what="The handbook assistant is" />;
}
function Live() {
  const s = useSession();
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    fetch('/api/assistant', { headers: { accept: 'application/json' }, cache: 'no-store' })
      .then((r) => r.json()).then((j) => setReady(Boolean(j.ready))).catch(() => setReady(null));
  }, []);
  // Say it's off before asking anyone to sign in for it.
  if (ready === false) return (
    <div class="card si-inline">
      <h2 class="si-h">The assistant isn't switched on yet</h2>
      <p class="muted">It will answer questions from the minors handbook and link to the page each fact comes from. Until then, the same facts are here:</p>
      <div class="row"><a class="btn small" href={link('/guides/rules/')}>The rules, in plain words</a><a class="btn small ghost" href={link('/minors/')}>All the minors</a><a class="btn small ghost" href={link('/community/')}>Community</a></div>
    </div>
  );
  return (
    <Gate s={s} why="to ask the assistant" note="It's limited to BITS Pilani accounts so that it can stay free for students.">
      <Chat token={s.session?.access_token || ''} />
    </Gate>
  );
}

function Chat({ token }: { token: string }) {
  const [mode, setMode] = useState<Mode>('handbook');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [q, setQ] = useState('');
  const [files, setFiles] = useState<Att[]>([]);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const follow = useRef(true);

  useEffect(() => {
    try { setMsgs(JSON.parse(sessionStorage.getItem(store(mode)) || '[]').filter((m: Msg) => m.state !== 'stream')); } catch { setMsgs([]); }
  }, [mode]);
  useEffect(() => {
    if (!busy) try { sessionStorage.setItem(store(mode), JSON.stringify(msgs.slice(-24))); } catch {}
    if (follow.current) end.current?.scrollIntoView({ block: 'end', behavior: busy ? 'auto' : 'smooth' });
  }, [msgs, busy]);
  useEffect(() => {
    // Keep following the answer only while the reader is near the end of the chat.
    const onScroll = () => { const r = end.current?.getBoundingClientRect(); follow.current = !r || r.top < window.innerHeight + 240; };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => {
    const el = box.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = Math.min(el.scrollHeight, 220) + 'px';
  }, [q]);

  const total = files.reduce((n, f) => n + f.size, 0);

  async function addFiles(list: FileList | null) {
    if (!list) return;
    const next = [...files];
    for (const f of Array.from(list)) {
      if (!OK_TYPES.includes(f.type)) { toast(`${f.name}: attach PDFs or images only.`); continue; }
      if (next.length >= 5) { toast('You can attach up to five files.'); break; }
      if (next.reduce((n, x) => n + x.size, 0) + f.size > MAX_BYTES) { toast(`${f.name} would take you over 3 MB in total.`); continue; }
      try { next.push({ name: f.name, type: f.type, size: f.size, data: await readFile(f) }); } catch (e: any) { toast(e.message); }
    }
    setFiles(next);
    if (pick.current) pick.current.value = '';
  }

  /** `before` is the conversation this question follows. "Try again" passes the one from before the failed attempt. */
  async function ask(text: string, before: Msg[] = msgs) {
    text = text.trim();
    if (!text || busy) return;
    if (mode === 'notes' && !files.length) { toast('Attach your notes first.'); pick.current?.focus(); return; }
    const history = [...before.filter((m) => m.state !== 'error' && m.state !== 'refused'), { role: 'user' as const, text }];
    // Keep the history valid: drop a user turn that never got an answer.
    const clean: Msg[] = [];
    for (const m of history) { if (clean.length && clean[clean.length - 1].role === m.role) clean.pop(); clean.push(m); }
    const shown: Msg[] = [...before, { role: 'user', text }, { role: 'assistant', text: '', cites: [], state: 'stream' }];
    setMsgs(shown); setQ(''); setBusy(true); follow.current = true;
    const ac = new AbortController(); ctl.current = ac;

    let acc = '';
    const cites: Cite[] = [];
    let pending: number[] = [];
    const flushCites = () => { if (pending.length) { acc += pending.map((i) => `\u2063${i}\u2063`).join(''); pending = []; } };
    const paint = (patch: Partial<Msg> = {}) => setMsgs((cur) => { const c = cur.slice(); c[c.length - 1] = { ...c[c.length - 1], text: acc, cites: [...cites], ...patch }; return c; });
    let raf = 0;
    const later = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };

    try {
      let tok = token;
      try { const { data } = await sb().auth.getSession(); tok = data.session?.access_token || token; } catch {}
      const res = await fetch('/api/assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` },
        body: JSON.stringify({ mode, messages: clean.map((m) => ({ role: m.role, text: m.text.replace(MARK, '') })), files: mode === 'notes' ? files.map(({ name, type, data }) => ({ name, type, data })) : [] }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error || `The assistant couldn’t answer (error ${res.status}).`);
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      let done: any = null;
      for (;;) {
        const { value, done: eof } = await reader.read();
        if (eof) break;
        buf += dec.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl); buf = buf.slice(nl + 1);
          if (!line.trim()) continue;
          let ev: any; try { ev = JSON.parse(line); } catch { continue; }
          if (ev.t === 'text') { acc += ev.v; later(); }
          else if (ev.t === 'block') { flushCites(); }
          else if (ev.t === 'cite') {
            let i = cites.findIndex((c) => c.doc === ev.doc && c.from === ev.from && c.to === ev.to);
            if (i < 0) { cites.push({ doc: ev.doc, from: ev.from, to: ev.to, quote: ev.quote }); i = cites.length - 1; }
            if (!pending.includes(i)) pending.push(i);
          }
          else if (ev.t === 'done') done = ev;
          else if (ev.t === 'error') throw Object.assign(new Error(ev.message), { left: ev.left });
        }
      }
      flushCites(); cancelAnimationFrame(raf); raf = 0;
      if (done?.left != null) setLeft(done.left);
      if (!done) throw new Error('The answer was cut off. Please try again.');
      if (done.stop === 'refusal') {
        acc = ''; cites.length = 0;
        paint({ state: 'refused', note: 'The assistant declined to answer this one. Try rephrasing, or ask seniors in the community.' });
      } else {
        paint({ state: 'done', note: done.stop === 'max_tokens' ? 'This answer hit the length limit and stopped early.' : undefined });
      }
    } catch (e: any) {
      cancelAnimationFrame(raf); raf = 0; flushCites();
      if (e?.left != null) setLeft(e.left);
      const aborted = ac.signal.aborted;
      paint(aborted && acc ? { state: 'done', note: 'You stopped this answer.' } : { state: 'error', note: aborted ? 'Stopped.' : e.message });
    } finally {
      setBusy(false); ctl.current = null;
      setTimeout(() => box.current?.focus(), 0);
    }
  }

  const reset = () => { ctl.current?.abort(); setMsgs([]); try { sessionStorage.removeItem(store(mode)); } catch {} box.current?.focus(); };
  const switchMode = (m: Mode) => { if (m === mode || busy) return; setMode(m); setQ(''); };

  return (
    <div class="ai">
      <div class="ai-top">
        <div class="tabs-seg" role="tablist" aria-label="What to ask about">
          <button type="button" role="tab" aria-selected={mode === 'handbook'} class={mode === 'handbook' ? 'on' : ''} onClick={() => switchMode('handbook')}><I n="book" size={16} /> The handbook</button>
          <button type="button" role="tab" aria-selected={mode === 'notes'} class={mode === 'notes' ? 'on' : ''} onClick={() => switchMode('notes')}><I n="file" size={16} /> My notes</button>
        </div>
        <div class="ai-meta">
          {left != null && <span class="ai-left" aria-live="polite">{left} {left === 1 ? 'question' : 'questions'} left today</span>}
          {msgs.length > 0 && <button type="button" class="btn ghost small" onClick={reset} disabled={busy}><I n="plus" size={16} /> New chat</button>}
        </div>
      </div>

      {mode === 'notes' && (
        <div class="ai-files">
          <input ref={pick} id="ai-pick" type="file" accept=".pdf,image/png,image/jpeg,image/webp,image/gif" multiple class="sr-only" onChange={(e) => addFiles((e.target as HTMLInputElement).files)} />
          <label for="ai-pick" class="btn small"><I n="clip" size={16} /> Attach notes</label>
          {files.map((f, i) => (
            <span class="ai-file">
              <I n={f.type === 'application/pdf' ? 'file' : 'eye'} size={14} />
              <span class="ai-file-n">{f.name}</span>
              <span class="ai-file-s">{kb(f.size)}</span>
              <button type="button" class="iconbtn" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} disabled={busy}><I n="x" size={14} /></button>
            </span>
          ))}
          <span class="ai-files-h">{files.length ? `${kb(total)} of 3 MB` : msgs.length ? 'Attach your notes again to carry on. Files aren’t kept when the page reloads.' : 'PDFs or photos, up to 3 MB in total. They’re sent with each question and not saved.'}</span>
        </div>
      )}

      <div class="ai-log" aria-live="polite" aria-busy={busy}>
        {msgs.length === 0 && (
          <div class="ai-empty">
            <p class="ai-empty-h">{mode === 'handbook' ? 'Ask anything the minors handbook covers. Answers link to the page they come from.' : 'Attach your notes, slides or a past paper, then ask about them.'}</p>
            <div class="ai-starters">
              {STARTERS[mode].map((t) => <button type="button" class="ai-starter" onClick={() => ask(t)} disabled={busy}><I n="spark" size={16} />{t}</button>)}
            </div>
          </div>
        )}
        {msgs.map((m, i) => m.role === 'user' ? (
          <div class="ai-msg me"><div class="ai-bubble">{m.text}</div></div>
        ) : (
          <div class={`ai-msg bot ${m.state || ''}`}>
            <span class="ai-av" aria-hidden="true"><I n="book" size={16} /></span>
            <div class="ai-body">
              {m.text ? <Answer text={m.text} cites={m.cites} /> : m.state === 'stream' ? <span class="ai-think" role="status"><span /><span /><span /> <em>Reading the {mode === 'handbook' ? 'handbook' : 'notes'}…</em></span> : null}
              {m.state === 'stream' && m.text && <span class="ai-caret" aria-hidden="true" />}
              {m.note && <p class={`ai-note ${m.state === 'error' || m.state === 'refused' ? 'bad' : ''}`}>{m.note}</p>}
              {m.state !== 'stream' && m.cites && <Sources cites={m.cites} />}
              {m.state === 'done' && m.text && (
                <div class="ai-acts">
                  <button type="button" class="act" onClick={() => copy(m.text.replace(MARK, ''), 'Answer copied')}><I n="copy" size={16} /> Copy</button>
                  {i === msgs.length - 1 && mode === 'handbook' && <a class="act" href={link(`/community/new/?kind=question`)}><I n="chat" size={16} /> Ask seniors instead</a>}
                </div>
              )}
              {(m.state === 'error') && i === msgs.length - 1 && (
                <div class="ai-acts"><button type="button" class="act" onClick={() => { const u = msgs[i - 1]?.text; if (u) ask(u, msgs.slice(0, i - 1)); }}>Try again</button></div>
              )}
            </div>
          </div>
        ))}
        <div ref={end} class="ai-end" />
      </div>

      <form class="ai-form" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <label class="sr-only" for="ai-q">Your question</label>
        <textarea
          id="ai-q" ref={box} rows={1} maxLength={4000} value={q}
          placeholder={mode === 'handbook' ? 'Ask about a minor, a course or a rule…' : 'Ask about your notes…'}
          onInput={(e) => setQ((e.target as HTMLTextAreaElement).value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(q); } }}
        />
        {busy
          ? <button type="button" class="ai-send stop" onClick={() => ctl.current?.abort()} aria-label="Stop the answer"><I n="stop" size={18} /></button>
          : <button type="submit" class="ai-send" disabled={!q.trim()} aria-label="Send"><I n="send" size={18} /></button>}
      </form>
      <p class="ai-fine">
        {mode === 'handbook' ? 'Answers come from the December 2022 handbook and can be wrong or out of date. Check the linked page before you rely on one.' : 'Answers can be wrong. Your files go to Anthropic to answer the question; MinorMap doesn’t keep them.'}
        {' '}<a href={link('/privacy/')}>Privacy</a>
      </p>
    </div>
  );
}
