// Browser side of the community: calls to the database, and one session store shared by the page.
// Every read and write goes through the functions in cloudflare/src/api.ts, which check who is asking.
import { logError } from './report';

export type Kind = 'question' | 'discussion' | 'showcase' | 'story';
export type Author = { handle: string; role: 'member' | 'mod' | 'admin'; batch: number | null; degree: 'f' | 'h' | 'p' | null } | null;
export type Post = {
  id: number; kind: Kind; title: string; body: string; minor_id: string | null; course_code: string | null; url: string | null;
  author: Author; anonymous: boolean; deleted?: boolean; score: number; reply_count: number; accepted_reply_id: number | null; hidden: boolean;
  created_at: string; edited_at: string | null; last_activity_at: string; mine: boolean; voted: boolean;
};
export type Reply = {
  id: number; body: string; author: Author; anonymous: boolean; is_op: boolean; score: number; hidden: boolean;
  created_at: string; edited_at: string | null; accepted: boolean; mine: boolean; voted: boolean;
};
export type Review = {
  id: number; term: string | null; difficulty: number; workload: number; grading: number | null; usefulness: number | null;
  recommend: boolean; body: string | null; author: Author; anonymous: boolean; score: number; hidden: boolean;
  created_at: string; updated_at: string | null; mine: boolean; voted: boolean;
};
/** Only `n` arrives until enough people have rated; the averages stay on the server. */
export type Stats = { n: number; difficulty?: number; workload?: number; grading?: number | null; usefulness?: number | null; recommend?: number; terms?: Record<string, number> | null };
export type Notice = {
  id: number; kind: 'reply' | 'accepted' | 'hidden' | 'restored' | 'removed'; target_kind: 'post' | 'reply' | 'review' | 'resource'; target_id: number;
  post_id: number | null; reply_id: number | null; label: string | null; reason: string | null; body: string | null; author: Author; seen: boolean; created_at: string;
};
export type Resource = { id: number; title: string; url: string; kind: string; score: number; author: Author; created_at: string; hidden: boolean; mine: boolean; voted: boolean };
export type Me = { id: string; handle: string; batch: number | null; degree: string | null; branch: string | null; bio: string | null; show_batch: boolean; role: 'member' | 'mod' | 'admin'; banned: boolean; created_at: string; email: string; unread: number; queue: number };

const SOMETHING_WRONG = 'Something went wrong. Try again in a moment.';

const UNREACHABLE = "Couldn't reach the server. Check your connection and try again.";

/** Turns database errors into sentences a person can act on. */
export function friendly(e: any): string {
  const m: string = e?.message || String(e ?? '');
  const k = m.match(/^(MM_[A-Z]+):\s*([\s\S]*)$/);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');
  if (k) {
    if (k[1] === 'MM_AUTH') return 'Sign in first.';
    if (k[1] === 'MM_BANNED') return 'Your account is suspended, so you can read but not post. You can ask for a review on your account page.';
    return cap(k[2]);
  }
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return UNREACHABLE;
  return SOMETHING_WRONG;
}

/** Calls a database function and throws a friendly Error on failure. The browser adds the session cookies by itself. */
export async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
  } catch (e) { throw new Error(friendly(e)); }
  // A hostel or airport login page can answer in the server's place, and it won't be JSON.
  const data = await r.json().catch(() => undefined);
  if (r.ok && data !== undefined) return data as T;
  const raw: string = data?.message || '';
  const err = new Error(data === undefined ? UNREACHABLE : friendly(raw)) as Error & { auth?: boolean };
  err.auth = /^MM_AUTH/.test(raw);
  if (err.auth && state.signedIn) load(); // the session ended while this page was open
  if (err.message === SOMETHING_WRONG) logError(`${fn}: ${r.status} ${raw}`);
  throw err;
}

// ── Session store shared by every island on the page ─────────────────────────────────────────
/** `signedIn` without `me` means this browser has a session but the account couldn't be loaded. */
export type SessionState = { ready: boolean; signedIn: boolean; me: Me | null };
let state: SessionState = { ready: false, signedIn: false, me: null };
/** The half of the session that scripts can see. It is no use without the other half, which they can't. */
export const hasSession = () => /(?:^|;\s*)mm-in=[^;]/.test(document.cookie);
const dropSession = () => { document.cookie = `mm-in=; Path=/; Max-Age=0; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`; };
const subs = new Set<(s: SessionState) => void>();
let started = false;
/** What the header chip needs. `unread` includes the moderation queue for moderators. */
const brief = (m: Me) => ({ handle: m.handle, role: m.role, unread: (m.unread || 0) + (m.queue || 0) });
function emit(next: SessionState) {
  state = next;
  try {
    if (next.me) localStorage.setItem('mm:me', JSON.stringify(brief(next.me)));
    else if (next.ready) localStorage.removeItem('mm:me');
  } catch {}
  subs.forEach((f) => f(state));
  window.dispatchEvent(new CustomEvent('mm:session', { detail: next.me ? brief(next.me) : null }));
}
let asking: Promise<void> | null = null;
/** Asks who is signed in. Visitors have no session, so for them this costs nothing. */
function load(): Promise<void> {
  asking ??= (async () => {
    let me: Me | null = null;
    if (hasSession()) try { me = await rpc<Me | null>('me'); } catch {}
    asking = null;
    emit({ ready: true, signedIn: hasSession(), me }); // when a session has ended, the server clears the cookies
  })();
  return asking;
}
function start() {
  if (started) return;
  started = true;
  load();
  // Someone signed in or out in another tab.
  addEventListener('storage', (e) => { if (e.key === 'mm:me' && hasSession() !== state.signedIn) load(); });
  // The browser can bring back a page as it was before signing in.
  addEventListener('pageshow', (e) => { if (e.persisted) load(); });
}
export function subscribe(f: (s: SessionState) => void) {
  start();
  subs.add(f);
  f(state);
  return () => { subs.delete(f); };
}
/** Asks again, even if a question that was sent earlier is still on its way. */
export const refreshMe = async () => { await asking; return load(); };

// ── Sign-in ──────────────────────────────────────────────────────────────────────────────────
let status: Promise<boolean | null> | null = null;
/** Whether Google sign-in has been switched on. null when the server can't be reached. */
export function googleEnabled() {
  status ??= fetch('/api/auth/status').then((r) => (r.ok ? r.json() : null)).then((j) => (j ? !!j.google : null)).catch(() => null);
  return status;
}
/** Goes to Google, and comes back to `next` (or to this page). */
export function signIn(next = location.pathname + location.search + location.hash) {
  location.assign(`/api/auth/google?next=${encodeURIComponent(next)}`);
}
export async function signOut() {
  // Ends the session on the server. If the server can't be reached, dropping this browser's half still signs them out here.
  try { await fetch('/api/auth/signout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(8000) }); } catch {}
  dropSession();
  // Leave nothing behind for the next person on a shared computer.
  try {
    localStorage.removeItem('mm:me');
    for (const s of [sessionStorage, localStorage]) for (const k of Object.keys(s)) if (/^mm:(chat|draft):/.test(k)) s.removeItem(k);
  } catch {}
  await load();
}

// ── Small shared helpers ─────────────────────────────────────────────────────────────────────
export const KINDS: Record<Kind, { label: string; plural: string; verb: string; hint: string }> = {
  question: { label: 'Question', plural: 'Ask a senior', verb: 'Ask a question', hint: 'Seniors who took the minor answer. The asker marks the answer that helped.' },
  discussion: { label: 'Discussion', plural: 'Discussions', verb: 'Start a discussion', hint: 'Open talk about a minor, a course or the rules.' },
  showcase: { label: 'Showcase', plural: 'Showcase', verb: 'Share a project', hint: 'Projects and work that came out of a minor. Add a link.' },
  story: { label: 'Story', plural: 'Stories', verb: 'Tell your story', hint: 'How a minor went for you: what you would tell your younger self.' },
};
export const DEGREE: Record<string, string> = { f: 'FD', h: 'HD', p: 'PhD' };
export function batchLabel(a: Author) {
  if (!a?.batch) return '';
  return `${a.degree ? DEGREE[a.degree] + ' ' : ''}’${String(a.batch).slice(2)}`;
}
export function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)} d ago`;
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
}
/** Semesters someone could have taken a course in, newest first ("2025-26 Sem 1" and so on), for the last six years. */
export function terms(now = new Date()) {
  const out: string[] = [];
  const first = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1; // the academic year starts in August
  for (let s = first; s > first - 6; s--) {
    const ay = `${s}-${String((s + 1) % 100).padStart(2, '0')}`;
    const begins: [string, Date][] = [[`${ay} Summer`, new Date(s + 1, 4, 15)], [`${ay} Sem 2`, new Date(s + 1, 0, 1)], [`${ay} Sem 1`, new Date(s, 7, 1)]];
    for (const [t, d] of begins) if (d <= now) out.push(t);
  }
  return out;
}
