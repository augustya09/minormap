import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, signOut, refreshMe, batchLabel, ago, DEGREE, type Post, type Me as MeT } from '../../lib/community';
import { link, toast } from '../util';
import { useSession, Gate, Who, Avatar, Err, Skel, Toggle, Confirm, I, Offline, LIVE, qp, type MinorLite } from './ui';
import { PostCard } from './Hub';

type Profile = { handle: string; role: string; branch: string | null; bio: string | null; batch: number | null; degree: string | null; joined: string; banned: boolean; points: number; answers: number; accepted: number; replies: { id: number; post_id: number; title: string; body: string; score: number; accepted: boolean; created_at: string }[] };
type Leader = { handle: string; role: string; batch: number | null; degree: string | null; points: number; answers: number; accepted: number };

export function Profile({ minors }: { minors: MinorLite[] }) {
  if (!LIVE) return <Offline what="Profiles are" />;
  const byId = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const s = useSession();
  const h = qp('h') || '';
  const [p, setP] = useState<Profile | null | undefined>(undefined);
  const [posts, setPosts] = useState<Post[]>([]);
  const [err, setErr] = useState('');
  const load = async () => {
    setErr('');
    try {
      const [pr, ps] = await Promise.all([rpc<Profile | null>('get_profile', { p_handle: h }), rpc<{ items: Post[] }>('list_posts', { p_author: h, p_sort: 'new', p_limit: 20 })]);
      setP(pr); setPosts(ps.items);
      if (pr) document.title = `${pr.handle} · MinorMap`;
    } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (s.ready) load(); }, [s.ready]);
  if (err) return <Err msg={err} retry={load} />;
  if (p === undefined) return <Skel n={3} />;
  if (!p) return <div class="hub-empty"><h1 class="h3">No one called “{h}”</h1><p class="muted">Handles can change. Try the leaderboard.</p><a class="btn" href={link('/community/leaderboard/')}>Leaderboard</a></div>;
  const a = { handle: p.handle, role: p.role as any, batch: p.batch, degree: p.degree as any };
  const own = s.me?.handle.toLowerCase() === p.handle.toLowerCase();
  return (
    <div class="profile">
      <header class="pf-head">
        <Avatar a={a} size={88} />
        <div>
          <h1 class="pf-h">{p.handle} {p.role !== 'member' && <span class="tag mod"><I n="shield" size={14} />{p.role === 'admin' ? 'Admin' : 'Moderator'}</span>}</h1>
          <p class="muted">{[p.batch && `${p.degree ? DEGREE[p.degree] + ' ' : ''}batch of ${p.batch}`, p.branch, `joined ${new Date(p.joined).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}`].filter(Boolean).join(' · ')}</p>
          {p.bio && <p class="pf-bio">{p.bio}</p>}
          {p.banned && <p class="tag warn">Suspended</p>}
          {own && <a class="btn small ghost" href={link('/community/me/#profile')}><I n="edit" />Edit profile</a>}
        </div>
      </header>
      <dl class="pf-stats">
        <div><dt>Helpful points</dt><dd>{p.points}</dd></div>
        <div><dt>Answers</dt><dd>{p.answers}</dd></div>
        <div><dt>Marked as the answer</dt><dd>{p.accepted}</dd></div>
      </dl>
      <div class="pf-cols">
        <section>
          <h2 class="h4">Recent answers and replies</h2>
          {p.replies.length === 0 ? <p class="muted">None yet, or all posted anonymously.</p> : (
            <ul class="pf-rep">
              {p.replies.map((r) => (
                <li><a href={link(`/community/thread/?id=${r.post_id}#r${r.id}`)}><strong>{r.title}</strong></a>
                  <p class="small">{r.body}</p>
                  <p class="small muted">{ago(r.created_at)} · {r.score} helpful{r.accepted && <span class="ans"> · <I n="check" size={14} />marked as the answer</span>}</p></li>
              ))}
            </ul>
          )}
        </section>
        <section>
          <h2 class="h4">Posts</h2>
          {posts.length === 0 ? <p class="muted">No posts under this handle.</p> : <ol class="feed">{posts.map((x) => <PostCard p={x} m={x.minor_id ? byId.get(x.minor_id) : undefined} s={s} />)}</ol>}
        </section>
      </div>
    </div>
  );
}

const PERIODS: [number | null, string][] = [[7, 'This week'], [30, 'This month'], [365, 'This year'], [null, 'All time']];
export function Leaders() {
  if (!LIVE) return <Offline what="The leaderboard is" />;
  const [days, setDays] = useState<number | null>(30);
  const [rows, setRows] = useState<Leader[] | null>(null);
  const [err, setErr] = useState('');
  const load = async () => { setErr(''); setRows(null); try { setRows(await rpc<Leader[]>('leaderboard', { p_days: days, p_limit: 50 })); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { load(); }, [days]);
  return (
    <div class="lb">
      <div class="row" role="group" aria-label="Period">{PERIODS.map(([d, l]) => <button type="button" class="chip" aria-pressed={days === d} onClick={() => setDays(d)}>{l}</button>)}</div>
      {err && <Err msg={err} retry={load} />}
      {!rows && !err && <Skel n={5} h={56} />}
      {rows && rows.length === 0 && <p class="muted lb-empty">Nobody has earned points in this period yet. Answer a question to be first.</p>}
      {rows && rows.length > 0 && (
        <>
          <ol class="podium" aria-label="Top three">
            {rows.slice(0, 3).map((r, i) => (
              <li class={`pd pd-${i + 1}`}>
                <span class="pd-rank" aria-hidden="true">{i + 1}</span>
                <Avatar a={{ handle: r.handle, role: r.role as any, batch: r.batch, degree: r.degree as any }} size={i === 0 ? 72 : 56} />
                <a href={link(`/community/u/?h=${encodeURIComponent(r.handle)}`)} class="pd-n">{r.handle}</a>
                <span class="pd-p"><strong>{r.points}</strong> points</span>
                <span class="small muted">{r.answers} answers · {r.accepted} marked</span>
              </li>
            ))}
          </ol>
          {rows.length > 3 && (
            <table class="lb-t stack-t">
              <thead><tr><th>#</th><th>Member</th><th>Points</th><th>Answers</th><th>Marked as answer</th></tr></thead>
              <tbody>{rows.slice(3).map((r, i) => (
                <tr><td data-l="Rank">{i + 4}</td><td data-l="Member"><Who a={{ handle: r.handle, role: r.role as any, batch: r.batch, degree: r.degree as any }} size={28} /></td><td data-l="Points"><strong>{r.points}</strong></td><td data-l="Answers">{r.answers}</td><td data-l="Marked">{r.accepted}</td></tr>
              ))}</tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}

export function Me({ minors }: { minors: MinorLite[] }) {
  if (!LIVE) return <Offline what="Accounts are" />;
  const byId = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const s = useSession();
  return (
    <Gate s={s} why="to see your activity">
      {s.me && <MeInner me={s.me} s={s} byId={byId} />}
    </Gate>
  );
}
function MeInner({ me, s, byId }: { me: MeT; s: ReturnType<typeof useSession>; byId: Map<string, MinorLite> }) {
  const [act, setAct] = useState<any>(null);
  const [handle, setHandle] = useState(me.handle);
  const [branch, setBranch] = useState(me.branch || '');
  const [bio, setBio] = useState(me.bio || '');
  const [showBatch, setShowBatch] = useState(me.show_batch);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirmText, setConfirmText] = useState('');
  useEffect(() => { rpc('my_activity').then(setAct).catch((e) => setErr(e.message)); }, []);
  const save = async (e: Event) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await rpc('update_me', { p_handle: handle.trim(), p_branch: branch, p_bio: bio, p_show_batch: showBatch }); await refreshMe(); toast('Profile saved'); }
    catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };
  const a = { handle: me.handle, role: me.role, batch: me.show_batch ? me.batch : null, degree: me.show_batch ? (me.degree as any) : null };
  return (
    <div class="me">
      <header class="pf-head">
        <Avatar a={a} size={72} />
        <div>
          <h1 class="pf-h">Hi, {me.handle}</h1>
          <p class="muted">Signed in as {me.email}. Only you see this address.</p>
          <div class="row">
            <a class="btn small ghost" href={link(`/community/u/?h=${encodeURIComponent(me.handle)}`)}>View public profile</a>
            {me.role !== 'member' && <a class="btn small ghost" href={link('/community/mod/')}><I n="shield" />Moderation</a>}
            <button class="btn small ghost" type="button" onClick={async () => { await signOut(); location.href = link('/community/'); }}>Sign out</button>
          </div>
        </div>
      </header>
      {me.banned && <div class="note err"><div>Your account is suspended. You can read, but not post or rate.</div></div>}
      {err && <Err msg={err} />}

      <section class="me-sec" aria-labelledby="act-h">
        <h2 id="act-h" class="h4">Replies to your posts</h2>
        {!act ? <Skel n={2} h={60} /> : act.replies_to_me.length === 0 ? <p class="muted">No replies yet.</p> : (
          <ul class="pf-rep">{act.replies_to_me.map((r: any) => (
            <li><a href={link(`/community/thread/?id=${r.post_id}#r${r.id}`)}><strong>{r.title}</strong></a><p class="small">{r.body}</p><p class="small muted">{r.author ? r.author.handle : 'Anonymous student'} · {ago(r.created_at)}</p></li>
          ))}</ul>
        )}
        <h2 class="h4">Your posts</h2>
        {!act ? <Skel n={2} /> : act.posts.length === 0 ? <p class="muted">You haven't posted yet. <a href={link('/community/new/')}>Ask a question</a></p> : <ol class="feed">{act.posts.map((p: Post) => <PostCard p={p} m={p.minor_id ? byId.get(p.minor_id) : undefined} s={s} />)}</ol>}
        {act && act.reviews.length > 0 && (<>
          <h2 class="h4">Your ratings</h2>
          <ul class="pills">{act.reviews.map((r: any) => <li><a href={link(r.kind === 'course' ? `/courses/${r.target.toLowerCase().replace(/\s+/g, '-')}/#reviews` : `/minors/${r.target}/#reviews`)}>{r.kind === 'minor' ? byId.get(r.target)?.name || r.target : r.target}</a> {r.recommend ? '👍' : '👎'}</li>)}</ul>
        </>)}
        {act && act.resources.length > 0 && (<>
          <h2 class="h4">Links you shared</h2>
          <ul>{act.resources.map((r: any) => <li><a href={r.url} rel="noopener" target="_blank">{r.title}</a> <span class="muted small">on <a href={link(`/courses/${r.course.toLowerCase().replace(/\s+/g, '-')}/`)}>{r.course}</a></span></li>)}</ul>
        </>)}
      </section>

      <section class="me-sec" id="profile" aria-labelledby="pf-h2">
        <h2 id="pf-h2" class="h4">Your profile</h2>
        <form class="stack pf-form" onSubmit={save}>
          <div class="field"><label for="m-h">Handle</label>
            <input id="m-h" type="text" value={handle} required minLength={3} maxLength={24} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,23}" aria-describedby="m-h-h" onInput={(e) => setHandle((e.target as HTMLInputElement).value)} />
            <p id="m-h-h" class="small muted">3 to 24 letters, digits, - or _. This is the only name anyone sees. Avoid your real name if you'd rather stay private.</p></div>
          <div class="field"><label for="m-b">Branch <span class="muted">(optional)</span></label><input id="m-b" type="text" maxLength={40} placeholder="e.g. ECE" value={branch} onInput={(e) => setBranch((e.target as HTMLInputElement).value)} /></div>
          <div class="field"><label for="m-bio">About you <span class="muted">(optional)</span></label><textarea id="m-bio" rows={3} maxLength={280} placeholder="Which minor you took, what you can help with." value={bio} onInput={(e) => setBio((e.target as HTMLTextAreaElement).value)} /></div>
          <Toggle checked={showBatch} set={setShowBatch} label={`Show my batch${me.batch ? ` (${batchLabel({ handle: '', role: 'member', batch: me.batch, degree: me.degree as any })})` : ''}`} hint="Juniors trust answers more when they can see how recent they are. We read it from your ID-style email; nothing else from it is shown." />
          <div class="row"><button class="btn" disabled={busy}>{busy ? 'Saving…' : 'Save profile'}</button></div>
        </form>
      </section>

      <section class="me-sec danger-zone" aria-labelledby="del-h">
        <h2 id="del-h" class="h4">Delete your account</h2>
        <p>This removes your profile and everything you wrote: posts, answers, ratings and links, including anonymous ones. Threads you started disappear with their replies. It can't be undone.</p>
        <div class="field"><label for="del-c">Type your handle to confirm</label><input id="del-c" type="text" value={confirmText} autocomplete="off" onInput={(e) => setConfirmText((e.target as HTMLInputElement).value)} /></div>
        {confirmText === me.handle && <Confirm label="Delete my account" ask="Delete everything now" onYes={async () => { try { await rpc('delete_me'); await signOut(); location.href = link('/community/?deleted=1'); } catch (e: any) { toast(e.message); } }} />}
      </section>
    </div>
  );
}

type QueueItem = { kind: string; id: number; count: number; reasons: string[]; notes: string[] | null; last_at: string; item: any };
export function Mod() {
  if (!LIVE) return <Offline what="Moderation is" />;
  const s = useSession();
  const [q, setQ] = useState<QueueItem[] | null>(null);
  const [err, setErr] = useState('');
  const [ban, setBan] = useState('');
  const [role, setRole] = useState({ h: '', r: 'mod' });
  const load = async () => { setErr(''); try { setQ(await rpc<QueueItem[]>('mod_queue')); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { if (s.me && s.me.role !== 'member') load(); }, [s.me?.role]);
  const run = async (fn: string, args: Record<string, unknown>, ok: string) => { try { await rpc(fn, args); toast(ok); load(); } catch (e: any) { toast(e.message); } };
  return (
    <Gate s={s} why="to moderate">
      {s.me?.role === 'member' ? <Err msg="This page is for moderators." /> : (
        <div class="mod-page">
          <section>
            <div class="section-head"><h2 class="h4">Reports waiting ({q?.length ?? '…'})</h2><button class="btn small ghost" type="button" onClick={load}>Refresh</button></div>
            {err && <Err msg={err} retry={load} />}
            {!q && !err && <Skel n={2} />}
            {q && q.length === 0 && <p class="muted">Nothing to review. 🎉</p>}
            {q && q.length > 0 && (
              <ol class="mq-list">{q.map((x) => (
                <li class="card">
                  <p class="row"><span class="tag">{x.kind}</span><strong>{x.count} {x.count === 1 ? 'report' : 'reports'}</strong><span class="small muted">{x.reasons.join(', ')} · {ago(x.last_at)}</span>{x.item?.hidden && <span class="tag warn">Hidden</span>}</p>
                  {x.item ? (<>
                    {x.item.title && <p><strong>{x.item.title}</strong></p>}
                    <p class="mq-body small">{String(x.item.body || '').slice(0, 600)}</p>
                    <p class="small muted">By {x.item.author}{x.item.thread && <> · <a href={link(`/community/thread/?id=${x.item.thread}`)}>Open thread</a></>}{x.item.target && <> · on {x.item.target}</>}</p>
                  </>) : <p class="muted small">Already deleted.</p>}
                  {x.notes && x.notes.length > 0 && <ul class="small">{x.notes.map((n) => <li>“{n}”</li>)}</ul>}
                  <div class="row">
                    {x.item && <button class="btn small" type="button" onClick={() => run('mod_set_hidden', { p_kind: x.kind, p_id: x.id, p_hidden: true }, 'Hidden')}>Hide it</button>}
                    {x.item && <button class="btn small ghost" type="button" onClick={() => run('mod_set_hidden', { p_kind: x.kind, p_id: x.id, p_hidden: false }, 'Kept visible')}>Keep it visible</button>}
                    <button class="btn small ghost" type="button" onClick={() => run('mod_dismiss', { p_kind: x.kind, p_id: x.id }, 'Dismissed')}>Dismiss reports</button>
                  </div>
                </li>
              ))}</ol>
            )}
          </section>
          <section class="grid" style={{ '--min': '280px' } as any}>
            <form class="card stack" onSubmit={(e) => { e.preventDefault(); run('mod_ban', { p_handle: ban, p_banned: true }, `${ban} suspended`); }}>
              <h2 class="h5">Suspend a member</h2>
              <p class="small muted">They can still read and delete their account, but can't post, edit, rate or vote.</p>
              <div class="field"><label for="ban-h">Handle</label><input id="ban-h" type="text" required value={ban} onInput={(e) => setBan((e.target as HTMLInputElement).value)} /></div>
              <div class="row"><button class="btn small">Suspend</button><button class="btn small ghost" type="button" onClick={() => ban && run('mod_ban', { p_handle: ban, p_banned: false }, `${ban} restored`)}>Lift suspension</button></div>
            </form>
            {s.me?.role === 'admin' && (
              <form class="card stack" onSubmit={(e) => { e.preventDefault(); run('admin_set_role', { p_handle: role.h, p_role: role.r }, 'Role updated'); }}>
                <h2 class="h5">Set a role</h2>
                <div class="field"><label for="ro-h">Handle</label><input id="ro-h" type="text" required value={role.h} onInput={(e) => setRole({ ...role, h: (e.target as HTMLInputElement).value })} /></div>
                <div class="field"><label for="ro-r">Role</label><select id="ro-r" value={role.r} onChange={(e) => setRole({ ...role, r: (e.target as HTMLSelectElement).value })}><option value="member">Member</option><option value="mod">Moderator</option><option value="admin">Admin</option></select></div>
                <button class="btn small">Save role</button>
              </form>
            )}
          </section>
        </div>
      )}
    </Gate>
  );
}
