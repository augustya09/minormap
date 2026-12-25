import { useEffect, useMemo, useState } from 'preact/hooks';
import { rpc, type Post } from '../../lib/community';
import { link } from '../util';
import { useSession, Err, Skel, I, Offline, LIVE, type MinorLite } from './ui';
import { PostCard } from './Hub';

/** Threads about one minor or course, with a way to ask a new one. */
export default function Related({ minor, course, name, minors }: { minor?: string; course?: string; name: string; minors: MinorLite[] }) {
  if (!LIVE) return <Offline what="Questions from students are" />;
  const byId = useMemo(() => new Map(minors.map((m) => [m.id, m])), [minors]);
  const s = useSession();
  const [items, setItems] = useState<Post[] | null>(null);
  const [err, setErr] = useState('');
  const load = () => {
    setErr('');
    rpc<Post[]>('related_posts', { p_minor: minor || null, p_course: course || null, p_limit: 5 }).then(setItems).catch((e) => setErr(e.message));
  };
  useEffect(() => { if (s.ready) load(); }, [s.ready]);
  const ask = link(`/community/new/?kind=question${minor ? `&minor=${minor}` : ''}${course ? `&course=${encodeURIComponent(course)}` : ''}`);
  const all = link(`/community/?${minor ? `minor=${minor}` : `q=${encodeURIComponent(course || '')}`}`);
  return (
    <div class="related">
      {err ? <Err msg={err} retry={load} /> : !items ? <Skel n={2} h={100} /> : items.length === 0 ? (
        <div class="rel-empty">
          <p><strong>No questions about {name} yet.</strong> Ask one, and seniors who took it can answer.</p>
        </div>
      ) : (
        <ol class="feed">{items.map((p) => <PostCard p={p} m={p.minor_id ? byId.get(p.minor_id) : undefined} s={s} />)}</ol>
      )}
      <div class="row">
        <a class="btn small" href={ask}><I n="plus" />Ask about {name}</a>
        {items && items.length > 0 && <a class="btn small ghost" href={all}>See all</a>}
      </div>
    </div>
  );
}
