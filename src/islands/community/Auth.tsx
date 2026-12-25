import { useEffect, useState } from 'preact/hooks';
import { sb } from '../../lib/community';
import { DOMAIN } from '../../lib/config';
import { link } from '../util';
import { useSession, SignInCard, Skel, Offline, LIVE, qp } from './ui';

const nextPath = () => {
  let n = qp('next');
  try { n ||= sessionStorage.getItem('mm:next'); } catch {}
  // Only ever return to a page on this site.
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/community/';
};

export function SignIn() {
  if (!LIVE) return <Offline what="Accounts are" />;
  const s = useSession();
  const next = nextPath();
  if (!s.ready) return <Skel n={1} h={240} />;
  if (s.me) return (
    <div class="card si-inline">
      <h1 class="si-h">You're signed in as {s.me.handle}</h1>
      <div class="row"><a class="btn" href={link(next)}>Carry on</a><a class="btn ghost" href={link('/community/me/')}>Your account</a></div>
    </div>
  );
  return <div class="card si-inline"><SignInCard why="to MinorMap" next={next} level={1} /></div>;
}

/** Google sends people back here. The Supabase client swaps the code for a session on its own. */
export function Callback() {
  const [msg, setMsg] = useState<{ t: string; d?: string } | null>(null);
  useEffect(() => {
    const u = new URL(location.href);
    const hashP = new URLSearchParams(location.hash.slice(1));
    const e = u.searchParams.get('error_description') || hashP.get('error_description') || u.searchParams.get('error');
    if (e) {
      const domain = /database error|saving new user|MM_DOMAIN|MM_PROVIDER|not allowed/i.test(e);
      setMsg(domain
        ? { t: `MinorMap is only for BITS Pilani accounts`, d: `Sign in with your @${DOMAIN} Google account. If that's what you used, try again in a minute.` }
        : { t: "Sign-in didn't finish", d: e.replace(/\+/g, ' ') });
      return;
    }
    let done = false;
    const go = () => { if (done) return; done = true; try { sessionStorage.removeItem('mm:next'); } catch {} location.replace(link(nextPath())); };
    const c = sb();
    c.auth.getSession().then(({ data, error }) => {
      if (data.session) go();
      else if (error) setMsg({ t: "Sign-in didn't finish", d: error.message });
    });
    const { data: sub } = c.auth.onAuthStateChange((ev, session) => { if (session && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) go(); });
    const t = setTimeout(() => { if (!done) setMsg({ t: 'This is taking a while', d: 'The sign-in link may have expired. Start again from the sign-in page.' }); }, 12000);
    return () => { sub.subscription.unsubscribe(); clearTimeout(t); };
  }, []);
  if (!LIVE) return <Offline what="Accounts are" />;
  if (!msg) return <div class="cb" role="status"><span class="tl-bar" aria-hidden="true" /><h1 class="cb-h">Signing you in…</h1></div>;
  return (
    <div class="card si-inline">
      <h1 class="si-h">{msg.t}</h1>
      {msg.d && <p class="muted">{msg.d}</p>}
      <div class="row"><a class="btn" href={link('/community/signin/')}>Try again</a><a class="btn ghost" href={link('/community/')}>Back to the community</a></div>
    </div>
  );
}
