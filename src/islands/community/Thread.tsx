import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, KINDS, type Post, type Reply } from '../../lib/community';
import { link, toast, copy, Badge } from '../util';
import { useSession, Who, KindTag, MinorTag, Rich, Err, Skel, Helpful, ReportBtn, Confirm, Area, Toggle, ModActs, I, Offline, LIVE, AI_ON, qp, openSignIn, courseSlug, type MinorLite } from './ui';
import { PostCard } from './Hub';

type T = { post: Post; replies: Reply[]; can_moderate: boolean };

export default function Thread({ minors }: { minors: MinorLite[] }) {
  if (!LIVE) return <Offline what="Threads are" />;
  const byId = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const s = useSession();
  const id = Number(qp('id'));
  const [t, setT] = useState<T | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [related, setRelated] = useState<Post[]>([]);

  const load = async () => {
    if (!id) { setT(null); return; }
    setErr('');
    try { setT(await rpc<T | null>('get_thread', { p_id: id })); }
    catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (s.ready) load(); }, [s.ready, s.session?.user.id]);
  useEffect(() => {
    if (!t) return;
    document.title = `${t.post.title} · MinorMap`;
    if (t.post.minor_id || t.post.course_code) {
      rpc<Post[]>('related_posts', { p_minor: t.post.minor_id, p_course: t.post.minor_id ? null : t.post.course_code, p_limit: 6 })
        .then((r) => setRelated(r.filter((x) => x.id !== t.post.id).slice(0, 5))).catch(() => {});
    }
  }, [t?.post.id]);

  // The replies arrive after the page does, so go to the linked one (or the list) once they're drawn.
  useEffect(() => {
    if (!t || !location.hash) return;
    const el = document.getElementById(location.hash.slice(1));
    if (!el) return;
    requestAnimationFrame(() => el.scrollIntoView({ block: el.classList.contains('reply') ? 'center' : 'start' }));
    if (el.classList.contains('reply')) el.classList.add('linked');
  }, [!!t]);

  if (err) return <Err msg={err} retry={load} />;
  if (t === undefined) return <Skel n={3} h={140} />;
  if (t === null) return (
    <div class="hub-empty">
      <h1 class="h3">This thread isn't here</h1>
      <p class="muted">It may have been deleted by its author, or hidden while a moderator checks a report.</p>
      <a class="btn" href={link('/community/')}>Back to the community</a>
    </div>
  );

  const p = t.post;
  const m = p.minor_id ? byId.get(p.minor_id) : undefined;
  const accepted = t.replies.find((r) => r.accepted);
  return (
    <div class="thread" style={m ? ({ '--c': m.color } as any) : undefined}>
      <div class="th-main">
        <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href={link('/')}>Home</a></li><li><a href={link('/community/')}>Community</a></li><li><a href={link(`/community/?kind=${p.kind}`)}>{KINDS[p.kind].plural}</a></li></ol></nav>
        <PostView t={t} s={s} m={m} reload={load} />
        <section id="replies" class="replies" aria-labelledby="rep-h">
          <h2 id="rep-h" class="h4">{t.replies.length === 0 ? (p.kind === 'question' ? 'No answers yet' : 'No replies yet') : `${t.replies.length} ${p.kind === 'question' ? (t.replies.length === 1 ? 'answer' : 'answers') : t.replies.length === 1 ? 'reply' : 'replies'}`}</h2>
          {p.kind === 'question' && t.replies.some((r) => !r.mine) && !accepted && p.mine && <p class="note ok small"><span>When an answer solves it, mark it with <strong>This answered it</strong> so the next person finds it first.</span></p>}
          <ol class="rep-list">{t.replies.map((r) => <ReplyView r={r} post={p} s={s} mod={t.can_moderate} reload={load} />)}</ol>
          {p.deleted ? <p class="muted">This thread is closed to new replies.</p> : <Composer post={p} s={s} done={load} />}
        </section>
      </div>
      <aside class="th-side" aria-label="Related">
        {m && (
          <section class="side-card line-card">
            <p class="kicker">About this minor</p>
            <a class="side-minor" href={link(`/minors/${m.id}/`)}><Badge c={m.color} line={m.line} /><strong>{m.name}</strong></a>
            <div class="row"><a class="small" href={link(`/minors/${m.id}/#who`)}>Is it for me?</a><a class="small" href={link(`/plan/fit/#${m.id}`)}>Check my fit</a></div>
          </section>
        )}
        {p.course_code && (
          <section class="side-card">
            <p class="kicker">Course</p>
            <a href={link(`/courses/${courseSlug(p.course_code)}/`)}><code>{p.course_code}</code> ratings, links and more</a>
          </section>
        )}
        {related.length > 0 && (
          <section class="side-card">
            <h2 class="h5">More on {m ? m.name : p.course_code}</h2>
            <ol class="feed mini">{related.map((x) => <PostCard p={x} m={x.minor_id ? byId.get(x.minor_id) : undefined} s={s} />)}</ol>
          </section>
        )}
        {AI_ON && <section class="side-card ai-card">
          <h2 class="h5">Check the handbook</h2>
          <p class="small">The assistant answers from the minors handbook and cites the page.</p>
          <a class="btn small ghost" href={link('/assistant/')}>Ask the assistant</a>
        </section>}
      </aside>
    </div>
  );
}

function PostView({ t, s, m, reload }: { t: T; s: ReturnType<typeof useSession>; m?: MinorLite; reload: () => void }) {
  const p = t.post;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(p.title);
  const [body, setBody] = useState(p.body);
  const [url, setUrl] = useState(p.url || '');
  const [busy, setBusy] = useState(false);
  const save = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try { await rpc('edit_post', { p_id: p.id, p_title: title, p_body: body, p_url: url.trim() || null }); setEditing(false); toast('Saved'); reload(); }
    catch (err: any) { toast(err.message); }
    finally { setBusy(false); }
  };
  const del = async () => {
    try { await rpc('delete_post', { p_id: p.id }); toast('Deleted'); location.href = link('/community/'); }
    catch (err: any) { toast(err.message); }
  };
  if (p.deleted) return (
    <article class="post" aria-labelledby="post-h">
      <div class="pc-tags"><KindTag k={p.kind} />{m && <MinorTag m={m} />}{p.hidden && <span class="tag warn">Hidden from others</span>}</div>
      <h1 id="post-h" class="post-t">{p.title}</h1>
      <p class="muted">The {p.kind} is gone, but what other people wrote underneath is still here.</p>
      {t.can_moderate && <div class="acts"><ModActs kind="post" id={p.id} hidden={p.hidden} reload={reload} /></div>}
    </article>
  );
  return (
    <article class="post" aria-labelledby="post-h">
      <div class="pc-tags">
        <KindTag k={p.kind} />
        {m && <MinorTag m={m} />}
        {p.course_code && <a class="cc" href={link(`/courses/${courseSlug(p.course_code)}/`)}><code>{p.course_code}</code></a>}
        {p.hidden && <span class="tag warn">Hidden from others</span>}
      </div>
      {editing ? (
        <form class="stack edit" onSubmit={save}>
          <div class="field"><label for="e-t">Title</label><input id="e-t" type="text" value={title} minLength={8} maxLength={160} required onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></div>
          <Area id="e-b" label="Details" value={body} set={setBody} max={8000} min={1} rows={10} />
          <div class="field"><label for="e-u">Link <span class="muted">(optional)</span></label><input id="e-u" type="url" placeholder="https://" value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></div>
          <div class="row"><button class="btn small" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button><button class="btn small ghost" type="button" onClick={() => setEditing(false)}>Cancel</button></div>
        </form>
      ) : (
        <>
          <h1 id="post-h" class="post-t">{p.title}</h1>
          {p.hidden && p.mine && <HiddenNote />}
          <Who a={p.author} size={40} when={p.created_at} edited={p.edited_at} />
          <Rich text={p.body} class="post-b" />
          {p.url && (
            <a class="linkcard" href={p.url} target="_blank" rel="nofollow ugc noopener noreferrer">
              <I n="link" /><span><strong>{new URL(p.url).hostname.replace(/^www\./, '')}</strong><span class="small muted">{p.url.replace(/^https:\/\//, '').slice(0, 80)}</span></span><I n="arrow" />
            </a>
          )}
        </>
      )}
      {!editing && (
        <div class="acts">
          <Helpful kind="post" id={p.id} score={p.score} voted={p.voted} mine={p.mine} s={s} />
          <button type="button" class="act" onClick={() => copy(location.href, 'Link copied')}><I n="link" /><span>Share</span></button>
          {p.mine && <button type="button" class="act" onClick={() => setEditing(true)}><I n="edit" /><span>Edit</span></button>}
          {p.mine && <Confirm label="Delete" ask={t.replies.some((r) => !r.mine) ? 'Delete it? Replies stay' : 'Delete for good?'} onYes={del} />}
          {t.can_moderate && !p.mine && <ModActs kind="post" id={p.id} hidden={p.hidden} reload={reload} />}
          {!p.mine && <ReportBtn kind="post" id={p.id} s={s} />}
        </div>
      )}
    </article>
  );
}

function ReplyView({ r, post, s, mod, reload }: { r: Reply; post: Post; s: ReturnType<typeof useSession>; mod: boolean; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [body, setBody] = useState(r.body);
  const [busy, setBusy] = useState(false);
  const act = async (fn: string, args: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try { await rpc(fn, args); toast(ok); reload(); }
    catch (e: any) { toast(e.message); }
    finally { setBusy(false); }
  };
  return (
    <li id={`r${r.id}`} class={`reply ${r.accepted ? 'accepted' : ''} ${r.hidden ? 'is-hidden' : ''}`}>
      {r.accepted && <p class="acc-flag"><I n="check" size={16} />Marked as the answer by the asker</p>}
      <Who a={r.author} op={r.is_op} size={34} when={r.created_at} edited={r.edited_at} />
      {editing ? (
        <form class="stack edit" onSubmit={(e) => { e.preventDefault(); act('edit_reply', { p_id: r.id, p_body: body }, 'Saved').then(() => setEditing(false)); }}>
          <Area id={`er-${r.id}`} label="Your reply" value={body} set={setBody} max={6000} min={1} rows={6} />
          <div class="row"><button class="btn small" disabled={busy}>Save</button><button class="btn small ghost" type="button" onClick={() => setEditing(false)}>Cancel</button></div>
        </form>
      ) : <Rich text={r.body} />}
      {r.hidden && (r.mine ? <HiddenNote /> : <p class="tag warn">Hidden from others</p>)}
      {!editing && (
        <div class="acts">
          <Helpful kind="reply" id={r.id} score={r.score} voted={r.voted} mine={r.mine} s={s} />
          {post.mine && post.kind === 'question' && (
            r.accepted
              ? <button type="button" class="act" disabled={busy} onClick={() => act('accept_reply', { p_post: post.id, p_reply: null }, 'Unmarked')}><I n="check" /><span>Unmark</span></button>
              : <button type="button" class="act accept" disabled={busy} onClick={() => act('accept_reply', { p_post: post.id, p_reply: r.id }, 'Marked as the answer')}><I n="check" /><span>This answered it</span></button>
          )}
          {r.mine && <button type="button" class="act" onClick={() => setEditing(true)}><I n="edit" /><span>Edit</span></button>}
          {r.mine && <Confirm label="Delete" ask="Delete for good?" onYes={() => act('delete_reply', { p_id: r.id }, 'Deleted')} />}
          {mod && !r.mine && <ModActs kind="reply" id={r.id} hidden={r.hidden} reload={reload} />}
          {!r.mine && <ReportBtn kind="reply" id={r.id} s={s} />}
          <button type="button" class="act" onClick={() => copy(`${location.origin}${location.pathname}${location.search}#r${r.id}`, 'Link copied')} aria-label="Copy link to this reply"><I n="link" /></button>
        </div>
      )}
    </li>
  );
}

/** Tells an author that nobody else can see what they wrote, and what they can do about it. */
function HiddenNote() {
  return <div class="note"><div>Only you and the moderators can see this. It was hidden after reports. If you think that's a mistake, <a href={link('/community/me/#appeal')}>ask for another look</a>.</div></div>;
}

function Composer({ post, s, done }: { post: Post; s: ReturnType<typeof useSession>; done: () => void }) {
  const key = `mm:draft:reply:${post.id}`;
  const [body, setBody] = useState(() => { try { return localStorage.getItem(key) || ''; } catch { return ''; } });
  const [anon, setAnon] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { body ? localStorage.setItem(key, body) : localStorage.removeItem(key); } catch {} }, [body]);
  if (!s.ready) return null;
  if (!s.session) return (
    <div class="reply-cta">
      <p><strong>{post.kind === 'question' ? 'Took this minor or course?' : 'Have something to add?'}</strong> Sign in with your BITS account to {post.kind === 'question' ? 'answer' : 'reply'}.</p>
      <button class="btn" type="button" onClick={() => openSignIn(post.kind === 'question' ? 'to answer' : 'to reply')}>Sign in to {post.kind === 'question' ? 'answer' : 'reply'}</button>
    </div>
  );
  const send = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try {
      const id = await rpc<number>('create_reply', { p_post: post.id, p_body: body, p_anonymous: anon });
      setBody(''); toast('Posted');
      await done();
      setTimeout(() => document.getElementById(`r${id}`)?.scrollIntoView({ block: 'center' }), 50);
    } catch (err: any) { toast(err.message); }
    finally { setBusy(false); }
  };
  return (
    <form class="reply-form card" onSubmit={send}>
      <Area id="reply" label={post.kind === 'question' ? 'Your answer' : 'Your reply'} value={body} set={setBody} max={6000} min={1} rows={6} required
        hint={post.kind === 'question' ? 'Say when you took it and what actually happened. Specifics beat opinions.' : undefined}
        placeholder={post.kind === 'question' ? 'e.g. I took it in 2024-25 Sem 1. The midsem was…' : ''} />
      <div class="rf-bar">
        <Toggle checked={anon} set={setAnon} label="Post anonymously" hint="Your handle is hidden on the page. If it's reported, moderators can see who wrote it." />
        <button class="btn" disabled={busy || !body.trim()}>{busy ? 'Posting…' : post.kind === 'question' ? 'Post answer' : 'Post reply'}</button>
      </div>
    </form>
  );
}
