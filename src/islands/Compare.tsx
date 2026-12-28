import { useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { fitNow } from '../lib/fit';
import { standing } from '../lib/standing';
import { soft, widest } from '../lib/title';
import { Options, copy, ink, link, slug, store, useHash } from './util';

export default function Compare({ minors, titles, idle, got }: { minors: Card[]; titles: Record<string, string>; idle: string[]; got: Record<string, string> }) {
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const asked = [...new Set(hash.split('--'))].filter((x) => byId[x]).slice(0, 3);
  const ids = asked.length ? asked : ['data-science', 'computational-economics'];
  const set = (k: number, v: string) => setHash([0, 1, 2].map((i) => (i === k ? v : ids[i])).filter(Boolean).join('--'));
  const picked = ids.map((i) => byId[i]);
  const overlap = new Set(store.get<string[]>('mm:overlap', []));
  const isCS = store.get<boolean>('mm:cs', false);
  const off = (c: string) => idle.includes(c);
  const at = (m: Card) => standing(m, off);
  const [shelf, setShelf] = useState(''), [only, setOnly] = useState(false);

  const sets = picked.map((m) => new Set([...m.core, ...m.electives].flatMap((s) => s.options.map((c) => c.code))));
  const shared = [...new Set(sets.flatMap((s) => [...s]))].filter((c) => sets.filter((s) => s.has(c)).length > 1).sort();
  const course = (c: string) => <a href={link(`/courses/${slug(c)}/`)}><code>{c}</code> {soft(titles[c])}</a>;
  const cost = (m: Card) => { const r = fitNow({ minor: m, overlap, isCS }, off); return !r.eligible ? 'Not open to you' : !r.feasible ? "Can't be done" : `${r.extraCourses} courses, ${r.extraUnits} units`; };
  const pools = (m: Card) => Object.entries(m.atLeast ?? {}).map(([name, n]) => `${n} in ${name.toLowerCase()}`).join(' and ');

  const rows: [string, (m: Card) => any][] = [
    ['Size', (m) => <>{m.requirement.courses} courses, <span class="nw">{m.requirement.units} units</span></>],
    ['With the courses running now', (m) => { const { why } = at(m); return why ? <span class="warn">Can't be finished. {soft(why)}.</span> : 'Can be finished'; }],
    ['Core courses', (m) => <ul>{m.core.map((s) => <li>{s.options.map((c, j) => <>{j > 0 && ' or '}{course(c.code)}</>)}</li>)}</ul>],
    ['Electives', (m) => { const { on, of, need } = at(m).electives; return `At least ${need} from ${of}, of which ${on || 'none'} ${on > 1 ? 'are' : 'is'} running${pools(m) && `. At least ${pools(m)}`}`; }],
    ['What average marks get', (m) => got[m.id]],
    ...(overlap.size || isCS ? [['On top of your degree', cost] as [string, (m: Card) => any]] : []),
    ...(picked.some((m) => m.excludesCS) ? [['Open to', (m: Card) => (m.excludesCS ? 'Any degree except Computer Science' : 'Any degree')] as [string, (m: Card) => any]] : []),
    ['Roles it can lead to, in our view', (m) => soft(m.roles.join(', '))],
    ['', (m) => <a href={link(`/minors/${m.id}/`)}>About {soft(m.name)}</a>],
  ];
  const list = minors.filter((m) => (!shelf || m.shelf === shelf) && (!only || at(m).ok));

  return (
    <div class="cmp">
      <div class="cmp-pick">
        {['First minor', 'Second minor', 'Third minor'].map((l, k) => {
          const m = picked[k];
          return <div class={`cmp-c${m ? '' : ' none'}`} style={m && `${ink(m)};--w:${widest(m.name)}`}>
            <label class="sr-only" for={`cmp-${k}`}>{l}</label>
            <select id={`cmp-${k}`} value={ids[k] ?? ''} onChange={(e) => set(k, (e.target as HTMLSelectElement).value)}>
              {k > 0 && <option value="">{m ? 'Take this one off' : `Add a ${k === 1 ? 'second' : 'third'}`}</option>}
              <Options minors={minors} taken={(id) => ids[k] !== id && ids.includes(id)} />
            </select>
            {m && <b aria-hidden="true">{m.name}</b>}
            {m && <img src={link(`/figures/${m.id}.svg`)} alt="" width="600" height="600" />}
          </div>;
        })}
      </div>
      <table class="cmp-t" role="table" style={{ '--n': picked.length } as any}>
        <colgroup><col style={{ width: 'var(--first)' }} />{picked.map(() => <col />)}</colgroup>
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader"><span class="sr-only">Row</span></th>{picked.map((m) => <th scope="col" role="columnheader">{soft(m.name)}</th>)}</tr></thead>
        <tbody role="rowgroup">{rows.map(([h, f]) => <tr role="row"><th scope="row" role="rowheader">{h || <span class="sr-only">Its page</span>}</th>{picked.map((m) => <td role="cell">{f(m)}</td>)}</tr>)}</tbody>
      </table>
      <div class="toc">
        {picked.length > 1 && <details class="ln">
          <summary><h2>Courses they share</h2><span class="dots" aria-hidden="true" /><span class="ans">{shared.length || 'None'}</span></summary>
          <div class="ln-b">
            {shared.length > 0 && <ul class="cmp-s">{shared.map((c) => <li>{course(c)}{picked.length > 2 && <span class="muted">{picked.filter((_, i) => sets[i].has(c)).map((m) => m.name).join(', ')}</span>}</li>)}</ul>}
            <p class="muted">{shared.length > 0 ? 'You can take only one minor, so one of these courses keeps more of them open while you decide.' : 'No course counts towards more than one of them.'}</p>
          </div>
        </details>}
        <details class="ln">
          <summary><h2>All {minors.length} in one table</h2><span class="dots" aria-hidden="true" /><span class="ans">{minors.filter((m) => at(m).ok).length} can be finished now</span></summary>
          <div class="ln-b">
            <div class="cmp-f">
              <div class="field"><label for="cmp-a">Subject</label><select id="cmp-a" value={shelf} onChange={(e) => setShelf((e.target as HTMLSelectElement).value)}><option value="">Any</option>{[...new Set(minors.map((m) => m.shelf))].map((s) => <option>{s}</option>)}</select></div>
              <label class="check"><input type="checkbox" checked={only} onChange={(e) => setOnly((e.target as HTMLInputElement).checked)} /><span>Only those that can be finished now</span></label>
            </div>
            <table class="cmp-all">
              <thead><tr><th scope="col">Minor</th><th scope="col">Size</th><th scope="col">Electives</th><th scope="col">What average marks get</th><th scope="col">With the courses running now</th></tr></thead>
              <tbody>{list.map((m) => { const s = at(m); return (
                <tr><th scope="row"><i style={ink(m)} aria-hidden="true" /><a href={link(`/minors/${m.id}/`)}>{soft(m.name)}</a></th><td>{m.requirement.courses} courses, <span class="nw">{m.requirement.units} units</span></td><td>{s.electives.need} or more, from {s.electives.of}</td><td>{got[m.id]}</td><td>{s.ok ? 'Can be finished' : <span class="warn">{soft(s.why!)}</span>}</td></tr>
              ); })}</tbody>
            </table>
            <p class="sr-only" role="status">{list.length} minors</p>
          </div>
        </details>
      </div>
      <div class="row cmp-end noprint">
        <button class="btn ghost" type="button" onClick={() => copy(location.href, 'Link copied. It opens this comparison.')}>Copy link</button>
        {!overlap.size && !isCS && <a href={link('/plan/fit/')}>See what each adds to your degree</a>}
      </div>
    </div>
  );
}
