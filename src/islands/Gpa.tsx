import { useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, gpa, needed, letterFor } from '../lib/grades';
import { store, useLocal, link } from './util';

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
  const opts = [...m.core, ...m.electives].flatMap((s) => s.options);
  const mg = gpa(opts.filter((c) => mrows[c.code]).map((c) => ({ u: c.u, g: mrows[c.code] })));
  const left = Math.max(0, m.requirement.units - mg.units);
  const [target, setTarget] = useState(4.5);
  const need = needed(mg, left, target);
  const changeMinor = (id: string) => { setMid(id); setMrows(store.get<Record<string, Record<string, string>>>('mm:track', {})[id] ?? {}); };

  return (
    <div class="gp">
      <section class="card gp-c" aria-labelledby="mg-h">
        <h2 id="mg-h" class="h3">Minor GPA</h2>
        <p class="small muted">The handbook asks for a GPA of at least 4.5 across the courses you count towards the minor (p.5).</p>
        <div class="field"><label for="gp-m">Minor</label><select id="gp-m" value={m.id} onChange={(e) => changeMinor((e.target as HTMLSelectElement).value)}>{minors.map((x) => <option value={x.id}>{x.name}</option>)}</select></div>
        <ul class="gp-list">{opts.map((c) => (
          <li><span><code>{c.code}</code> {titles[c.code]} <span class="muted small">{c.u}u</span></span>
            <select aria-label={`Grade in ${c.code}`} value={mrows[c.code] ?? ''} onChange={(e) => setMrows({ ...mrows, [c.code]: (e.target as HTMLSelectElement).value })}><option value="">—</option>{GRADES.map(([l]) => <option>{l}</option>)}</select></li>
        ))}</ul>
        <div class="gp-out">
          <p class={`gp-big${mg.gpa === null ? ' none' : ''}`}>{mg.gpa === null ? '—' : mg.gpa.toFixed(2)}</p>
          <p>{mg.gpa === null ? 'Add a grade to see your minor GPA.' : mg.gpa >= 4.5 ? `Above the 4.5 line, over ${mg.units} units.` : `Below 4.5 over ${mg.units} units so far.`}</p>
          {mg.units > 0 && left > 0 && (
            <div class="gp-target">
              <label for="gp-t">To end at</label>
              <input id="gp-t" type="number" min="4.5" max="10" step="0.1" value={target} onInput={(e) => setTarget(+(e.target as HTMLInputElement).value || 4.5)} />
              <span>over the remaining {left} units, you need an average of <strong>{need! > 10 ? 'more than 10 (not reachable)' : need! <= 0 ? 'any passing grade' : `${need!.toFixed(2)} (about ${letterFor(need!)})`}</strong>.</span>
            </div>
          )}
        </div>
      </section>

      <section class="card gp-c" aria-labelledby="cg-h">
        <h2 id="cg-h" class="h3">Semester GPA and CGPA</h2>
        <table class="gp-t">
          <thead><tr><th>Course (optional)</th><th>Units</th><th>Grade</th><th><span class="sr-only">Remove</span></th></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr>
              <td><input type="text" aria-label={`Course ${i + 1} name`} value={r.n} onInput={(e) => set(i, { n: (e.target as HTMLInputElement).value })} /></td>
              <td><input type="number" min="1" max="20" aria-label={`Course ${i + 1} units`} value={r.u} onInput={(e) => set(i, { u: +(e.target as HTMLInputElement).value })} /></td>
              <td><select aria-label={`Course ${i + 1} grade`} value={r.g} onChange={(e) => set(i, { g: (e.target as HTMLSelectElement).value })}><option value="">—</option>{GRADES.map(([l]) => <option>{l}</option>)}</select></td>
              <td><button type="button" class="iconbtn" aria-label={`Remove course ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}</tbody>
        </table>
        <button type="button" class="btn small ghost" onClick={() => setRows([...rows, { n: '', u: 3, g: '' }])}>Add a course</button>
        <div class="gp-prev">
          <div class="field"><label for="gp-pc">CGPA so far</label><input id="gp-pc" type="number" min="0" max="10" step="0.01" value={prev.cg} onInput={(e) => setPrev({ ...prev, cg: (e.target as HTMLInputElement).value })} /></div>
          <div class="field"><label for="gp-pu">Units so far</label><input id="gp-pu" type="number" min="0" value={prev.u} onInput={(e) => setPrev({ ...prev, u: (e.target as HTMLInputElement).value })} /></div>
        </div>
        <div class="gp-row">
          <div><p class="kicker">This semester</p><p class={`gp-big${sem.gpa === null ? ' none' : ''}`}>{sem.gpa === null ? '—' : sem.gpa.toFixed(2)}</p></div>
          <div><p class="kicker">New CGPA</p><p class={`gp-big${cg === null || !pu ? ' none' : ''}`}>{cg === null || !pu ? '—' : cg.toFixed(2)}</p></div>
        </div>
      </section>
      <p class="small muted gp-note">Grade points used: {GRADES.map(([l, p]) => `${l} ${p}`).join(', ')}. Courses with other outcomes (such as NC or W) aren't counted. Check the current Academic Regulations; your official CGPA is what the institute records. Grades for the minor are shared with the <a href={link('/plan/track/')}>progress tracker</a>.</p>
    </div>
  );
}
