import { DOMAIN } from '../../lib/config';
import { link } from '../util';
import { useSession, SignInCard, Skel, Offline, LIVE, qp } from './ui';

const nextPath = () => {
  const n = qp('next');
  // Only ever return to a page on this site.
  return n && n.startsWith('/') && !n.startsWith('//') ? n : '/community/';
};
/** Why the trip to Google ended here instead of on the page they came from. */
const WHY: Record<string, [string, string]> = {
  domain: ['That account isn\u2019t a BITS Pilani one', `MinorMap is only for BITS Pilani students. Choose your Google account that ends in @${DOMAIN}.`],
  cancelled: ['You weren\u2019t signed in', 'Google says the sign-in was cancelled. You can start again below.'],
  expired: ['That sign-in took too long', 'It has to be finished within ten minutes, in the browser it was started in. Start again below.'],
  failed: ['Google sign-in didn\u2019t finish', 'Something went wrong between Google and MinorMap. Try once more; if it keeps happening, tell us from the contribute page.'],
};

export function SignIn() {
  if (!LIVE) return <Offline what="Accounts are" />;
  const s = useSession();
  const next = nextPath(), why = WHY[qp('error') || ''];
  if (!s.ready) return <Skel n={1} h={240} />;
  if (s.me) return (
    <div class="card si-inline">
      <h1 class="si-h">You're signed in as {s.me.handle}</h1>
      <div class="row"><a class="btn" href={link(next)}>Carry on</a><a class="btn ghost" href={link('/community/me/')}>Your account</a></div>
    </div>
  );
  return (
    <div class="card si-inline">
      {why && <div class="note err" role="alert"><div><strong>{why[0]}.</strong> {why[1]}</div></div>}
      <SignInCard why="to MinorMap" next={next} level={1} />
    </div>
  );
}
