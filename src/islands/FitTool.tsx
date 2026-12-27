import { useMemo, useState } from 'preact/hooks';
import { fitNow, type FitResult } from '../lib/fit';
import type { Card } from '../lib/cards';
import { useLocal, useHash, link, slug } from './util';

type Props = { minors: Card[]; titles: Record<string, string>; /** courses in neither of Pilani's newest timetables */ idle: string[] };
type Result = { m: Card; r: FitResult };

export default function FitTool({ minors, titles, idle }: Props) {
  const [overlap, setOverlap] = useLocal<string[]>('mm:overlap', []);
  const [isCS, setCS] = useLocal<boolean>('mm:cs', false);
  const [first, setFirst] = useLocal<string>('mm:first', '');
  const [q, setQ] = useState('');
  const [hash] = useHash();
  const ov = useMemo(() => new Set(overlap), [overlap]);
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const off = (c: string) => idle.includes(c);

  const firstFit = first && byId[first] ? fitNow({ minor: byId[first], overlap: ov, isCS }, off) : null;
  const used = new Set(firstFit?.chosen.map((c) => c.code) ?? []);
  const results: Result[] = useMemo(() => minors.map((m) => ({ m, r: fitNow({ minor: m, overlap: ov, isCS, usedElsewhere: m.id === first ? undefined : used }, off) })).sort((a, b) => a.r.extraCourses - b.r.extraCourses || a.r.extraUnits - b.r.extraUnits || a.m.name.localeCompare(b.m.name)), [minors, ov, isCS, first, firstFit?.chosen.length]);
  const open = ({ r }: Result) => r.eligible && r.feasible;
  /** Needs a course that isn't running and that the degree doesn't cover. */
  const stuck = ({ r }: Result) => r.extra.some((c) => off(c.code));
  const groups: [string, Result[]][] = [
    ['Can be finished with the courses running now', results.filter((x) => open(x) && !stuck(x))],
    ["Can't be finished with the courses running now", results.filter((x) => open(x) && stuck(x))],
    ['Not open to you', results.filter((x) => !open(x))],
  ];

  const all = Object.keys(titles).sort();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? all.filter((c) => words.every((w) => `${c} ${c.replace(' ', '')} ${titles[c]}`.toLowerCase().includes(w))) : [];
  const toggle = (c: string) => setOverlap(ov.has(c) ? overlap.filter((x) => x !== c) : [...overlap, c]);
  const box = (c: string) => <label class="check" key={c}><input type="checkbox" checked={ov.has(c)} onChange={() => toggle(c)} /><span><code>{c}</code> {titles[c]}</span></label>;

  return (
    <div class="fit">
      <section class="fit-in" aria-labelledby="fit-in-h">
        <h2 id="fit-in-h">Your compulsory courses</h2>
        <p class="muted">Tick the ones your degree makes you take, apart from humanities. Only courses that count towards a minor are listed.</p>
        <label for="fit-q" class="sr-only">Find a course</label><input id="fit-q" type="search" placeholder="Find a course" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <div class="fit-list" role="group" aria-label={words.length ? 'Courses found' : 'Courses you ticked'}>
          {words.length ? (found.length ? found.map(box) : <p>Nothing matches.</p>) : [...overlap].sort().map(box)}
        </div>
        <p class="sr-only" role="status">{overlap.length} ticked</p>
        {overlap.length > 0 && !words.length && <button class="linkish" type="button" onClick={() => setOverlap([])}>Clear all {overlap.length}</button>}
        <details>
          <summary>Pick from the whole list</summary>
          <div class="fit-list">{all.map((c, i) => <>{(i === 0 || all[i - 1].split(' ')[0] !== c.split(' ')[0]) && <h3>{c.split(' ')[0]}</h3>}{box(c)}</>)}</div>
        </details>
        <div class="fit-more">
          <label class="check"><input type="checkbox" checked={isCS} onChange={(e) => setCS((e.target as HTMLInputElement).checked)} /><span>One of my degrees is Computer Science</span></label>
          <div class="field">
            <label for="first">Already doing a minor?</label>
            <select id="first" value={first} onChange={(e) => setFirst((e.target as HTMLSelectElement).value)}>
              <option value="">No</option>
              {minors.map((m) => <option value={m.id}>{m.name}</option>)}
            </select>
          </div>
        </div>
      </section>

      <section aria-labelledby="fit-out-h">
        <h2 id="fit-out-h">What each minor adds</h2>
        <p class="muted">Courses on top of your degree, fewest first. At most 2 of the ones you tick can count.</p>
        {/* Someone who came from a minor's own page finds that one open. */}
        {groups.map(([name, rows]) => rows.length > 0 && <div key={name}><h3>{name}</h3>{rows.map((x) => <Row key={x.m.id} {...x} open={x.m.id === hash} titles={titles} idle={idle} />)}</div>)}
      </section>
    </div>
  );
}

function Row({ m, r, open, titles, idle }: Result & { open: boolean } & Omit<Props, 'minors'>) {
  const ok = r.eligible && r.feasible;
  const adds = !r.eligible ? 'Not for Computer Science students' : !r.feasible ? 'No set of courses works' : r.extraCourses === 0 ? 'Nothing' : `${r.extraCourses} course${r.extraCourses === 1 ? '' : 's'}, ${r.extraUnits} units`;
  return (
    <details class="fit-row" open={open}>
      <summary><strong>{m.name}</strong><span class={ok ? 'nw' : ''}>{adds}</span></summary>
      <div class="fr-body">
        {r.reasons.map((x) => <p>{x}</p>)}
        {ok && <>
          <ul class="fr-list">{r.chosen.map((c) => (
            <li><a href={link(`/courses/${slug(c.code)}/`)}><code>{c.code}</code> {titles[c.code]}</a>
              {r.counted.includes(c) ? <span class="fr-have">In your degree</span> : r.uncounted.includes(c) ? <span class="muted">In your degree, but over the limit of 2</span> : idle.includes(c.code) ? <span class="warn">Not running</span> : null}</li>
          ))}</ul>
          <p class="muted">{r.uncounted.length > 0 ? 'A course over the limit still fills its place, but you need another elective to make up the total.' : 'The smallest set we found. You can swap the electives.'}</p>
        </>}
        <div class="row">{ok && <a class="btn ghost" href={link(`/plan/roadmap/#${m.id}`)}>Plan this minor</a>}<a href={link(`/minors/${m.id}/`)}>About {m.name}</a></div>
      </div>
    </details>
  );
}
