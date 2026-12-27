import type { Card } from '../lib/cards';
import { fitNow } from '../lib/fit';
import { useHash, Badge, link, slug, store, copy } from './util';

export default function Compare({ minors, titles, idle }: { minors: Card[]; titles: Record<string, string>; idle: string[] }) {
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const asked = [...new Set(hash.split('--'))].filter((x) => byId[x]).slice(0, 3);
  const ids = asked.length ? asked : ['data-science', 'computational-economics'];
  const set = (k: number, v: string) => setHash([0, 1, 2].map((i) => (i === k ? v : ids[i])).filter(Boolean).join('--'));
  const picked = ids.map((i) => byId[i]);
  const overlap = new Set(store.get<string[]>('mm:overlap', []));
  const isCS = store.get<boolean>('mm:cs', false);

  const sets = picked.map((m) => new Set([...m.core, ...m.electives].flatMap((s) => s.options.map((c) => c.code))));
  const shared = [...new Set(sets.flatMap((s) => [...s]))].filter((c) => sets.filter((s) => s.has(c)).length > 1).sort();
  const pool = (m: Card) => m.electives.reduce((a, s) => a + s.options.length, 0);
  const course = (c: string) => <a href={link(`/courses/${slug(c)}/`)}><code>{c}</code> {titles[c]}</a>;
  const cost = (m: Card) => { const r = fitNow({ minor: m, overlap, isCS }, (c) => idle.includes(c)); return !r.eligible ? 'Not open to you' : !r.feasible ? "Can't be done" : `${r.extraCourses} courses, ${r.extraUnits} units`; };

  const rows: [string, (m: Card) => any][] = [
    ['In one line', (m) => m.pitch],
    ['To finish it', (m) => `${m.requirement.courses} courses, ${m.requirement.units} units`],
    ...(overlap.size || isCS ? [['On top of your degree', cost] as [string, (m: Card) => any]] : []),
    ['Core courses', (m) => <ul>{m.core.map((s) => <li>{s.options.map((c, j) => <>{j > 0 && ' or '}{course(c.code)}</>)}</li>)}</ul>],
    ['Electives', (m) => `At least ${Math.max(2, m.requirement.courses - m.core.length)}, from ${pool(m)}`],
    ...(picked.some((m) => m.excludesCS) ? [['Who can take it', (m: Card) => (m.excludesCS ? 'Students of any discipline but Computer Science' : 'Anyone')] as [string, (m: Card) => any]] : []),
    ['Good fit', (m) => <ul>{m.forWho.map((x) => <li>{x}</li>)}</ul>],
    ['Skills', (m) => m.careers.skills.join(', ')],
    ['More', (m) => <a href={link(`/minors/${m.id}/`)}>Open {m.name}</a>],
  ];

  return (
    <div class="cmp">
      <div class="cmp-pick">
        {['First minor', 'Second minor', 'Third minor'].map((l, k) => (
          <div class="field" style={picked[k] && ({ '--c': picked[k].color } as any)}><label for={`cmp-${k}`}>{l}</label>
            <select id={`cmp-${k}`} value={ids[k] ?? ''} onChange={(e) => set(k, (e.target as HTMLSelectElement).value)}>
              {k > 0 && <option value="">{k === 1 ? 'Choose one' : 'None'}</option>}
              {minors.map((m) => <option value={m.id} disabled={ids[k] !== m.id && ids.includes(m.id)}>{m.name}</option>)}
            </select></div>
        ))}
      </div>
      <table class="cmp-t" role="table" style={{ '--n': picked.length } as any}>
        <colgroup><col style={{ width: 'var(--first)' }} />{picked.map(() => <col />)}</colgroup>
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader"><span class="sr-only">Row</span></th>{picked.map((m) => <th scope="col" role="columnheader">{m.name}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(([h, f]) => <tr role="row"><th scope="row" role="rowheader">{h}</th>{picked.map((m) => <td role="cell">{f(m)}</td>)}</tr>)}</tbody>
      </table>
      {picked.length > 1 && (
        <section class="sec" aria-labelledby="cmp-sh">
          <h2 id="cmp-sh">Courses they share</h2>
          <div>
            {shared.length ? <>
              <ul class="cmp-s">{shared.map((c) => <li>{course(c)}{picked.length > 2 && <span>{picked.filter((_, i) => sets[i].has(c)).map((m) => <Badge c={m.color} line={m.line} label={m.name} />)}</span>}</li>)}</ul>
              <p class="muted">Each can count towards only one minor.</p>
            </> : <p>None, so no course has to be used twice.</p>}
            {!overlap.size && !isCS && <p>To see what each would cost on top of your degree, <a href={link('/plan/fit/')}>tick your compulsory courses</a> first.</p>}
            <button class="btn ghost small noprint" type="button" onClick={() => copy(location.href, 'Link copied. It opens this comparison.')}>Copy link</button>
          </div>
        </section>
      )}
    </div>
  );
}
