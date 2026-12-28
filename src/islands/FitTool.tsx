import { useMemo, useState } from 'preact/hooks';
import { fitNow, type FitResult } from '../lib/fit';
import { DEPARTMENTS, prefix } from '../lib/departments';
import { RULES } from '../lib/rules';
import type { Card } from '../lib/cards';
import { Places, ink, link, slug, useHash, useLocal } from './util';

type Props = { minors: Card[]; titles: Record<string, string>; /** courses in neither of Pilani's newest timetables */ idle: string[] };
type Result = { m: Card; r: FitResult };

export default function FitTool({ minors, titles, idle }: Props) {
  const [overlap, setOverlap] = useLocal<string[]>('mm:overlap', []);
  const [isCS, setCS] = useLocal<boolean>('mm:cs', false);
  const [q, setQ] = useState('');
  const [hash] = useHash();
  const ov = useMemo(() => new Set(overlap), [overlap]);
  const off = (c: string) => idle.includes(c);

  const results: Result[] = useMemo(() => minors.map((m) => ({ m, r: fitNow({ minor: m, overlap: ov, isCS }, off) })).sort((a, b) => a.r.extraCourses - b.r.extraCourses || a.r.extraUnits - b.r.extraUnits || a.m.name.localeCompare(b.m.name)), [minors, ov, isCS]);
  const open = ({ r }: Result) => r.eligible && r.feasible;
  /** Needs a course that isn't running and that the degree doesn't cover. */
  const stuck = ({ r }: Result) => r.extra.some((c) => off(c.code));
  const now = results.filter((x) => open(x) && !stuck(x)), later = results.filter((x) => open(x) && stuck(x)), shut = results.filter((x) => !open(x));

  const all = useMemo(() => Object.keys(titles).sort(), []);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? all.filter((c) => words.every((w) => `${c} ${c.replace(' ', '')} ${titles[c]}`.toLowerCase().includes(w))) : [];
  const toggle = (c: string) => setOverlap(ov.has(c) ? overlap.filter((x) => x !== c) : [...overlap, c]);
  const box = (c: string) => <label class="check" key={c}><input type="checkbox" checked={ov.has(c)} onChange={() => toggle(c)} /><span><code>{c}</code> {titles[c]}</span></label>;
  // Someone who came from a minor's own page finds that one open.
  const rows = (xs: Result[]) => <div class="toc">{xs.map((x) => <Row key={x.m.id} {...x} open={x.m.id === hash} titles={titles} idle={idle} />)}</div>;
  const fold = (name: string, xs: Result[]) => xs.length > 0 && <details class="fit-fold" open={xs.some((x) => x.m.id === hash) || undefined}><summary>{name}</summary>{rows(xs)}</details>;

  return (
    <div class="fit">
      <section class="fit-in" aria-labelledby="fit-in-h">
        <h2 id="fit-in-h">Your compulsory courses</h2>
        <p class="muted">Tick the ones your degree makes you take, apart from humanities. Only courses that count towards a minor are here.</p>
        <label for="fit-q" class="sr-only">Find a course</label><input id="fit-q" type="search" placeholder="Find a course" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <div class="fit-list" role="group" aria-label={words.length ? 'Courses found' : 'Courses you ticked'}>
          {words.length ? (found.length ? found.map(box) : <p>Nothing matches.</p>) : [...overlap].filter((c) => titles[c]).sort().map(box)}
        </div>
        <p class="sr-only" role="status">{overlap.length} ticked</p>
        {overlap.length > 0 && !words.length && <button class="linkish" type="button" onClick={() => setOverlap([])}>Clear all {overlap.length}</button>}
        <details>
          <summary>Pick from the whole list</summary>
          <div class="fit-list">{all.map((c, i) => <>{(i === 0 || prefix(all[i - 1]) !== prefix(c)) && <h3>{DEPARTMENTS[prefix(c)]}</h3>}{box(c)}</>)}</div>
        </details>
        <label class="check fit-cs"><input type="checkbox" checked={isCS} onChange={(e) => setCS((e.target as HTMLInputElement).checked)} /><span>One of my degrees is Computer Science</span></label>
      </section>

      <section aria-labelledby="fit-out-h">
        <h2 id="fit-out-h">What each minor adds</h2>
        <p class="muted">Fewest first. At most {RULES.overlapMax.courses} of the courses you tick can count. Your degree's electives can count too, with no limit, so a minor may add less than it says here.</p>
        <p class="fit-key"><Places had={1} /> in your degree <span class="ink"><Places there={1} /></span> to add</p>
        {rows(now)}
        {fold(`${later.length} that can't be finished with the courses running now`, later)}
        {fold(`${shut.length} not open to you`, shut)}
      </section>
    </div>
  );
}

function Row({ m, r, open, titles, idle }: Result & { open: boolean } & Omit<Props, 'minors'>) {
  const ok = r.eligible && r.feasible, beyond = r.extraCourses - RULES.extraElectives;
  const adds = !r.eligible ? 'Not for Computer Science' : !r.feasible ? 'No set of courses works' : r.extraCourses === 0 ? 'Nothing' : `${r.extraCourses} course${r.extraCourses === 1 ? '' : 's'}, ${r.extraUnits} units`;
  return (
    <details class="ln" open={open} style={ink(m)}>
      <summary><h3>{m.name}</h3><span class="dots" aria-hidden="true" />{ok && <Places had={r.counted.length} there={r.extraCourses} />}<span class="ans">{adds}</span></summary>
      <div class="ln-b">
        {r.reasons.map((x) => <p>{x}</p>)}
        {ok && <>
          <ul class="fr-list">{r.chosen.map((c) => (
            <li><a href={link(`/courses/${slug(c.code)}/`)}><code>{c.code}</code> {titles[c.code]}</a>
              {r.counted.includes(c) ? <span class="fr-have">In your degree</span> : r.uncounted.includes(c) ? <span class="muted">In your degree, but over the limit of {RULES.overlapMax.courses}</span> : idle.includes(c.code) ? <span class="warn">Not running</span> : null}</li>
          ))}</ul>
          <p class="muted">{r.uncounted.length > 0 ? 'A course over the limit still fills its place, but you need another elective to make up the total.' : 'The smallest set we found. You can swap the electives.'}{beyond > 0 && ` You can take at most ${RULES.extraElectives} electives beyond your degree, so at least ${beyond === 1 ? 'one' : beyond} of these has to count for the degree too.`}</p>
        </>}
        <div class="row">{ok && <a class="btn ghost" href={link(`/plan/roadmap/#${m.id}`)}>Plan this minor</a>}<a href={link(`/minors/${m.id}/`)}>About {m.name}</a></div>
      </div>
    </details>
  );
}
