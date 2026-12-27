import { useMemo, useState, useEffect } from 'preact/hooks';
import { fit, type FitResult } from '../lib/fit';
import type { Card } from '../lib/cards';
import { useLocal, useHash, Badge, link, slug, copy } from './util';

type Props = { minors: Card[]; titles: Record<string, string> };

export default function FitTool({ minors, titles }: Props) {
  const [overlap, setOverlap] = useLocal<string[]>('mm:overlap', []);
  const [isCS, setCS] = useLocal<boolean>('mm:cs', false);
  const [first, setFirst] = useLocal<string>('mm:first', '');
  const [q, setQ] = useState('');
  const [hash, setHash] = useHash();
  const ov = useMemo(() => new Set(overlap), [overlap]);
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));

  const firstFit = first && byId[first] ? fit({ minor: byId[first], overlap: ov, isCS }) : null;
  const used = new Set(firstFit?.chosen.map((c) => c.code) ?? []);
  const results = useMemo(() => minors.map((m) => ({ m, r: fit({ minor: m, overlap: ov, isCS, usedElsewhere: m.id === first ? undefined : used }) })), [minors, ov, isCS, first, firstFit?.chosen.length]);
  const sorted = [...results].sort((a, b) => rank(a.r) - rank(b.r) || a.r.extraUnits - b.r.extraUnits || a.m.name.localeCompare(b.m.name));
  const focus = results.find((x) => x.m.id === hash);

  const all = Object.keys(titles).sort();
  const groups = all.reduce<Record<string, string[]>>((g, c) => ((g[c.split(' ')[0]] ??= []).push(c), g), {});
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const match = (c: string) => words.every((w) => `${c} ${c.replace(' ', '')} ${titles[c]}`.toLowerCase().includes(w));
  const toggle = (c: string) => setOverlap(ov.has(c) ? overlap.filter((x) => x !== c) : [...overlap, c]);

  return (
    <div class="fit">
      <aside class="fit-in" aria-labelledby="fit-in-h">
        <h2 id="fit-in-h" class="h3">Your degree</h2>
        <label class="check"><input type="checkbox" checked={isCS} onChange={(e) => setCS((e.target as HTMLInputElement).checked)} /><span>Computer Science is one of my degrees (single or dual)</span></label>
        <div class="field" style="margin-top:var(--s4)">
          <label for="first">Already doing another minor?</label>
          <select id="first" value={first} onChange={(e) => setFirst((e.target as HTMLSelectElement).value)}>
            <option value="">No</option>
            {minors.map((m) => <option value={m.id}>{m.name}</option>)}
          </select>
          <span class="small muted">Its courses can't count twice, so we take them out of the others.</span>
        </div>
        <h3 class="h-s">Which of these does your degree make you take?</h3>
        <p class="small muted">Tick your compulsory courses: discipline core (CDCs) and general institute requirements (GIRs), but not humanities. Only courses that appear in some minor are listed. Your ticks stay on this device.</p>
        <div class="field"><label for="fit-q" class="sr-only">Find a course</label><input id="fit-q" type="search" placeholder="Find a course: “F242”, “signals”…" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} /></div>
        <p class="small row" style="justify-content:space-between;margin:var(--s3) 0"><span aria-live="polite"><strong>{overlap.length}</strong> ticked</span>{overlap.length > 0 && <button class="btn ghost small" type="button" onClick={() => setOverlap([])}>Clear all</button>}</p>
        <div class="fit-list">
          {Object.entries(groups).map(([d, cs]) => {
            const shown = cs.filter(match);
            if (!shown.length) return null;
            const n = cs.filter((c) => ov.has(c)).length;
            return (
              <details open={words.length > 0 || n > 0}>
                <summary><strong>{d}</strong> <span class="muted small">{cs.length} courses{n > 0 && `, ${n} ticked`}</span></summary>
                {shown.map((c) => <label class="check"><input type="checkbox" checked={ov.has(c)} onChange={() => toggle(c)} /><span><code>{c}</code> {titles[c]}</span></label>)}
              </details>
            );
          })}
        </div>
      </aside>

      <section class="fit-out" aria-labelledby="fit-out-h">
        <div class="section-head"><h2 id="fit-out-h" class="h3">What each minor costs you</h2><span class="src">Rules: handbook p.4</span></div>
        <p class="muted small">“Extra” means courses beyond what your degree already makes you take. We pick the cheapest valid set: at most 2 overlapping courses (6 units) count, only one project course, and core courses come first.</p>
        {focus && <Row key={'f-' + focus.m.id} m={focus.m} r={focus.r} open titles={titles} pinned onUnpin={() => setHash('')} />}
        <ol class="fit-rows">
          {sorted.filter((x) => x.m.id !== focus?.m.id).map(({ m, r }) => <li><Row m={m} r={r} titles={titles} /></li>)}
        </ol>
      </section>
    </div>
  );
}
const rank = (r: FitResult) => (!r.eligible ? 2 : !r.feasible ? 1 : 0) * 1000 + r.extraCourses;

function Row({ m, r, open, titles, pinned, onUnpin }: { m: Card; r: FitResult; open?: boolean; titles: Record<string, string>; pinned?: boolean; onUnpin?: () => void }) {
  const need = m.requirement;
  const pct = (x: number) => `${Math.min(100, (x / need.courses) * 100)}%`;
  const summary = !r.eligible ? 'Not open to you' : !r.feasible ? 'Not possible with what\u2019s left' : r.extraCourses === 0 ? 'Nothing extra' : `${r.extraCourses} extra courses · ${r.extraUnits} units`;
  const text = () => [`${m.name} minor: ${summary}`, ...r.chosen.map((c) => `${r.counted.includes(c) ? '✓ already in my degree' : r.uncounted.includes(c) ? '• in my degree, doesn\u2019t count' : '+ extra'}  ${c.code} ${titles[c.code]} (${c.u}u)`)].join('\n');
  return (
    <details class={`fit-row${pinned ? ' pinned' : ''}`} open={open} style={{ '--c': m.color } as any}>
      <summary>
        <Badge c={m.color} line={m.line} />
        <span class="fr-n"><strong>{m.name}</strong><span class="small muted">needs {need.courses} courses, {need.units} units</span></span>
        <span class={`fr-s${!r.eligible || !r.feasible ? ' bad' : r.extraCourses <= 3 ? ' good' : ''}`}>{summary}</span>
        {r.eligible && r.feasible && (
          <span class="fr-bar" style={{ '--n': need.courses } as any} aria-hidden="true"><i class="ov" style={{ width: pct(r.counted.length) }} /><i class="ex" style={{ width: pct(r.extraCourses) }} /></span>
        )}
      </summary>
      <div class="fr-body">
        {pinned && <p class="small"><strong>You came here from {m.name}.</strong> <button class="linkish small" type="button" onClick={onUnpin}>Show it in the ranked list instead</button></p>}
        {r.reasons.map((x) => <div class="note err"><div>{x}</div></div>)}
        {r.feasible && r.eligible && (
          <>
            <ul class="fr-list">
              {r.chosen.map((c, i) => {
                const k = r.counted.includes(c) ? 'ok' : r.uncounted.includes(c) ? 'mid' : 'ex';
                return (
                  <li class={k}>
                    <span class="fr-k">{i < m.core.length ? 'Core' : 'Elective'}</span>
                    <a href={link(`/courses/${slug(c.code)}/`)}><code>{c.code}</code> {titles[c.code]}</a>
                    <span class="mono small">{c.u}u</span>
                    <span class="fr-tag">{k === 'ok' ? 'in your degree, counts' : k === 'mid' ? 'in your degree, over the overlap cap' : 'extra'}</span>
                  </li>
                );
              })}
            </ul>
            {r.uncounted.length > 0 && <p class="small muted">Courses marked “over the overlap cap” still fill their slot, but don't count towards the {need.courses} courses and {need.units} units, so you take extra electives to make up the total.</p>}
            <p class="small muted">This is one cheapest route; the minor page lists every elective you could swap in, and which of them run at your campus.</p>
          </>
        )}
        <div class="row">
          <a class="btn small" href={link(`/plan/roadmap/#${m.id}`)}>Plan these courses</a>
          <a class="btn small ghost" href={link(`/minors/${m.id}/`)}>Open {m.name}</a>
          {r.feasible && r.eligible && <button class="btn small ghost" type="button" onClick={() => copy(text(), 'Copied as text')}>Copy as text</button>}
        </div>
      </div>
    </details>
  );
}
