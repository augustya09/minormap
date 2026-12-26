import { useEffect, useRef, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { Q, score, type Answers } from '../lib/match';
import { store, useLocal, Badge, link, toast } from './util';

const steps: { k: keyof Answers; q: string; multi?: boolean; hint?: string }[] = [
  { k: 'branch', q: 'What is your degree?', hint: 'If you are on a dual degree, pick the one you feel closer to.' },
  { k: 'year', q: 'Which year are you in?' },
  { k: 'interests', q: 'What do you enjoy?', multi: true, hint: 'Pick up to three.' },
  { k: 'strengths', q: 'What are you good at?', multi: true, hint: 'Pick up to three.' },
  { k: 'goal', q: 'Where do you want to end up?' },
  { k: 'load', q: 'How much extra work do you want?' },
  { k: 'why', q: 'Why do you want a minor?' },
  { k: 'shape', q: 'Do you prefer choice or a set path?' },
];
const blank: Answers = { branch: '', year: '', interests: [], strengths: [], goal: '', load: '', why: '', shape: '' };

export default function Match({ minors }: { minors: Card[] }) {
  const [a, setA] = useLocal<Answers>('mm:match', blank);
  const [i, setI] = useState(() => { const n = steps.findIndex((s) => (Array.isArray(a[s.k]) ? !(a[s.k] as string[]).length : !a[s.k])); return n < 0 ? steps.length : n; });
  const [mode, setMode] = useState<'quiz' | 'swipe'>('quiz');
  const step = steps[i];
  // Each new question, card or result takes the keyboard with it, and comes back into view if it starts above the screen.
  const box = useRef<HTMLDivElement>(null), fresh = useRef(true);
  useEffect(() => {
    if (fresh.current) { fresh.current = false; return; }
    const el = box.current!;
    el.querySelector<HTMLElement>('[data-lead]')?.focus({ preventScroll: true });
    if (el.getBoundingClientRect().top < 60) el.scrollIntoView();
  }, [i, mode]);
  const pick = (v: string) => {
    if (step.multi) {
      const cur = a[step.k] as string[];
      setA({ ...a, [step.k]: cur.includes(v) ? cur.filter((x) => x !== v) : cur.length >= 3 ? cur : [...cur, v] });
    } else { setA({ ...a, [step.k]: v }); setTimeout(() => setI((n) => Math.min(steps.length, n + 1)), 160); }
  };
  const done = i >= steps.length;
  const ranked = done ? minors.map((m) => ({ m, ...score(m, a) })).sort((x, y) => y.pct - x.pct) : [];
  const shortlist = (id: string) => { const l = store.get<string[]>('mm:shortlist', []); if (!l.includes(id)) store.set('mm:shortlist', [...l, id]); toast('Added to your shortlist'); };

  return (
    <div class="mm-box" ref={box}>{mode === 'swipe' ? <Swipe minors={minors} onDone={() => setMode('quiz')} /> : <div class="mm">
      {!done ? (
        <div class="mm-q" key={i}>
          <div class="mm-prog" style={{ '--n': steps.length } as any} role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={i + 1} aria-label={`Question ${i + 1} of ${steps.length}`}><i style={{ width: `${((i + 1) / steps.length) * 100}%` }} /></div>
          <p class="kicker">Question {i + 1} of {steps.length}</p>
          <h2 class="mm-h" tabindex={-1} data-lead>{step.q}</h2>
          {step.hint && <p class="muted">{step.hint}</p>}
          <div class="mm-opts" role="group" aria-label={step.q}>
            {(Q[step.k as keyof typeof Q] as readonly (readonly [string, string])[]).map(([v, t]) => {
              const on = step.multi ? (a[step.k] as string[]).includes(v) : a[step.k] === v;
              return <button type="button" class="mm-o" aria-pressed={on} onClick={() => pick(v)}>{t}</button>;
            })}
          </div>
          <div class="row mm-nav">
            <button class="btn ghost small" type="button" disabled={i === 0} onClick={() => setI(i - 1)}>Back</button>
            {step.multi && <button class="btn small" type="button" disabled={!(a[step.k] as string[]).length} onClick={() => setI(i + 1)}>Next</button>}
            <button class="linkish small" type="button" onClick={() => setMode('swipe')}>Not sure? Flip through the minors instead</button>
          </div>
        </div>
      ) : (
        <div class="mm-res">
          <div class="section-head"><h2 class="mm-h" tabindex={-1} data-lead>Your best matches</h2><span class="src ours">Our model, not an official recommendation</span></div>
          <ol class="mm-list">
            {ranked.slice(0, 5).map(({ m, pct, why, blocked }, k) => (
              <li style={{ '--c': m.color } as any} class={k === 0 ? 'first' : ''}>
                <div class="mm-top"><Badge c={m.color} line={m.line} /><a href={link(`/minors/${m.id}/`)}><strong>{m.name}</strong></a><span class="mm-pct">{blocked ? 'Not open to you' : `${pct}%`}</span></div>
                <p class="muted small">{m.pitch}</p>
                <ul class="mm-why">{why.map((w) => <li>{w}</li>)}</ul>
                <div class="row"><a class="btn small" href={link(`/plan/fit/#${m.id}`)}>Check my fit</a><button class="btn small ghost" type="button" onClick={() => shortlist(m.id)}>Shortlist</button></div>
              </li>
            ))}
          </ol>
          <details class="mm-rest"><summary>See all 16, ranked</summary><ol>{ranked.slice(5).map(({ m, pct, blocked }) => <li><a href={link(`/minors/${m.id}/`)}>{m.name}</a> <span class="muted">{blocked ? 'not open to you' : `${pct}%`}</span></li>)}</ol></details>
          {a.year === '3' && <p class="note"><span>The handbook says minors are declared at the end of 2nd year. If you're past that, ask AUGSD whether you can still join.</span></p>}
          <p class="small muted">The percentages compare your answers with how we see each minor; they say nothing about grades or placements. Treat this as a starting point, then read the minor pages.</p>
          <div class="row"><button class="btn ghost small" type="button" onClick={() => { setA(blank); setI(0); }}>Start again</button><button class="btn ghost small" type="button" onClick={() => setI(steps.length - 1)}>Change my answers</button><a class="btn small" href={link(`/plan/compare/#${ranked.slice(0, 3).map((r) => r.m.id).join('--')}`)}>Compare the top three</a></div>
        </div>
      )}
    </div>}</div>
  );
}

function Swipe({ minors, onDone }: { minors: Card[]; onDone: () => void }) {
  const [k, setK] = useState(0);
  const [yes, setYes] = useState<string[]>([]);
  const [dx, setDx] = useState(0);
  const m = minors[k];
  const end = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (!m) end.current?.focus({ preventScroll: true }); }, [m]);
  const decide = (keep: boolean) => {
    if (!m) return;
    if (keep) { setYes([...yes, m.id]); const l = store.get<string[]>('mm:shortlist', []); if (!l.includes(m.id)) store.set('mm:shortlist', [...l, m.id]); }
    setDx(0); setK(k + 1);
  };
  const down = (e: PointerEvent) => {
    const x0 = e.clientX; const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => setDx(ev.clientX - x0);
    const up = (ev: PointerEvent) => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); const d = ev.clientX - x0; Math.abs(d) > 90 ? decide(d > 0) : setDx(0); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  };
  if (!m) return (
    <div class="sw-end">
      <h2 class="mm-h" tabindex={-1} ref={end}>{yes.length ? `You kept ${yes.length}` : 'Nothing caught your eye'}</h2>
      <p class="muted">{yes.length ? 'They are on your shortlist. Compare them, or check what each would cost you.' : 'That is useful too. Try the questions instead.'}</p>
      <div class="row">{yes.length > 0 && <a class="btn" href={link(`/plan/compare/#${yes.slice(0, 3).join('--')}`)}>Compare {Math.min(3, yes.length) === yes.length ? 'them' : 'the first three'}</a>}<button class="btn ghost" type="button" onClick={onDone}>Back to the questions</button></div>
    </div>
  );
  return (
    <div class="sw" onKeyDown={(e) => { if (e.key === 'ArrowRight') decide(true); if (e.key === 'ArrowLeft') decide(false); }}>
      <p class="kicker">{k + 1} of {minors.length} · swipe right to keep, left to skip, or use the arrow keys</p>
      <div class="sw-card" tabindex={0} data-lead style={{ '--c': m.color, transform: `translateX(${dx}px) rotate(${dx / 20}deg)` } as any} onPointerDown={down as any} aria-label={`${m.name}: ${m.pitch}`}>
        <Badge c={m.color} line={m.line} />
        <h2>{m.name}</h2>
        <p class="sw-p">{m.pitch}</p>
        <p class="muted small">{m.requirement.courses} courses · {m.requirement.units} units · {m.careers.skills.slice(0, 3).join(', ')}</p>
        {dx !== 0 && <span class={`sw-stamp ${dx > 0 ? 'y' : 'n'}`}>{dx > 0 ? 'Keep' : 'Skip'}</span>}
      </div>
      <div class="row sw-b"><button class="btn ghost" type="button" onClick={() => decide(false)}>Skip</button><button class="btn" type="button" onClick={() => decide(true)}>Keep</button></div>
      <button class="linkish small" type="button" onClick={onDone}>Back to the questions</button>
    </div>
  );
}
