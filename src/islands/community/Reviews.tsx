import { useEffect, useState } from 'preact/hooks';
import { rpc, terms, type Review, type Stats } from '../../lib/community';
import { MIN_RATINGS } from '../../lib/config';
import { toast } from '../util';
import { useSession, Who, Rich, Err, Skel, Helpful, ReportBtn, Confirm, ModActs, Toggle, Area, I, Offline, LIVE, openSignIn } from './ui';

export const SCALES = [
  { k: 'difficulty', l: 'Difficulty', lo: 'Easy', hi: 'Very hard', req: true },
  { k: 'workload', l: 'Workload', lo: 'Light', hi: 'Heavy', req: true },
  { k: 'grading', l: 'Grading', lo: 'Harsh', hi: 'Generous', req: false },
  { k: 'usefulness', l: 'Usefulness', lo: 'Not useful', hi: 'Very useful', req: false },
] as const;
type Scale = (typeof SCALES)[number]['k'];

let statsCache: Record<string, Promise<Record<string, Stats>>> = {};
export const loadStats = (kind: 'course' | 'minor', fresh = false) => {
  if (fresh || !statsCache[kind]) statsCache[kind] = rpc<Record<string, Stats>>('review_stats', { p_kind: kind });
  return statsCache[kind];
};

/** A 1–5 average drawn as a bar, with the number beside it. */
export function Meter({ v, lo, hi, label }: { v: number | null; lo: string; hi: string; label: string }) {
  if (v == null) return null;
  return (
    <div class="meter">
      <div class="meter-h"><span>{label}</span><strong>{v.toFixed(1)}<small>/5</small></strong></div>
      <div class="meter-bar" role="img" aria-label={`${label}: ${v.toFixed(1)} out of 5, where 1 is ${lo.toLowerCase()} and 5 is ${hi.toLowerCase()}`}><i style={{ width: `${((v - 1) / 4) * 100}%` }} /></div>
      <div class="meter-s small muted" aria-hidden="true"><span>{lo}</span><span>{hi}</span></div>
    </div>
  );
}

export default function Reviews({ kind, target, name }: { kind: 'course' | 'minor'; target: string; name: string }) {
  if (!LIVE) return <Offline what="Student ratings and reviews are" />;
  const s = useSession();
  const [stats, setStats] = useState<Stats | null | undefined>(undefined);
  const [list, setList] = useState<{ items: Review[]; mine: any } | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);

  const load = async (fresh = false) => {
    setErr('');
    try {
      const [all, l] = await Promise.all([loadStats(kind, fresh), rpc<{ items: Review[]; mine: any }>('list_reviews', { p_kind: kind, p_target: target, p_limit: 50 })]);
      setStats(all[target] || null); setList(l);
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (s.ready) load(); }, [s.ready, s.session?.user.id]);

  if (err) return <Err msg={err} retry={() => load(true)} />;
  if (stats === undefined || !list) return <Skel n={2} h={120} />;
  const n = stats?.n || 0;
  const written = list.items.filter((r) => r.body);
  const mine = list.mine;
  const start = () => (s.session ? setOpen(true) : openSignIn(`to rate ${name}`));

  return (
    <div class="rv">
      <div class="rv-sum">
        {n >= MIN_RATINGS ? (
          <>
            <div class="rv-big">
              <p class="rv-rec"><strong>{Math.round((stats!.recommend ?? 0) * 100)}%</strong> would recommend it</p>
              <p class="small muted">From {n} {n === 1 ? 'student' : 'students'}{stats!.terms ? `, across ${Object.keys(stats!.terms).length} ${Object.keys(stats!.terms).length === 1 ? 'semester' : 'semesters'}` : ''}. Ratings are 1 to 5.</p>
            </div>
            <div class="meters">{SCALES.map((x) => <Meter v={stats![x.k as Scale] as number | null} lo={x.lo} hi={x.hi} label={x.l} />)}</div>
          </>
        ) : (
          <div class="rv-few">
            <div class="dots" role="img" aria-label={`${n} of ${MIN_RATINGS} ratings`}>{Array.from({ length: MIN_RATINGS }, (_, i) => <span class={i < n ? 'on' : ''} />)}</div>
            <p><strong>{n === 0 ? 'No ratings yet.' : `${n} of ${MIN_RATINGS} ratings so far.`}</strong> Averages appear once {MIN_RATINGS} students have rated {kind === 'course' ? 'this course' : 'this minor'}, so one person can't set the score.</p>
          </div>
        )}
        <div class="rv-cta">
          {!open && <button class="btn" type="button" onClick={start}><I n="plus" />{mine ? 'Update your rating' : `Rate ${kind === 'course' ? 'this course' : 'this minor'}`}</button>}
          {!open && <p class="small muted">Takes a minute. Anonymous by default.</p>}
        </div>
      </div>
      {open && <RateForm kind={kind} target={target} name={name} mine={mine} close={() => setOpen(false)} saved={() => { setOpen(false); load(true); }} />}

      {written.length > 0 && (
        <div class="rv-list">
          <h3 class="h5">{written.length} written {written.length === 1 ? 'review' : 'reviews'}</h3>
          <ol>{written.map((r) => <ReviewItem r={r} s={s} reload={() => load(true)} />)}</ol>
        </div>
      )}
    </div>
  );
}

function ReviewItem({ r, s, reload }: { r: Review; s: ReturnType<typeof useSession>; reload: () => void }) {
  return (
    <li class={`rv-item ${r.hidden ? 'is-hidden' : ''}`}>
      <div class="rv-top">
        <span class={`rec ${r.recommend ? 'yes' : 'no'}`}>{r.recommend ? 'Recommends' : "Doesn't recommend"}</span>
        {r.term && <span class="tag">{r.term}</span>}
        {r.hidden && <span class="tag warn">Hidden from others</span>}
        <span class="rv-sc small">{SCALES.filter((x) => r[x.k as Scale] != null).map((x) => <span>{x.l} <strong>{r[x.k as Scale]}</strong></span>)}</span>
      </div>
      {r.body && <Rich text={r.body} />}
      <div class="rv-f">
        <Who a={r.author} size={26} when={r.created_at} edited={r.updated_at} />
        <div class="acts">
          <Helpful kind="review" id={r.id} score={r.score} voted={r.voted} mine={r.mine} s={s} compact />
          {r.mine ? <Confirm label="Delete" ask="Delete review?" onYes={async () => { try { await rpc('delete_review', { p_id: r.id }); toast('Deleted'); reload(); } catch (e: any) { toast(e.message); } }} /> : <ReportBtn kind="review" id={r.id} s={s} />}
          {!r.mine && s.me && s.me.role !== 'member' && <ModActs kind="review" id={r.id} hidden={r.hidden} reload={reload} />}
        </div>
      </div>
    </li>
  );
}

function RateForm({ kind, target, name, mine, close, saved }: { kind: string; target: string; name: string; mine: any; close: () => void; saved: () => void }) {
  const [v, setV] = useState<Record<Scale, number | null>>({ difficulty: mine?.difficulty ?? null, workload: mine?.workload ?? null, grading: mine?.grading ?? null, usefulness: mine?.usefulness ?? null });
  const [term, setTerm] = useState<string>(mine?.term || '');
  const [rec, setRec] = useState<boolean | null>(mine ? mine.recommend : null);
  const [body, setBody] = useState<string>(mine?.body || '');
  const [anon, setAnon] = useState<boolean>(mine ? mine.anonymous : true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ok = v.difficulty && v.workload && rec !== null;
  const submit = async (e: Event) => {
    e.preventDefault();
    if (!ok) { setErr('Rate difficulty and workload, and say whether you would recommend it.'); return; }
    setBusy(true); setErr('');
    try {
      await rpc('save_review', { p_kind: kind, p_target: target, p_term: term || null, p_difficulty: v.difficulty, p_workload: v.workload,
        p_grading: v.grading, p_usefulness: v.usefulness, p_recommend: rec, p_body: body.trim() || null, p_anonymous: anon });
      toast(mine ? 'Rating updated' : 'Thanks for rating');
      saved();
    } catch (e: any) { setErr(e.message); setBusy(false); }
  };
  return (
    <form class="rate card" onSubmit={submit}>
      <h3 class="h4">{mine ? 'Update your rating' : `Rate ${name}`}</h3>
      <div class="field">
        <label for={`rt-${target}`}>When did you take it?</label>
        <select id={`rt-${target}`} value={term} onChange={(e) => setTerm((e.target as HTMLSelectElement).value)}>
          <option value="">Prefer not to say</option>
          {terms().map((t) => <option value={t}>{t}</option>)}
        </select>
      </div>
      {SCALES.map((x) => (
        <fieldset class="scale">
          <legend>{x.l} {!x.req && <span class="muted">(optional)</span>}</legend>
          <div class="scale-row">
            <span class="small muted" aria-hidden="true">{x.lo}</span>
            <div class="scale-opts">
              {[1, 2, 3, 4, 5].map((i) => (
                <label class={v[x.k] === i ? 'on' : ''}>
                  <input type="radio" name={`${x.k}-${target}`} value={i} checked={v[x.k] === i} onChange={() => setV({ ...v, [x.k]: i })} aria-label={`${i}${i === 1 ? ` (${x.lo})` : i === 5 ? ` (${x.hi})` : ''}`} />
                  <span aria-hidden="true">{i}</span>
                </label>
              ))}
            </div>
            <span class="small muted" aria-hidden="true">{x.hi}</span>
          </div>
        </fieldset>
      ))}
      <fieldset class="scale">
        <legend>Would you recommend it to a junior?</legend>
        <div class="row">
          <label class={`chip ${rec === true ? 'on' : ''}`}><input class="sr-only" type="radio" name={`rec-${target}`} checked={rec === true} onChange={() => setRec(true)} />Yes</label>
          <label class={`chip ${rec === false ? 'on' : ''}`}><input class="sr-only" type="radio" name={`rec-${target}`} checked={rec === false} onChange={() => setRec(false)} />No</label>
        </div>
      </fieldset>
      <Area id={`rb-${target}`} label="A few words for the next batch (optional)" value={body} set={setBody} max={3000} rows={4}
        placeholder="What the evaluation was like, what to prepare, who it suits." />
      <Toggle checked={anon} set={setAnon} label="Post anonymously" hint="On by default for ratings. Your handle shows only if you turn this off." />
      {err && <p class="err-t" role="alert">{err}</p>}
      <div class="row">
        <button class="btn" disabled={busy}>{busy ? 'Saving…' : mine ? 'Save changes' : 'Submit rating'}</button>
        <button class="btn ghost" type="button" onClick={close}>Cancel</button>
      </div>
    </form>
  );
}
