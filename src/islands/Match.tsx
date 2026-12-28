import { useEffect, useRef, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { Q, inWords, score, type Answers } from '../lib/match';
import { standing } from '../lib/standing';
import { widest } from '../lib/title';
import { ink, link, useLocal } from './util';

type K = keyof Answers;
/** One at a time. The first three are enough to go by, and each of the others sharpens it. */
const ASK: { k: K; q: string; many?: boolean; hint?: string }[] = [
  { k: 'interests', q: 'What do you enjoy?', many: true },
  { k: 'strengths', q: 'What are you good at?', many: true },
  { k: 'goal', q: 'Where do you want to end up?' },
  { k: 'branch', q: "What's your degree?", hint: 'On a dual degree, pick the one closer to what you enjoy.' },
  { k: 'why', q: 'Why do you want a minor?' },
  { k: 'load', q: 'How much extra work will you take on?' },
  { k: 'shape', q: 'What should its list of courses be like?' },
  { k: 'year', q: 'Which year are you in?' },
];
const blank: Answers = { branch: '', year: '', interests: [], strengths: [], goal: '', load: '', why: '', shape: '' };
const MOST = 3, END = ASK.length;
const words = (k: K, a: Answers) => (Q[k] as readonly (readonly [string, string])[]).filter(([v]) => (Array.isArray(a[k]) ? a[k].includes(v) : a[k] === v)).map(([, t]) => t).join(', ');

export default function Match({ minors, idle }: { minors: Card[]; idle: string[] }) {
  const [a, setA] = useLocal<Answers>('mm:match', blank);
  const enough = (x: Answers) => x.interests.length > 0 && x.strengths.length > 0 && !!x.goal;
  const ready = enough(a), any = Object.values(a).some((v) => v.length);
  const [at, setAt] = useState(ready ? END : 0);
  const step = at === END && !ready ? ASK.findIndex(({ k }) => !a[k].length) : at;
  const head = useRef<HTMLHeadingElement>(null), moved = useRef(false);
  const go = (n: number) => { moved.current = true; setAt(n); };
  useEffect(() => { if (moved.current) head.current?.focus({ preventScroll: true }); }, [at]);

  const ranked = minors.map((m) => ({ m, stuck: !standing(m, (c) => idle.includes(c)).ok, ...score(m, a) })).sort((x, y) => +x.blocked - +y.blocked || y.pct - x.pct);
  const top = step === END ? ranked.slice(0, 3) : [];
  const now = ASK[step];
  const pick = (v: string) => {
    const cur = a[now.k];
    const next = { ...a, [now.k]: !Array.isArray(cur) ? v : cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
    setA(next);
    if (!now.many) go(step + 1 === END && !enough(next) ? ASK.findIndex(({ k }) => !next[k].length) : step + 1);
  };

  return (
    <div class="mm">
      {step < END ? (
        <section class="mm-ask" aria-labelledby="mm-h">
          <p class="mm-at">{step + 1} of {END}</p>
          <h2 id="mm-h" ref={head} tabindex={-1}>{now.q}</h2>
          <p class="muted">{now.many ? 'Pick up to three.' : now.hint}</p>
          <div class="mm-o" role="group" aria-labelledby="mm-h">{(Q[now.k] as readonly (readonly [string, string])[]).map(([v, t]) => {
            const on = a[now.k].includes(v) && (now.many || a[now.k] === v);
            return <button type="button" class="chip" aria-pressed={on} disabled={now.many && !on && a[now.k].length >= MOST} onClick={() => pick(v)}>{t}</button>;
          })}</div>
          <div class="row">
            {(now.many || a[now.k].length > 0) && <button class="btn" type="button" disabled={!a[now.k].length} onClick={() => go(step + 1)}>Next</button>}
            {step > 0 && <button class="btn ghost" type="button" onClick={() => go(step - 1)}>Back</button>}
            {ready && <button class="btn ghost" type="button" onClick={() => go(END)}>See my three</button>}
          </div>
        </section>
      ) : (
        <section aria-labelledby="mm-h">
          <h2 id="mm-h" ref={head} tabindex={-1}>These three suit you best</h2>
          <ol class="mm-top">{top.map((r) => (
            <li style={`${ink(r.m)};--w:${widest(r.m.name)}`}>
              <a class="mm-c" href={link(`/minors/${r.m.id}/`)}><b>{r.m.name}</b><img src={link(`/figures/${r.m.id}.svg`)} alt="" width="600" height="600" /></a>
              <div><h3>{inWords(r.pct)}</h3><ul>{r.why.slice(0, 3).map((w) => <li>{w}</li>)}</ul>{r.stuck && <p class="warn">Can't be finished with the courses running now.</p>}</div>
            </li>
          ))}</ol>
          {a.year === '3' && <p class="note">BITS asks you to declare a minor at the end of 2nd year. You can still declare one later, but then the award may be delayed.</p>}
          <div class="row">
            <a class="btn" href={link(`/plan/compare/#${top.map((r) => r.m.id).join('--')}`)}>Compare these three</a>
            <button class="btn ghost" type="button" onClick={() => { setA(blank); go(0); }}>Start again</button>
          </div>
        </section>
      )}

      {/* The whole shelf. A book rises as your answers suit it. */}
      <ol class="mm-shelf" aria-hidden="true">{minors.map((m) => {
        const r = ranked.find((x) => x.m === m)!, lit = top.includes(r);
        return <li class={top.length && !lit ? 'dim' : ''} style={`${ink(m)};--v:${any ? (lit ? 1 : Math.min(r.pct, 90) / 100) : 0.45}`}><span>{m.name}</span></li>;
      })}</ol>

      {step === END && <div class="toc">
        <details class="ln"><summary><h3>Your answers</h3><span class="dots" aria-hidden="true" /><span class="ans">Press one to change it</span></summary>
          <dl class="mm-a">{ASK.map(({ k, q }, i) => <div><dt>{q}</dt><dd><button class="linkish" type="button" onClick={() => go(i)}>{words(k, a) || 'Not answered'}</button></dd></div>)}</dl>
        </details>
        <details class="ln"><summary><h3>The other {ranked.length - 3}</h3><span class="dots" aria-hidden="true" /><span class="ans">Best fit first</span></summary>
          <ol class="mm-rest" start={4}>{ranked.slice(3).map((r) => <li><a href={link(`/minors/${r.m.id}/`)}>{r.m.name}</a>{r.blocked && <span class="muted"> Not open to you</span>}</li>)}</ol>
        </details>
      </div>}
      <p class="origin">{step === END ? 'This is our own view of how your answers fit each minor. It says nothing about grades or placements.' : 'A book rises the better it fits what you’ve said so far.'}</p>
      <p class="sr-only" role="status">{top.length > 0 && `Best matches: ${top.map((r) => r.m.name).join(', ')}`}</p>
    </div>
  );
}
