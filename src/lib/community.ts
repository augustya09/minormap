// Browser side of the community: one Supabase client, a shared session store, and the RPC wrapper.
// Every read and write goes through the functions in supabase/migrations; the tables are not reachable.
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY, DOMAIN } from './config';

export type Kind = 'question' | 'discussion' | 'showcase' | 'story';
export type Author = { handle: string; role: 'member' | 'mod' | 'admin'; batch: number | null; degree: 'f' | 'h' | 'p' | null } | null;
export type Post = {
  id: number; kind: Kind; title: string; body: string; minor_id: string | null; course_code: string | null; url: string | null;
  author: Author; anonymous: boolean; score: number; reply_count: number; accepted_reply_id: number | null; hidden: boolean;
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
export type Stats = { n: number; difficulty: number; workload: number; grading: number | null; usefulness: number | null; recommend: number; terms: Record<string, number> | null };
export type Resource = { id: number; title: string; url: string; kind: string; score: number; author: Author; created_at: string; hidden: boolean; mine: boolean; voted: boolean };
export type Me = { id: string; handle: string; batch: number | null; degree: string | null; branch: string | null; bio: string | null; show_batch: boolean; role: 'member' | 'mod' | 'admin'; banned: boolean; created_at: string; email: string };

let client: SupabaseClient | null = null;
export function sb() {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'mm-auth' },
  });
  return client;
}

/** Turns database errors into sentences a person can act on. */
export function friendly(e: any): string {
  const m: string = e?.message || String(e ?? '');
  const k = m.match(/^(MM_[A-Z]+):\s*([\s\S]*)$/);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');
  if (k) {
    if (k[1] === 'MM_AUTH') return 'Sign in first.';
    if (k[1] === 'MM_BANNED') return 'Your account is suspended, so you can read but not post. The guidelines page says how to ask for a review.';
    return cap(k[2]);
  }
  const checks: [RegExp, string][] = [
    [/posts_title_check/, 'Titles need 8 to 160 characters.'],
    [/posts_body_check/, 'Write something in the body (up to 8,000 characters).'],
    [/replies_body_check/, 'Replies need some text (up to 6,000 characters).'],
    [/url_check/, 'Links must start with https:// and be under 500 characters.'],
    [/resources_title_check/, 'Give the link a label of 3 to 120 characters.'],
    [/reviews_term_check/, 'Pick the semester from the list.'],
    [/reviews_body_check/, 'Reviews are up to 3,000 characters.'],
    [/branch_check/, 'Branch is up to 40 characters.'],
    [/bio_check/, 'Bio is up to 280 characters.'],
  ];
  for (const [re, msg] of checks) if (re.test(m)) return msg;
  if (/JWT|token/i.test(m) && /expired|invalid/i.test(m)) return 'Your sign-in expired. Sign in again.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return "Couldn't reach the server. Check your connection and try again.";
  return 'Something went wrong. Try again in a moment.';
}

/** Calls a database function and throws a friendly Error on failure. */
export async function rpc<T = any>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().rpc(fn, args);
  if (error) {
    const err = new Error(friendly(error)) as Error & { raw?: unknown; auth?: boolean };
    err.raw = error;
    err.auth = /^MM_AUTH/.test(error.message);
    throw err;
  }
  return data as T;
}

// ── Session store shared by every island on the page ─────────────────────────────────────────
export type SessionState = { ready: boolean; session: Session | null; me: Me | null };
let state: SessionState = { ready: false, session: null, me: null };
const subs = new Set<(s: SessionState) => void>();
let started = false;
function emit(next: SessionState) {
  state = next;
  try {
    if (next.me) localStorage.setItem('mm:me', JSON.stringify({ handle: next.me.handle, role: next.me.role }));
    else if (next.ready) localStorage.removeItem('mm:me');
  } catch {}
  subs.forEach((f) => f(state));
  window.dispatchEvent(new CustomEvent('mm:session', { detail: next.me ? { handle: next.me.handle } : null }));
}
async function load(session: Session | null) {
  let me: Me | null = null;
  if (session) {
    try { me = await rpc<Me>('me'); } catch { me = null; }
  }
  emit({ ready: true, session, me });
}
function start() {
  if (started) return;
  started = true;
  const c = sb();
  c.auth.getSession().then(({ data }) => load(data.session));
  // Supabase warns against awaiting its own calls inside this callback, so the work is deferred.
  c.auth.onAuthStateChange((ev, session) => {
    if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') setTimeout(() => load(session), 0);
  });
}
export function subscribe(f: (s: SessionState) => void) {
  start();
  subs.add(f);
  f(state);
  return () => { subs.delete(f); };
}
export const refreshMe = async () => load((await sb().auth.getSession()).data.session);

// ── Sign-in ──────────────────────────────────────────────────────────────────────────────────
let providerCache: Promise<boolean | null> | null = null;
/** Whether Google sign-in has been switched on in Supabase. null when the server can't be reached. */
export function googleEnabled() {
  providerCache ??= fetch(`${SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: SUPABASE_KEY } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => (j ? !!j.external?.google : null))
    .catch(() => null);
  return providerCache;
}
export async function signIn(next?: string) {
  try { sessionStorage.setItem('mm:next', next || location.pathname + location.search + location.hash); } catch {}
  const { error } = await sb().auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: `${location.origin}/auth/callback/`, queryParams: { hd: DOMAIN, prompt: 'select_account' } },
  });
  if (error) throw new Error(/not enabled|provider/i.test(error.message) ? 'Sign-in is not switched on yet. Check back soon.' : friendly(error));
}
export async function signOut() {
  await sb().auth.signOut();
  try { localStorage.removeItem('mm:me'); } catch {}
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
