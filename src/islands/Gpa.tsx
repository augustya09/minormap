import { useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, POINTS, counting, gpa, needed, letterFor } from '../lib/grades';
import { RULES } from '../lib/rules';
import { cite } from '../lib/sources';
import { electivesNeeded } from '../lib/standing';
import { Options, Stand, firstOf, store, useLocal } from './util';

type Row = { n: string; u: number; g: string };
const saved = (id: string) => store.get<Record<string, Record<string, string>>>('mm:track', {})[id] ?? {};
export default function Gpa({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const [rows, setRows] = useLocal<Row[]>('mm:gpa-rows', [{ n: '', u: 3, g: '' }, { n: '', u: 3, g: '' }, { n: '', u: 4, g: '' }]);
  const [prev, setPrev] = useLocal<{ cg: string; u: string }>('mm:gpa-prev', { cg: '', u: '' });
  const sem = gpa(rows);
  const pu = +prev.u || 0, pc = +prev.cg || 0;
  const cg = sem.units + pu ? ((sem.gpa ?? 0) * sem.units + pc * pu) / (sem.units + pu) : null;
  const set = (i: number, r: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));

  // The minor's grades start as the ones in the progress tracker.
  const [mid, setMid] = useState(() => firstOf(minors));
  const m = minors.find((x) => x.id === mid)!;
  const [mrows, setMrows] = useState<Record<string, string>>(() => saved(mid));
  const { core, electives: taken } = counting(m, Object.fromEntries(Object.entries(mrows).filter(([, g]) => g)));
  const mg = gpa([...core, ...taken].map((c) => ({ u: c.u, g: mrows[c.code] })));
  const left = Math.max(0, m.requirement.units - mg.units);
  const [target, setTarget] = useState<number>(RULES.minGpa);
  const need = needed(mg, left, target);
  const change = (id: string) => { setMid(id); setMrows(saved(id)); };

  const grade = (label: string, v: string, on: (g: string) => void) => <select aria-label={label} value={v} onChange={(e) => on((e.target as HTMLSelectElement).value)}><option value="">–</option>{GRADES.map(([l]) => <option>{l}</option>)}</select>;
  const line = (c: { code: string }) => <li><span><code>{c.code}</code> {titles[c.code]}</span>{grade(`Grade in ${c.code}`, mrows[c.code] ?? '', (g) => setMrows({ ...mrows, [c.code]: g }))}</li>;
  const electives = m.electives.flatMap((s) => s.options), graded = (cs: { code: string }[]) => cs.filter((c) => mrows[c.code]).length;
  /** A course as a book as tall as its grade. */
  const book = (c?: { code: string }) => (c ? { code: c.code, h: 0.12 + (POINTS[mrows[c.code]] / 10) * 0.88, note: mrows[c.code] } : { h: 0.3 });
  const ok = mg.gpa !== null && mg.gpa >= RULES.minGpa;

  return (
    <div class="gp">
      <Stand m={m} line={{ at: 0.12 + (RULES.minGpa / 10) * 0.88, say: `${RULES.minGpa}` }}
        groups={[['Core courses', m.core.map((s) => book(core.find((c) => s.options.some((o) => o.code === c.code))))], ['Electives', [...taken.map(book), ...Array(Math.max(0, electivesNeeded(m) - taken.length)).fill(book())]]]}>
        <div class="field"><label for="gp-m">Minor</label><select id="gp-m" value={m.id} onChange={(e) => change((e.target as HTMLSelectElement).value)}><Options minors={minors} /></select></div>
        <p class="gp-out" role="status">{mg.gpa === null ? <span class="muted">Add your grades below.</span> : <><strong>{mg.gpa.toFixed(2)}</strong><span>over {mg.units} units. <span class={ok ? 'gp-ok' : 'gp-no'}>{ok ? `Meets the ${RULES.minGpa} minimum` : `Below the ${RULES.minGpa} minimum`}</span></span></>}</p>
      </Stand>
      {mg.units > 0 && left > 0 && (
        <p class="gp-target"><label for="gp-t">To finish at</label> <input id="gp-t" type="number" min={RULES.minGpa} max="10" step="0.1" value={target} onInput={(e) => setTarget(+(e.target as HTMLInputElement).value || RULES.minGpa)} /> <span>you need {need! > 10 ? "more than 10 in the units left, which can't be done" : need! <= 0 ? 'only to pass what is left' : <>an average of <strong>{need!.toFixed(2)}</strong>, about {letterFor(need!)}, over the other {left} units</>}.</span></p>
      )}
      <div class="toc">
        <details class="ln" open>
          <summary><h2>Core courses</h2><span class="dots" aria-hidden="true" /><span class="ans">{core.length} of {m.core.length} graded</span></summary>
          <div class="ln-b"><ul class="gp-list">{m.core.map((s) => (s.options.length > 1 ? <li class="gp-any"><p class="muted">Any one of these</p><ul class="gp-list">{s.options.map(line)}</ul></li> : line(s.options[0])))}</ul></div>
        </details>
        <details class="ln" open={electives.some((c) => saved(mid)[c.code]) || undefined}>
          <summary><h2>Electives</h2><span class="dots" aria-hidden="true" /><span class="ans">{graded(electives) || 'None'} graded</span></summary>
          <div class="ln-b"><ul class="gp-list">{electives.map(line)}</ul></div>
        </details>
        <details class="ln">
          <summary><h2>This semester and your CGPA</h2><span class="dots" aria-hidden="true" /><span class="ans">{cg !== null && pu ? cg.toFixed(2) : sem.gpa !== null ? sem.gpa.toFixed(2) : 'Work it out'}</span></summary>
          <div class="ln-b">
            <table class="gp-t">
              <thead><tr><th>Course, if you like</th><th>Units</th><th>Grade</th><th><span class="sr-only">Remove</span></th></tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr>
                  <td><input type="text" aria-label={`Course ${i + 1} name`} value={r.n} onInput={(e) => set(i, { n: (e.target as HTMLInputElement).value })} /></td>
                  <td><input type="number" min="1" max="20" aria-label={`Course ${i + 1} units`} value={r.u} onInput={(e) => set(i, { u: +(e.target as HTMLInputElement).value })} /></td>
                  <td>{grade(`Course ${i + 1} grade`, r.g, (g) => set(i, { g }))}</td>
                  <td><button type="button" class="iconbtn" aria-label={`Remove course ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button></td>
                </tr>
              ))}</tbody>
            </table>
            <button type="button" class="btn ghost" onClick={() => setRows([...rows, { n: '', u: 3, g: '' }])}>Add a course</button>
            <div class="gp-prev">
              <div class="field"><label for="gp-pc">CGPA so far</label><input id="gp-pc" type="number" min="0" max="10" step="0.01" value={prev.cg} onInput={(e) => setPrev({ ...prev, cg: (e.target as HTMLInputElement).value })} /></div>
              <div class="field"><label for="gp-pu">Units so far</label><input id="gp-pu" type="number" min="0" value={prev.u} onInput={(e) => setPrev({ ...prev, u: (e.target as HTMLInputElement).value })} /></div>
            </div>
            <p class="gp-two" role="status"><span>This semester <strong>{sem.gpa === null ? '–' : sem.gpa.toFixed(2)}</strong></span> <span>New CGPA <strong>{cg === null || !pu ? '–' : cg.toFixed(2)}</strong></span></p>
          </div>
        </details>
      </div>
      <p class="origin">{GRADES.map(([l, p]) => `${l} ${p}`).join(', ')}: <a href={cite('bulletin II-11').url} target="_blank" rel="noopener">BITS's bulletin, page II-11</a>. Others, such as NC or W, aren't counted. The {RULES.minGpa}, and a CGPA for the minor apart from your degree's: <a href={cite('regs 28').url} target="_blank" rel="noopener">its regulations, page 28</a>.</p>
    </div>
  );
}
