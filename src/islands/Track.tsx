import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, counting, gpa } from '../lib/grades';
import { RULES } from '../lib/rules';
import { electivesNeeded } from '../lib/standing';
import { Options, Stand, copy, firstOf, store, useHash, useLocal } from './util';

type Done = Record<string, string>; // code -> grade ('' = done, no grade entered)

export default function Track({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const [hash, setHash] = useHash();
  const [id, setId] = useState(() => firstOf(minors, hash));
  const m = minors.find((x) => x.id === id)!;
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
  // Some minors ask for so many electives from each of two groups.
  const pools = Object.entries(m.atLeast ?? {}).map(([name, n]) => ({ name, n, on: m.electives.filter((s) => s.pool === name).flatMap((s) => s.options).filter((c) => electives.some((e) => e.code === c.code)).length }));
  const ok = { core: core.length === m.core.length, electives: electives.length >= need && pools.every((p) => p.on >= p.n), units: units >= m.requirement.units, gpa: g.gpa !== null && g.gpa >= RULES.minGpa };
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
  const places = [...electives.map((c) => ({ code: c.code })), ...Array(Math.max(0, need - electives.length)).fill({})];
  const groups = [...new Set(m.electives.map((s) => s.pool ?? ''))];
  const tick = (is: boolean) => is && <span class="sr-only">, done</span>;

  return (
    <div class="tr">
      <Stand m={m} groups={[['Core courses', m.core.map((s) => ({ code: s.options.find((c) => core.some((x) => x.code === c.code))?.code }))], ['Electives', places]]}>
        <div class="field"><label for="tr-m">Minor</label><select id="tr-m" value={m.id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}><Options minors={minors} /></select></div>
        <dl aria-live="polite">
          <div class={ok.units ? 'done' : ''}><dt>Units</dt><dd><b>{units}</b> of {m.requirement.units}{tick(ok.units)}</dd></div>
          <div class={ok.gpa ? 'done' : ''}><dt>GPA, {RULES.minGpa} or more</dt><dd>{g.gpa === null ? 'No grades yet' : <b>{g.gpa.toFixed(2)}</b>}{tick(ok.gpa)}</dd></div>
        </dl>
      </Stand>
      {Object.values(ok).every(Boolean) && <p class="note ok"><strong>On paper, you've met every requirement.</strong> Confirm it with AUGSD, then apply for the certificate.</p>}
      <div class="toc">
        <details class="ln" open>
          <summary><h2>Core courses</h2><span class="dots" aria-hidden="true" /><span class={`ans${ok.core ? ' done' : ''}`}>{core.length} of {m.core.length}{tick(ok.core)}</span></summary>
          <div class="ln-b"><ul class="tr-list">{m.core.map((s) => s.options.length > 1 ? <li class="tr-any"><p class="muted">Any one of these</p><ul class="tr-list">{s.options.map(row)}</ul></li> : row(s.options[0]))}</ul></div>
        </details>
        <details class="ln" open={electives.length > 0 || undefined}>
          <summary><h2>Electives</h2><span class="dots" aria-hidden="true" /><span class={`ans${ok.electives ? ' done' : ''}`}>{electives.length} of {need}{tick(ok.electives)}</span></summary>
          <div class="ln-b">{groups.map((name) => { const p = pools.find((x) => x.name === name); return <>
            {name && <h3>{name}{p && <span class={p.on >= p.n ? 'done' : 'muted'}> {p.on} of at least {p.n}</span>}</h3>}
            <ul class="tr-list">{m.electives.filter((s) => (s.pool ?? '') === name).flatMap((s) => s.options.map(row))}</ul>
          </>; })}</div>
        </details>
        <details class="ln">
          <summary><h2>On your CV</h2><span class="dots" aria-hidden="true" /><span class="ans">A line to copy</span></summary>
          <div class="ln-b">
            <p class="tr-cv">{line}</p>
            <div class="tr-in">
              <div class="field"><label for="tr-g">Year you graduate</label><input id="tr-g" type="text" inputMode="numeric" placeholder="Such as 2028" value={grad} onInput={(e) => setGrad((e.target as HTMLInputElement).value)} maxLength={12} /></div>
              <button class="btn ghost" type="button" onClick={() => copy(line, 'CV line copied')}>Copy the line</button>
            </div>
            <p class="muted">Keep “expected” in it until you have the certificate, which comes with your degree. Under Projects, add something you built in one of these courses.</p>
          </div>
        </details>
      </div>
    </div>
  );
}
