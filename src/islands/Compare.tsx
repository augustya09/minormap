import { useMemo } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { fit } from '../lib/fit';
import { useHash, Badge, link, slug, store, copy } from './util';

export default function Compare({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const fromHash = hash.split('--').filter((x) => byId[x]);
  const initial = fromHash.length ? fromHash : (store.get<string[]>('mm:shortlist', []).filter((x) => byId[x]).slice(0, 3));
  const ids = (initial.length ? initial : ['data-science', 'computational-economics']).slice(0, 3);
  const set = (next: string[]) => setHash(next.join('--'));
  const picked = ids.map((i) => byId[i]);
  const overlap = new Set(store.get<string[]>('mm:overlap', []));
  const isCS = store.get<boolean>('mm:cs', false);
  const fits = useMemo(() => picked.map((m) => fit({ minor: m, overlap, isCS })), [hash]);

  const codes = (m: Card) => new Set([...m.core, ...m.electives].flatMap((s) => s.options.map((c) => c.code)));
  const sets = picked.map(codes);
  const sharedAll = new Set([...(sets[0] ?? [])].filter((c) => sets.filter((s) => s.has(c)).length > 1));
  const pool = (m: Card) => m.electives.reduce((a, s) => a + s.options.length, 0);
  const needE = (m: Card) => Math.max(2, m.requirement.courses - m.core.length);
  const allShared = [...new Set(sets.flatMap((s) => [...s]))].filter((c) => sets.filter((s) => s.has(c)).length > 1);

  const rows: [string, (m: Card, i: number) => any][] = [
    ['In one line', (m) => <p class="cmp-pitch">{m.pitch}</p>],
    ['To finish', (m) => <p><strong class="big-n">{m.requirement.courses}</strong> courses · {m.requirement.units} units</p>],
    ['Core', (m) => <ul class="cmp-c">{m.core.map((s) => <li class={s.options.some((c) => sharedAll.has(c.code)) ? 'sh' : ''}>{s.options.map((c, j) => <>{j > 0 && <span class="muted"> or </span>}<a href={link(`/courses/${slug(c.code)}/`)}><code>{c.code}</code> {titles[c.code]}</a></>)}</li>)}</ul>],
    ['Electives', (m) => <p><strong>{needE(m)}+</strong> from {pool(m)} options <span class="muted small">({(pool(m) / needE(m)).toFixed(1)} choices per pick)</span></p>],
    ['Who can take it', (m) => (m.restrictions.length ? <ul class="small">{m.restrictions.map((r) => <li>{r}</li>)}</ul> : <p class="muted">Open to all</p>)],
    ['Unclear in the handbook', (m) => <p>{m.unclear ? `${m.unclear} point${m.unclear > 1 ? 's' : ''} to check` : 'Nothing flagged'}</p>],
    ['Your extra cost', (m, i) => { const r = fits[i]; return !overlap.size ? <p class="muted small">Tick your degree's courses in the <a href={link('/plan/fit/')}>fit checker</a> to see this.</p> : !r.eligible ? <p class="bad">Not open to you</p> : <p><strong class="big-n">{r.extraCourses}</strong> extra courses · {r.extraUnits} units</p>; }],
    ['Good fit if', (m) => <ul class="small">{m.forWho.map((x) => <li>{x}</li>)}</ul>],
    ['Skills', (m) => <p class="small">{m.careers.skills.join('\u00a0· ')}</p>],
  ];

  return (
    <div>
      <div class="cmp-pick" role="group" aria-label="Choose up to three minors">
        {minors.map((m) => {
          const on = ids.includes(m.id);
          return <button type="button" class="chip" aria-pressed={on} disabled={!on && ids.length >= 3} onClick={() => set(on ? ids.filter((x) => x !== m.id) : [...ids, m.id])}><Badge c={m.color} line={m.line} />{m.name}</button>;
        })}
      </div>
      <p class="small muted">Pick up to three. The link updates as you go, so you can share this exact comparison. <button class="linkish small" type="button" onClick={() => copy(location.href, 'Link copied')}>Copy link</button></p>
      {picked.length === 0 ? <p class="note">Pick at least one minor.</p> : (
        <div class="cmp scroll" tabindex={0} role="region" aria-label="Comparison table">
          <table class="cmp-t" role="table" style={{ '--n': picked.length } as any}>
            <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader"><span class="sr-only">Row</span></th>{picked.map((m) => <th scope="col" role="columnheader" style={{ '--c': m.color } as any}><a href={link(`/minors/${m.id}/`)} class="cmp-h"><Badge c={m.color} line={m.line} />{m.name}</a></th>)}</tr></thead>
            <tbody role="rowgroup">{rows.map(([h, f]) => <tr role="row"><th scope="row" role="rowheader">{h}</th>{picked.map((m, i) => <td role="cell">{f(m, i)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {picked.length > 1 && (
        <div class="cmp-shared">
          <h2 class="h3">Courses they share</h2>
          {allShared.length ? (
            <>
              <p class="muted small">Highlighted in the table. Each course can count for only one minor, so doing two of these minors means finding other courses for one of them.</p>
              <ul>{allShared.map((c) => <li><a href={link(`/courses/${slug(c)}/`)}><code>{c}</code> {titles[c]}</a> <span class="row" style="display:inline-flex;gap:4px">{picked.filter((m, i) => sets[i].has(c)).map((m) => <Badge c={m.color} line={m.line} label={m.name} />)}</span></li>)}</ul>
            </>
          ) : <p class="muted">None. These minors don't overlap at all.</p>}
        </div>
      )}
    </div>
  );
}
