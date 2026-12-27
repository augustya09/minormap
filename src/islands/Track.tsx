import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, counting, gpa } from '../lib/grades';
import { RULES } from '../lib/rules';
import { electivesNeeded } from '../lib/standing';
import { store, useLocal, useHash, copy } from './util';

type Done = Record<string, string>; // code -> grade ('' = done, no grade entered)

export default function Track({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const [id, setId] = useState(() => (byId[hash] ? hash : store.get('mm:plan-minor', '') || minors[0].id));
  const m = byId[id] ?? minors[0];
  const [all, setAll] = useLocal<Record<string, Done>>('mm:track', {});
  const done = all[m.id] ?? {};
  const setDone = (d: Done) => setAll({ ...all, [m.id]: d });
  const [grad, setGrad] = useLocal<string>('mm:grad', '');
  useEffect(() => { setHash(m.id); store.set('mm:plan-minor', m.id); }, [m.id]);

  const isDone = (c: string) => c in done;
  const { core, electives } = counting(m, done), counted = [...core, ...electives];
  const units = counted.reduce((a, c) => a + c.u, 0);
  const g = gpa(counted.map((c) => ({ u: c.u, g: done[c.code] })));
  const need = electivesNeeded(m);
  const facts = [
    { t: 'Core courses', n: `${core.length} of ${m.core.length}`, ok: core.length === m.core.length },
    { t: 'Electives', n: `${electives.length} of ${need}`, ok: electives.length >= need },
    { t: 'Units', n: `${units} of ${m.requirement.units}`, ok: units >= m.requirement.units },
    { t: `GPA, ${RULES.minGpa} or more`, n: g.gpa === null ? 'No grades yet' : g.gpa.toFixed(2), ok: g.gpa !== null && g.gpa >= RULES.minGpa },
  ];
  const toggle = (code: string) => { const n = { ...done }; code in n ? delete n[code] : (n[code] = ''); setDone(n); };
  const grade = (code: string, v: string) => setDone({ ...done, [code]: v });
  const top = counted.slice(0, 4).map((c) => titles[c.code]);
  const line = `Minor in ${m.name}, BITS Pilani (expected${grad && ` ${grad}`})${top.length ? `. Coursework: ${top.join(', ')}` : ''}.`;

  const row = (c: { code: string; u: number; kind?: string }) => (
    <li>
      <label class="check"><input type="checkbox" checked={isDone(c.code)} onChange={() => toggle(c.code)} /><span><code>{c.code}</code> {titles[c.code]}</span></label>
      {isDone(c.code) && <select aria-label={`Grade in ${c.code}`} value={done[c.code]} onChange={(e) => grade(c.code, (e.target as HTMLSelectElement).value)}><option value="">Grade</option>{GRADES.map(([l]) => <option>{l}</option>)}</select>}
    </li>
  );

  return (
    <div class="tr">
      <div class="field"><label for="tr-m">Minor</label><select id="tr-m" value={m.id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}>{minors.map((x) => <option value={x.id}>{x.name}</option>)}</select></div>
      <dl class="facts" aria-live="polite">{facts.map((f) => <div><dt>{f.t}</dt><dd class={f.ok ? 'done' : ''}>{f.n}{f.ok && <span class="sr-only">, done</span>}</dd></div>)}</dl>
      {facts.every((f) => f.ok) && <p class="note ok"><strong>On paper, you've met every requirement.</strong> Confirm it with AUGSD, then apply for the certificate.</p>}
      <section class="sec" aria-labelledby="tr-c">
        <h2 id="tr-c">Core courses</h2>
        <ul class="tr-list">{m.core.map((s) => s.options.length > 1 ? <li class="tr-any"><p class="muted">Any one of these</p><ul class="tr-list">{s.options.map(row)}</ul></li> : row(s.options[0]))}</ul>
      </section>
      <section class="sec" aria-labelledby="tr-e">
        <h2 id="tr-e">Electives</h2>
        <details open={electives.length > 0 || undefined}><summary>Choose from {m.electives.reduce((a, s) => a + s.options.length, 0)}</summary><ul class="tr-list">{m.electives.flatMap((s) => s.options.map(row))}</ul></details>
      </section>
      <section class="sec" aria-labelledby="tr-v">
        <h2 id="tr-v">On your CV</h2>
        <div class="prose">
          <p class="tr-cv">{line}</p>
          <div class="tr-in">
            <div class="field"><label for="tr-g">Year you graduate</label><input id="tr-g" type="text" inputMode="numeric" placeholder="Such as 2028" value={grad} onInput={(e) => setGrad((e.target as HTMLInputElement).value)} maxLength={12} /></div>
            <button class="btn ghost" type="button" onClick={() => copy(line, 'CV line copied')}>Copy the line</button>
          </div>
          <p class="muted">Keep “expected” in it until you have the certificate, which comes with your degree. Under Projects, add something you built in one of these courses.</p>
        </div>
      </section>
    </div>
  );
}
