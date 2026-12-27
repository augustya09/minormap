import { useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, counting, gpa, needed, letterFor } from '../lib/grades';
import { store, useLocal } from './util';

type Row = { n: string; u: number; g: string };
export default function Gpa({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const [rows, setRows] = useLocal<Row[]>('mm:gpa-rows', [{ n: '', u: 3, g: '' }, { n: '', u: 3, g: '' }, { n: '', u: 4, g: '' }]);
  const [prev, setPrev] = useLocal<{ cg: string; u: string }>('mm:gpa-prev', { cg: '', u: '' });
  const sem = gpa(rows);
  const pu = +prev.u || 0, pc = +prev.cg || 0;
  const cg = sem.units + pu ? ((sem.gpa ?? 0) * sem.units + pc * pu) / (sem.units + pu) : null;
  const set = (i: number, r: Partial<Row>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...r } : x)));

  // Minor GPA, from the progress tracker if it has data.
  const [mid, setMid] = useState(() => store.get('mm:plan-minor', '') || minors[0].id);
  const m = minors.find((x) => x.id === mid) ?? minors[0];
  const track = store.get<Record<string, Record<string, string>>>('mm:track', {})[m.id] ?? {};
  const [mrows, setMrows] = useState<Record<string, string>>(track);
  const { core, electives: taken } = counting(m, Object.fromEntries(Object.entries(mrows).filter(([, g]) => g)));
  const mg = gpa([...core, ...taken].map((c) => ({ u: c.u, g: mrows[c.code] })));
  const left = Math.max(0, m.requirement.units - mg.units);
  const [target, setTarget] = useState(4.5);
  const need = needed(mg, left, target);
  const changeMinor = (id: string) => { setMid(id); setMrows(store.get<Record<string, Record<string, string>>>('mm:track', {})[id] ?? {}); };

  const grade = (label: string, v: string, on: (g: string) => void) => <select aria-label={label} value={v} onChange={(e) => on((e.target as HTMLSelectElement).value)}><option value="">–</option>{GRADES.map(([l]) => <option>{l}</option>)}</select>;
  const line = (c: { code: string }) => <li><span><code>{c.code}</code> {titles[c.code]}</span>{grade(`Grade in ${c.code}`, mrows[c.code] ?? '', (g) => setMrows({ ...mrows, [c.code]: g }))}</li>;
  const electives = m.electives.flatMap((s) => s.options);

  return (
    <div>
      <section class="sec" aria-labelledby="mg-h">
        <h2 id="mg-h">Your minor</h2>
        <div>
          <div class="gp-top">
            <div class="field"><label for="gp-m">Minor</label><select id="gp-m" value={m.id} onChange={(e) => changeMinor((e.target as HTMLSelectElement).value)}>{minors.map((x) => <option value={x.id}>{x.name}</option>)}</select></div>
            <p class="gp-out" role="status">{mg.gpa === null ? 'Add your grades below.' : <><strong>{mg.gpa.toFixed(2)}</strong> over {mg.units} units <span class={mg.gpa >= 4.5 ? 'gp-ok' : 'gp-no'}>{mg.gpa >= 4.5 ? 'Meets the 4.5 minimum' : 'Below the 4.5 minimum'}</span></>}</p>
          </div>
          {mg.units > 0 && left > 0 && (
            <p class="gp-target"><label for="gp-t">To finish at</label> <input id="gp-t" type="number" min="4.5" max="10" step="0.1" value={target} onInput={(e) => setTarget(+(e.target as HTMLInputElement).value || 4.5)} /> <span>you need {need! > 10 ? "more than 10 in the units left, which can't be done" : need! <= 0 ? 'only to pass what is left' : <>an average of <strong>{need!.toFixed(2)}</strong>, about {letterFor(need!)}, over the other {left} units</>}.</span></p>
          )}
          <ul class="gp-list">{m.core.map((s) => (s.options.length > 1 ? <li class="gp-any"><p class="muted">Any one of these</p><ul class="gp-list">{s.options.map(line)}</ul></li> : line(s.options[0])))}</ul>
          <details class="gp-el" open={electives.some((c) => track[c.code]) || undefined}><summary>Electives</summary><ul class="gp-list">{electives.map(line)}</ul></details>
        </div>
      </section>

      <section class="sec" aria-labelledby="cg-h">
        <h2 id="cg-h">Your CGPA</h2>
        <details>
          <summary>Work out this semester's GPA and your new CGPA</summary>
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
          <p class="gp-out" role="status">This semester <strong>{sem.gpa === null ? '–' : sem.gpa.toFixed(2)}</strong> <span>New CGPA</span> <strong>{cg === null || !pu ? '–' : cg.toFixed(2)}</strong></p>
        </details>
      </section>
      <p class="origin">Grade points: {GRADES.map(([l, p]) => `${l} ${p}`).join(', ')}. Others, such as NC or W, aren't counted. The 4.5 comes from page 5 of the minors handbook. Check the current Academic Regulations.</p>
    </div>
  );
}
