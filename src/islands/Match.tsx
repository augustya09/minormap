import type { Card } from '../lib/cards';
import { Q, inWords, score, type Answers } from '../lib/match';
import { standing } from '../lib/standing';
import { useLocal, link } from './util';

const ASK: { k: keyof Answers; q: string; many?: boolean; hint?: string }[] = [
  { k: 'branch', q: 'Your degree', hint: 'the closer one, on a dual degree' },
  { k: 'interests', q: 'What you enjoy', many: true, hint: 'up to three' },
  { k: 'strengths', q: 'What you are good at', many: true, hint: 'up to three' },
  { k: 'goal', q: 'Where you want to end up' },
  { k: 'why', q: 'Why you want a minor' },
  { k: 'load', q: 'How much extra work' },
  { k: 'shape', q: 'Its courses' },
  { k: 'year', q: 'Your year' },
];
const blank: Answers = { branch: '', year: '', interests: [], strengths: [], goal: '', load: '', why: '', shape: '' };
const MOST = 3;

export default function Match({ minors, idle }: { minors: Card[]; idle: string[] }) {
  const [a, setA] = useLocal<Answers>('mm:match', blank);
  const pick = (k: keyof Answers, v: string, many?: boolean) => {
    const cur = a[k] as string[];
    setA({ ...a, [k]: !many ? v : cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] });
  };
  const ready = a.interests.length > 0 && a.strengths.length > 0 && !!a.goal, any = Object.values(a).some((v) => v.length);
  const ranked = ready ? minors.map((m) => ({ m, stuck: !standing(m, (c) => idle.includes(c)).ok, ...score(m, a) })).sort((x, y) => +x.blocked - +y.blocked || y.pct - x.pct) : [];

  return (
    <div class="mm">
      <form class="mm-ask" onSubmit={(e) => e.preventDefault()}>
        {ASK.map(({ k, q, many, hint }) => (
          <fieldset>
            <legend>{q}{hint && <span class="muted">, {hint}</span>}</legend>
            <div class="mm-o">{(Q[k] as readonly (readonly [string, string])[]).map(([v, t]) => {
              const on = many ? a[k].includes(v) : a[k] === v;
              return <label class="chip"><input type={many ? 'checkbox' : 'radio'} name={k} value={v} checked={on} disabled={many && !on && a[k].length >= MOST} onChange={() => pick(k, v, many)} />{t}</label>;
            })}</div>
          </fieldset>
        ))}
      </form>
      <section class="mm-out" aria-labelledby="mm-h">
        <h2 id="mm-h">Your best matches</h2>
        {!ready ? <p class="muted">They appear here once you've picked something you enjoy, something you're good at, and where you want to end up.</p> : <>
          <ol class="mm-top">
            {ranked.slice(0, 3).map((r) => (
              <li>
                <a href={link(`/minors/${r.m.id}/`)}>{r.m.name}</a> <span class="muted">{inWords(r.pct)}</span>
                <p>{r.why.slice(0, 3).join('. ')}.</p>
                {r.stuck && <p class="warn">Can't be finished with the courses running now.</p>}
              </li>
            ))}
          </ol>
          <details class="mm-rest"><summary>The other {ranked.length - 3}, best fit first</summary>
            <ol start={4}>{ranked.slice(3).map((r) => <li><a href={link(`/minors/${r.m.id}/`)}>{r.m.name}</a>{r.blocked && <span class="muted"> Not open to you</span>}</li>)}</ol>
          </details>
          {a.year === '3' && <p class="note">The handbook says you declare a minor at the end of 2nd year. If you're past that, ask AUGSD whether you still can.</p>}
          <a class="btn" href={link(`/plan/compare/#${ranked.slice(0, 3).map((r) => r.m.id).join('--')}`)}>Compare these three</a>
          <p class="muted small">This is our own view of how your answers fit each minor. It says nothing about grades or placements.</p>
        </>}
        {any && <button class="linkish" type="button" onClick={() => setA(blank)}>Clear my answers</button>}
        <p class="sr-only" role="status">{ready && `Best matches: ${ranked.slice(0, 3).map((r) => r.m.name).join(', ')}`}</p>
      </section>
    </div>
  );
}
