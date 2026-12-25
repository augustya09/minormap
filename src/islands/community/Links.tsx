import { useEffect, useState } from 'preact/hooks';
import { rpc, type Resource } from '../../lib/community';
import { link, toast } from '../util';
import { useSession, Err, Skel, Helpful, ReportBtn, Confirm, ModActs, I, Offline, LIVE, openSignIn } from './ui';

const KIND: Record<string, string> = { notes: 'Notes', pyq: 'Past papers', slides: 'Slides', book: 'Book', video: 'Video', other: 'Other' };

export default function Links({ code }: { code: string }) {
  if (!LIVE) return <Offline what="Shared links are" />;
  const s = useSession();
  const [items, setItems] = useState<Resource[] | null>(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState('notes');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setErr('');
    try { setItems(await rpc<Resource[]>('list_resources', { p_course: code })); } catch (e: any) { setErr(e.message); }
  };
  useEffect(() => { if (s.ready) load(); }, [s.ready, s.session?.user.id]);

  const add = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try { await rpc('add_resource', { p_course: code, p_title: title, p_url: url.trim(), p_kind: kind }); setTitle(''); setUrl(''); setOpen(false); toast('Link added'); load(); }
    catch (err: any) { toast(err.message); }
    finally { setBusy(false); }
  };
  const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

  return (
    <div class="links">
      {err && <Err msg={err} retry={load} />}
      {!items && !err && <Skel n={2} h={56} />}
      {items && items.length === 0 && <p class="muted">No links yet. Shared notes, past papers on StudyDeck, a good playlist: add the first one.</p>}
      {items && items.length > 0 && (
        <ul class="res">
          {items.map((r) => (
            <li class={r.hidden ? 'is-hidden' : ''}>
              <span class="tag">{KIND[r.kind] || r.kind}</span>
              <a class="res-a" href={r.url} target="_blank" rel="nofollow ugc noopener noreferrer"><strong>{r.title}</strong><span class="small muted">{host(r.url)}</span></a>
              <span class="acts">
                <Helpful kind="resource" id={r.id} score={r.score} voted={r.voted} mine={r.mine} s={s} compact />
                {r.mine ? <Confirm label="Remove" ask="Remove link?" onYes={async () => { try { await rpc('delete_resource', { p_id: r.id }); load(); } catch (e: any) { toast(e.message); } }} /> : <ReportBtn kind="resource" id={r.id} s={s} />}
                {!r.mine && s.me && s.me.role !== 'member' && <ModActs kind="resource" id={r.id} hidden={r.hidden} reload={load} />}
              </span>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form class="res-form card" onSubmit={add}>
          <div class="field"><label for={`rl-u-${code}`}>Link</label><input id={`rl-u-${code}`} type="url" required placeholder="https://" value={url} onInput={(e) => setUrl((e.target as HTMLInputElement).value)} /></div>
          <div class="field"><label for={`rl-t-${code}`}>What is it?</label><input id={`rl-t-${code}`} type="text" required minLength={3} maxLength={120} placeholder="e.g. Handwritten notes, 2024 midsem" value={title} onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></div>
          <div class="field"><label for={`rl-k-${code}`}>Type</label>
            <select id={`rl-k-${code}`} value={kind} onChange={(e) => setKind((e.target as HTMLSelectElement).value)}>{Object.entries(KIND).map(([k, l]) => <option value={k}>{l}</option>)}</select></div>
          <p class="small muted">Link to things anyone at BITS can open. Don't share paid or copyrighted books, or files someone shared with you privately.</p>
          <div class="row"><button class="btn small" disabled={busy}>{busy ? 'Adding…' : 'Add link'}</button><button class="btn small ghost" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
      ) : (
        <button class="btn small ghost" type="button" onClick={() => (s.session ? setOpen(true) : openSignIn('to share a link'))}><I n="plus" />Share a link</button>
      )}
      <p class="small muted">We link to material rather than copy it. Links you want to keep just for yourself go in <a href={link(`/courses/${code.toLowerCase().replace(/\s+/g, '-')}/#mine`)}>My links</a>.</p>
    </div>
  );
}
