import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { rpc, KINDS, type Kind, type Post } from '../../lib/community';
import { link } from '../util';
import { useSession, Who, KindTag, MinorTag, Err, Skel, Helpful, I, Offline, LIVE, AI_ON, openSignIn, useSignInOpen, type MinorLite } from './ui';

type Info = { members: number; posts: number; questions: number; answered: number; replies: number; reviews: number; resources: number };
type Leader = { handle: string; role: string; batch: number | null; degree: string | null; points: number; answers: number; accepted: number };
const TABS: [Kind | '', string][] = [['', 'Everything'], ['question', 'Ask a senior'], ['discussion', 'Discussions'], ['showcase', 'Showcase'], ['story', 'Stories']];
const SORTS: [string, string][] = [['active', 'Active'], ['new', 'Newest'], ['top', 'Most helpful'], ['unanswered', 'Unanswered']];
const PAGE = 20;

export default function Hub({ minors }: { minors: MinorLite[] }) {
  if (!LIVE) return <Offline what="Questions, reviews and stories are" />;
  const byId = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const s = useSession();
  const init = new URLSearchParams(location.search);
  const [kind, setKind] = useState<Kind | ''>((init.get('kind') as Kind) || '');
  const [minor, setMinor] = useState(init.get('minor') || '');
  const [sort, setSort] = useState(init.get('sort') || 'active');
  const [q, setQ] = useState(init.get('q') || '');
  const [typed, setTyped] = useState(q);
  const [items, setItems] = useState<Post[] | null>(null);
  const [total, setTotal] = useState(0);
  const [err, setErr] = useState('');
  const [more, setMore] = useState(false);
  const [info, setInfo] = useState<Info | null | 'error'>(null);
  const [leaders, setLeaders] = useState<Leader[] | null | 'error'>(null);
  const open = useSignInOpen();
  const turn = useRef(0); // counts requests, so a slow old answer can't replace a newer one
  // The first posts wait for the sign-in answer, so its notice arrives with them instead of pushing them down.
  const first = useRef(false);
  if (open !== undefined && (items || err)) first.current = true;
  const list = first.current ? items : null;

  // Keep the address bar in step so a filtered view can be shared.
  useEffect(() => {
    const u = new URLSearchParams();
    if (kind) u.set('kind', kind);
    if (minor) u.set('minor', minor);
    if (sort !== 'active') u.set('sort', sort);
    if (q) u.set('q', q);
    const qs = u.toString();
    history.replaceState(null, '', location.pathname + (qs ? `?${qs}` : ''));
  }, [kind, minor, sort, q]);

  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 350); return () => clearTimeout(t); }, [typed]);

  const args = (offset: number) => ({ p_kind: kind || null, p_minor: minor || null, p_q: q || null, p_sort: q && sort === 'active' ? 'relevance' : sort, p_limit: PAGE, p_offset: offset });
  const load = async () => {
    const mine = ++turn.current;
    setErr(''); setItems(null); setMore(false);
    try { const r = await rpc<{ items: Post[]; total: number }>('list_posts', args(0)); if (mine === turn.current) { setItems(r.items); setTotal(r.total); } }
    catch (e: any) { if (mine === turn.current) setErr(e.message); }
  };
  // Wait until we know who is asking, so the list loads once and with the right marks on it.
  useEffect(() => { if (s.ready) load(); }, [kind, minor, sort, q, s.ready, s.me?.id]);
  useEffect(() => {
    rpc<Info>('community_info').then(setInfo).catch(() => setInfo('error'));
    rpc<Leader[]>('leaderboard', { p_days: 30, p_limit: 5 }).then(setLeaders).catch(() => setLeaders('error'));
  }, []);
  const loadMore = async () => {
    if (!items) return;
    const mine = turn.current;
    setMore(true); setErr('');
    try {
      const r = await rpc<{ items: Post[]; total: number }>('list_posts', args(items.length));
      if (mine !== turn.current) return;
      const seen = new Set(items.map((p) => p.id));
      setItems([...items, ...r.items.filter((p) => !seen.has(p.id))]); setTotal(r.total);
    } catch (e: any) { if (mine === turn.current) setErr(e.message); }
    finally { if (mine === turn.current) setMore(false); }
  };
  const newHref = link(`/community/new/?kind=${kind || 'question'}${minor ? `&minor=${minor}` : ''}`);
  const compose = (e: MouseEvent) => { if (s.ready && !s.signedIn) { e.preventDefault(); openSignIn(`to ${(KINDS[kind || 'question'].verb).toLowerCase()}`); } };

  return (
    <div class="hub">
      <div class="hub-top">
        <div class="tabs-seg" role="tablist" aria-label="What to show">
          {TABS.map(([k, l]) => (
            <button role="tab" type="button" aria-selected={kind === k} class={kind === k ? 'on' : ''} onClick={() => { setKind(k); if (k !== 'question' && sort === 'unanswered') setSort('active'); }}>{l}</button>
          ))}
        </div>
        <a class="btn ask" href={newHref} onClick={compose}><I n="plus" />{KINDS[kind || 'question'].verb}</a>
      </div>
      <div class="hub-main">
        <div class="hub-bar">
          <label class="hub-q">
            <span class="sr-only">Search posts</span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" aria-hidden="true"><path d="M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5L20 20" /></svg>
            <input type="search" placeholder="Search questions and posts" value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
          </label>
          <label class="hub-m">
            <span class="sr-only">Minor</span>
            <select value={minor} onChange={(e) => setMinor((e.target as HTMLSelectElement).value)}>
              <option value="">All minors</option>
              {minors.map((m) => <option value={m.id}>{m.name}</option>)}
            </select>
          </label>
        </div>
        <div class="row sorts" role="group" aria-label="Sort">
          {SORTS.filter(([k]) => k !== 'unanswered' || kind === 'question' || kind === '').map(([k, l]) => (
            <button type="button" class="chip" aria-pressed={sort === k} onClick={() => setSort(k)}>{k === 'active' && q ? 'Best match' : l}</button>
          ))}
          <span class="muted small hub-n" aria-live="polite">{list ? `${total.toLocaleString('en-IN')} ${total === 1 ? 'post' : 'posts'}` : ''}</span>
        </div>

        {open === false && first.current && <div class="note hub-note"><div><strong>Posting isn't open yet.</strong> We still have to switch on sign-in with BITS Pilani Google accounts. You can read everything until then.</div></div>}
        {err && <Err msg={err} retry={items ? loadMore : load} />}
        {!list && !err && <Skel n={4} h={120} />}
        {list && list.length === 0 && (
          <div class="hub-empty">
            <h2>{q ? `Nothing matches “${q}”` : minor ? `No ${kind ? KINDS[kind].plural.toLowerCase() : 'posts'} about ${byId.get(minor)?.name} yet` : 'Nothing here yet'}</h2>
            <p class="muted">{q ? 'Try fewer words, or ask it as a new question: someone who took the minor may know.' : 'Be the first. A good question now saves the next batch a week of asking around.'}</p>
            <a class="btn" href={newHref} onClick={compose}><I n="plus" />{KINDS[kind || 'question'].verb}</a>
          </div>
        )}
        {list && list.length > 0 && <h2 class="sr-only">Posts</h2>}
        {list && list.length > 0 && (
          <ol class="feed">
            {list.map((p) => <PostCard p={p} m={p.minor_id ? byId.get(p.minor_id) : undefined} s={s} />)}
          </ol>
        )}
        {list && list.length < total && (
          <div class="more"><button class="btn ghost" type="button" onClick={loadMore} disabled={more}>{more ? 'Loading…' : `Show more (${total - list.length} left)`}</button></div>
        )}
      </div>

      <aside class="hub-side" aria-label="About the community">
        {/* The cards arrive together: one that came late, or turned out empty, would move the ones below it. */}
        {!info || !leaders ? <Skel n={1} h={420} /> : <>
        {info !== 'error' && (info.members > 0 || info.posts > 0) && <section class="side-card">
          <h2 class="h5">In numbers</h2>
          <dl class="nums">
            <div><dt>Members</dt><dd>{info.members}</dd></div>
            <div><dt>Questions</dt><dd>{info.questions}</dd></div>
            <div><dt>Answered</dt><dd>{info.questions ? `${Math.round((info.answered / info.questions) * 100)}%` : '—'}</dd></div>
            <div><dt>Reviews</dt><dd>{info.reviews}</dd></div>
          </dl>
        </section>}
        <section class="side-card">
          <div class="side-h"><h2 class="h5">Most helpful this month</h2><a class="small" href={link('/community/leaderboard/')}>All</a></div>
          {leaders === 'error' ? <p class="small muted">Couldn't load this just now.</p> : leaders.length === 0 ? (
            <p class="small muted">Nobody yet. Answer a question and you'll be the first name here.</p>
          ) : (
            <ol class="mini-lb">
              {leaders.map((l, i) => (
                <li><span class="rk">{i + 1}</span><Who a={{ handle: l.handle, role: l.role as any, batch: l.batch, degree: l.degree as any }} size={34} /><span class="pts">{l.points}</span></li>
              ))}
            </ol>
          )}
        </section>
        <section class="side-card">
          <h2 class="h5">House rules</h2>
          <ul class="rules small">
            <li>Answer from your own experience, and say which semester it was.</li>
            <li>Link to notes; don't upload other people's files.</li>
            <li>No names of faculty in complaints. Talk about the course.</li>
          </ul>
          <a class="small" href={link('/community/guidelines/')}>Read the guidelines</a>
        </section>
        {AI_ON && <section class="side-card ai-card">
          <h2 class="h5">Need an answer now?</h2>
          <p class="small">Ask the handbook assistant. It answers from the minors handbook and shows the page it used.</p>
          <a class="btn small ghost" href={link('/assistant/')}>Ask the assistant</a>
        </section>}
        </>}
      </aside>
    </div>
  );
}

export function PostCard({ p, m, s }: { p: Post; m?: MinorLite; s: ReturnType<typeof useSession> }) {
  const href = link(`/community/thread/?id=${p.id}`);
  const answered = p.kind === 'question' && p.accepted_reply_id;
  return (
    <li class={`pc ${answered ? 'answered' : ''} ${p.hidden ? 'is-hidden' : ''}`} style={m ? ({ '--c': m.color } as any) : undefined}>
      <div class="pc-tags">
        <KindTag k={p.kind} />
        {m && <MinorTag m={m} />}
        {p.course_code && <a class="cc" href={link(`/courses/${p.course_code.toLowerCase().replace(/\s+/g, '-')}/`)}><code>{p.course_code}</code></a>}
        {p.hidden && <span class="lbl warn">Hidden</span>}
      </div>
      <h3 class="pc-t"><a href={href}>{p.title}</a></h3>
      <p class="pc-b">{p.body.replace(/\s+/g, ' ')}</p>
      <div class="pc-f">
        <Who a={p.author} size={34} when={p.created_at} />
        <span class="pc-stats">
          {answered ? <span class="ans" title="The asker marked an answer"><I n="check" size={16} />Answered</span> : null}
          <a class="act" href={`${href}#replies`} aria-label={`${p.reply_count} ${p.reply_count === 1 ? 'reply' : 'replies'}`}><I n="chat" /><span>{p.reply_count}</span></a>
          <Helpful kind="post" id={p.id} score={p.score} voted={p.voted} mine={p.mine} s={s} compact />
        </span>
      </div>
    </li>
  );
}
