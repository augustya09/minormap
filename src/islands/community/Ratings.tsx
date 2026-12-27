import { useEffect, useMemo, useState } from 'preact/hooks';
import { type Stats } from '../../lib/community';
import { MIN_RATINGS } from '../../lib/config';
import { link, Badge } from '../util';
import { Err, Skel, Offline, LIVE, type MinorLite } from './ui';
import { loadStats, SCALES } from './Reviews';

type CourseLite = { code: string; title: string };
type Col = 'n' | 'difficulty' | 'workload' | 'grading' | 'usefulness' | 'recommend';

export default function Ratings({ minors, courses }: { minors: MinorLite[]; courses: CourseLite[] }) {
  if (!LIVE) return <Offline what="The Difficulty Index is" />;
  const [tab, setTab] = useState<'minor' | 'course'>('minor');
  const [data, setData] = useState<Record<string, Record<string, Stats>>>({});
  const [err, setErr] = useState('');
  const [sort, setSort] = useState<{ c: Col; d: 1 | -1 }>({ c: 'difficulty', d: -1 });
  const [q, setQ] = useState('');
  const load = async (k: 'minor' | 'course') => { setErr(''); try { const r = await loadStats(k); setData((d) => ({ ...d, [k]: r })); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { if (!data[tab]) load(tab); }, [tab]);

  const titles = useMemo(() => new Map(courses.map((c) => [c.code, c.title])), [courses]);
  const mById = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const stats = data[tab];
  const rows = useMemo(() => {
    if (!stats) return null;
    const ids = tab === 'minor' ? minors.map((m) => m.id) : Object.keys(stats);
    const ql = q.trim().toLowerCase();
    return ids
      .map((id) => ({ id, s: stats[id] as Stats | undefined }))
      .filter((r) => tab === 'minor' || !ql || r.id.toLowerCase().includes(ql) || (titles.get(r.id) || '').toLowerCase().includes(ql))
      .sort((a, b) => {
        const ra = (a.s?.n || 0) >= MIN_RATINGS, rb = (b.s?.n || 0) >= MIN_RATINGS;
        if (ra !== rb) return ra ? -1 : 1;
        const va = (sort.c === 'n' ? a.s?.n : ra ? (a.s?.[sort.c] as number) : null) ?? -1;
        const vb = (sort.c === 'n' ? b.s?.n : rb ? (b.s?.[sort.c] as number) : null) ?? -1;
        return (va - vb) * sort.d || (b.s?.n || 0) - (a.s?.n || 0);
      });
  }, [stats, sort, q, tab]);
  const rated = rows?.filter((r) => (r.s?.n || 0) >= MIN_RATINGS).length || 0;
  const th = (c: Col, l: string) => (
    <th aria-sort={sort.c === c ? (sort.d === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" class="sortb" onClick={() => setSort({ c, d: sort.c === c ? ((-sort.d) as 1 | -1) : -1 })}>{l}{sort.c === c ? (sort.d === 1 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const cell = (s: Stats | undefined, k: Col) => {
    if (!s || s.n < MIN_RATINGS) return <span class="muted">—</span>;
    if (k === 'recommend') return <strong>{Math.round((s.recommend ?? 0) * 100)}%</strong>;
    const v = s[k] as number | null | undefined;
    if (v == null) return <span class="muted">—</span>;
    return <span class="di-c"><span class="di-bar" aria-hidden="true"><i style={{ width: `${((v - 1) / 4) * 100}%` }} /></span><strong>{v.toFixed(1)}</strong></span>;
  };

  return (
    <div class="di">
      <div class="row di-bar-top">
        <div class="tabs-seg" role="tablist" aria-label="Minors or courses">
          <button role="tab" type="button" aria-selected={tab === 'minor'} class={tab === 'minor' ? 'on' : ''} onClick={() => setTab('minor')}>Minors</button>
          <button role="tab" type="button" aria-selected={tab === 'course'} class={tab === 'course' ? 'on' : ''} onClick={() => setTab('course')}>Courses</button>
        </div>
        {tab === 'course' && <input type="search" class="di-q" placeholder="Filter rated courses" aria-label="Filter rated courses" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />}
        {rows && <span class="small muted">{rated} of {tab === 'minor' ? minors.length : rows.length} {tab === 'minor' ? 'minors' : 'rated courses'} have {MIN_RATINGS}+ ratings</span>}
      </div>
      {err && <Err msg={err} retry={() => load(tab)} />}
      {!rows && !err && <Skel n={minors.length} h={44} />}
      {rows && rows.length === 0 && <p class="muted">No course has been rated yet. Open any course page and rate one you've taken.</p>}
      {rows && rows.length > 0 && (
        <div class="scroll">
          <table class="di-t">
            <thead><tr><th>{tab === 'minor' ? 'Minor' : 'Course'}</th>{th('n', 'Ratings')}{SCALES.map((x) => th(x.k as Col, x.l))}{th('recommend', 'Recommend')}</tr></thead>
            <tbody>
              {rows.map(({ id, s }) => {
                const m = mById.get(id);
                return (
                  <tr class={(s?.n || 0) < MIN_RATINGS ? 'thin' : ''}>
                    <td>{tab === 'minor' && m
                      ? <a class="di-name" href={link(`/minors/${id}/#reviews`)}><Badge c={m.color} line={m.line} />{m.name}</a>
                      : <a class="di-name" href={link(`/courses/${id.toLowerCase().replace(/\s+/g, '-')}/#reviews`)}><code>{id}</code> {titles.get(id)}</a>}</td>
                    <td>{(s?.n || 0) < MIN_RATINGS && <span class="di-need" aria-hidden="true">{Array.from({ length: MIN_RATINGS }, (_, i) => <i class={i < (s?.n || 0) ? 'on' : ''} />)}</span>}{s?.n || 0}{(s?.n || 0) < MIN_RATINGS && <span class="small muted"> / {MIN_RATINGS}</span>}</td>
                    {SCALES.map((x) => <td>{cell(s, x.k as Col)}</td>)}
                    <td>{cell(s, 'recommend')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p class="small muted">Scales run 1 to 5. Difficulty and workload: higher is harder. Grading: higher is more generous. Averages show only after {MIN_RATINGS} ratings, and say nothing about any one professor or semester.</p>
    </div>
  );
}
