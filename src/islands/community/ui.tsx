// Building blocks shared by the community islands.
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { subscribe, rpc, refreshMe, signIn, googleEnabled, batchLabel, ago, KINDS, type Author, type Kind, type SessionState } from '../../lib/community';
import { LIVE, LIVE_URL, DOMAIN, AI_ON } from '../../lib/config';
import { link, toast, Badge } from '../util';

export type MinorLite = { id: string; name: string; line: string; color: string };

export function useSession() {
  const [s, setS] = useState<SessionState>({ ready: false, signedIn: false, me: null });
  useEffect(() => subscribe(setS), []);
  return s;
}

/** Reads one query parameter once, on the client. */
export const qp = (k: string) => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get(k));

const PATHS: Record<string, string> = {
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  chat: 'M4 5h16v11H10l-6 4V5Z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm10-14 4 4',
  trash: 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  eyeoff: 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7c1.7 0 3.2-.5 4.5-1.2',
  plus: 'M12 5v14M5 12h14',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  shield: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6l7-3Z',
  mask: 'M4 8c3-1.5 13-1.5 16 0 0 6-3 9-8 9s-8-3-8-9Zm4 3h2m4 0h2',
  send: 'M4 12 20 4l-6 16-3-7-7-1Z',
  stop: 'M7 7h10v10H7z',
  clip: 'M20 11.5 12.5 19a5 5 0 0 1-7-7l8-8a3.5 3.5 0 0 1 5 5l-8 8a2 2 0 0 1-3-3l7-7',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Zm0 16a2 2 0 0 1 2-2h13v2H6',
  file: 'M6 3h8l4 4v14H6V3Zm8 0v4h4',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  x: 'M6 6l12 12M18 6 6 18',
  spark: 'M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M18 6l-2.5 2.5m-7 7L6 18',
  google: '',
};
export function I({ n, size = 18 }: { n: keyof typeof PATHS; size?: number }) {
  if (n === 'google') return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.5-.2-2.2H12v4.2h5.9a5 5 0 0 1-2.2 3.3v2.7h3.6c2.1-1.9 3.3-4.8 3.3-8Z" />
      <path fill="#34A853" d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23Z" />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10l3.7-2.9Z" />
      <path fill="#EA4335" d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4Z" />
    </svg>
  );
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>;
}

// Sizes carry their unit: this version of Preact doesn't add "px" to plain numbers.
const px = (n: number) => `${Math.round(n * 2) / 2}px`;
/** A person is a ring, like a stop. Never coloured, because colour says which minor. */
export function Avatar({ a, size = 36 }: { a: Author; size?: number }) {
  if (!a) return <span class="av anon" style={{ width: px(size), height: px(size), fontSize: px(size * 0.38) }} aria-hidden="true"><I n="mask" size={Math.round(size * 0.55)} /></span>;
  const caps = a.handle.match(/[A-Z0-9]/g) || [];
  const ini = (caps.length >= 2 ? caps[0] + caps[1] : a.handle.slice(0, 2)).toUpperCase();
  return <span class="av" style={{ width: px(size), height: px(size), fontSize: px(Math.max(12.5, size * 0.38)) }} aria-hidden="true">{ini}</span>;
}

export function Who({ a, op, size = 36, when, edited }: { a: Author; op?: boolean; size?: number; when?: string; edited?: string | null }) {
  return (
    <span class="who">
      <Avatar a={a} size={size} />
      <span class="who-t">
        <span class="who-n">
          {a ? <a href={link(`/community/u/?h=${encodeURIComponent(a.handle)}`)}>{a.handle}</a> : <span>Anonymous student</span>}
          {a?.role && a.role !== 'member' && <span class="lbl mod" title="Moderator"><I n="shield" size={12} />{a.role === 'admin' ? 'Admin' : 'Mod'}</span>}
          {op && <span class="lbl">Asker</span>}
        </span>
        {(a?.batch || when) && (
          <span class="who-s">
            {a?.batch ? <span>{batchLabel(a)}</span> : null}
            {a?.batch && when ? ' · ' : null}
            {when && <time dateTime={when} title={new Date(when).toLocaleString('en-IN')}>{ago(when)}</time>}
            {edited && <span title={`Edited ${new Date(edited).toLocaleString('en-IN')}`}> · edited</span>}
          </span>
        )}
      </span>
    </span>
  );
}

export function KindTag({ k }: { k: Kind }) {
  return <span class={`kt kt-${k}`}>{KINDS[k].label}</span>;
}
export function MinorTag({ m }: { m?: MinorLite }) {
  if (!m) return null;
  return <a class="mt" href={link(`/minors/${m.id}/`)} style={{ '--c': m.color } as any}><Badge c={m.color} line={m.line} />{m.name}</a>;
}
export const courseSlug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');

// ── Safe rich text: paragraphs, bullet lists, https links, `code`, and course codes ───────────────
const INLINE = /(https:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]])|`([^`\n]{1,120})`|\b([A-Z]{2,5} [FG]\d{3})\b|\*\*([^*\n]{1,200})\*\*/g;
let codes: Set<string> | null = null;
function known(code: string) {
  if (!codes) {
    try { codes = new Set(JSON.parse(document.getElementById('mm-codes')?.textContent || '[]')); } catch { codes = new Set(); }
  }
  return codes.has(code);
}
export function inline(s: string) {
  const out: ComponentChildren[] = [];
  let last = 0;
  for (const m of s.matchAll(INLINE)) {
    if (m.index! > last) out.push(s.slice(last, m.index));
    if (m[1]) out.push(<a href={m[1]} rel="nofollow ugc noopener noreferrer" target="_blank">{m[1].replace(/^https:\/\/(www\.)?/, '').slice(0, 60)}{m[1].length > 68 ? '…' : ''}</a>);
    else if (m[2]) out.push(<code>{m[2]}</code>);
    else if (m[3]) out.push(known(m[3]) ? <a href={link(`/courses/${courseSlug(m[3])}/`)}><code>{m[3]}</code></a> : <code>{m[3]}</code>);
    else if (m[4]) out.push(<strong>{m[4]}</strong>);
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out;
}
export function Rich({ text, class: cls }: { text: string; class?: string }) {
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
  return (
    <div class={`rich ${cls || ''}`}>
      {blocks.map((b) => {
        const lines = b.split('\n');
        if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) return <ul>{lines.map((l) => <li>{inline(l.replace(/^\s*[-*•]\s+/, ''))}</li>)}</ul>;
        if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) return <ol>{lines.map((l) => <li>{inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>)}</ol>;
        return <p>{lines.map((l, i) => <>{i > 0 && <br />}{inline(l)}</>)}</p>;
      })}
    </div>
  );
}

// ── Sign-in prompt, as a dialog anyone can open ───────────────────────────────────────────────
export function openSignIn(why = 'to post, rate and mark answers helpful') {
  let host = document.getElementById('mm-signin');
  if (!host) { host = document.createElement('div'); host.id = 'mm-signin'; document.body.append(host); }
  render(<SignInDialog why={why} key={Date.now()} />, host);
}
function SignInDialog({ why }: { why: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  // The Google button is off until we know sign-in is open, so focus starts on the heading, not on a link after the button.
  useEffect(() => { ref.current?.showModal(); ref.current?.querySelector<HTMLElement>('#si-h')?.focus(); }, []);
  return (
    <dialog ref={ref} class="si-dlg" aria-labelledby="si-h" onClose={() => render(null, document.getElementById('mm-signin')!)}>
      <SignInCard why={why} heading="si-h" />
      <form method="dialog" class="si-x"><button class="iconbtn" aria-label="Close">✕</button></form>
    </dialog>
  );
}
/** `level` is the heading level: 1 when the card is the whole page. `note` adds a reason below the heading. */
export function SignInCard({ why, heading, next, level = 2, note }: { why: string; heading?: string; next?: string; level?: 1 | 2; note?: string }) {
  const [on, setOn] = useState<boolean | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { googleEnabled().then(setOn); }, []);
  const go = () => { setBusy(true); signIn(next); };
  // Coming back from Google with the Back button shows this card as it was left.
  useEffect(() => { const back = (e: PageTransitionEvent) => { if (e.persisted) setBusy(false); }; addEventListener('pageshow', back); return () => removeEventListener('pageshow', back); }, []);
  const H = level === 1 ? 'h1' : 'h2';
  if (on === false) return (
    <div class="si">
      <H id={heading} class="si-h" tabIndex={-1}>Sign-in isn't open yet</H>
      <p class="muted">You'll need a BITS Pilani Google account {why}, and we haven't switched that on yet. Everything on MinorMap can be read without one.</p>
      <div class="row"><a class="btn small" href={link('/community/')}>Read the community</a><a class="btn small ghost" href={link('/minors/')}>Browse the minors</a></div>
    </div>
  );
  return (
    <div class="si">
      <H id={heading} class="si-h" tabIndex={-1}>Sign in {why}</H>
      {note && <p>{note}</p>}
      <p class="muted">Use your BITS Pilani Google account (ending <strong>@{DOMAIN}</strong>). It keeps the community to students, and nobody sees your email or name: you post under a handle you choose.</p>
      <button class="btn gbtn" type="button" onClick={go} disabled={busy || on === undefined}>
        <span class="g-ic"><I n="google" size={20} /></span>{busy ? 'Opening Google…' : 'Continue with Google'}
      </button>
      {on === null && <p class="small muted">We couldn't check the sign-in service just now. The button may still work.</p>}
      <p class="small muted">By joining you agree to the <a href={link('/community/guidelines/')}>community guidelines</a>. See what we store in the <a href={link('/privacy/')}>privacy note</a>.</p>
    </div>
  );
}

/** Shows children to signed-in members, and a sign-in card to everyone else. */
export function Gate({ s, why, note, level, children }: { s: SessionState; why: string; note?: string; level?: 1 | 2; children: ComponentChildren }) {
  if (!s.ready) return <Skel n={1} />;
  if (!s.signedIn) return <div class="card si-inline"><SignInCard why={why} note={note} level={level} /></div>;
  if (!s.me) return <Err msg="You're signed in, but your account couldn't be loaded just now." retry={refreshMe} />;
  return <>{children}</>;
}

export function Err({ msg, retry }: { msg: string; retry?: () => void }) {
  return <div class="note err" role="alert"><div>{msg} {retry && <button class="linkish" type="button" onClick={retry}>Try again</button>}</div></div>;
}
export function Skel({ n = 3, h = 88 }: { n?: number; h?: number }) {
  return <div class="skel-list" role="status" aria-label="Loading">{Array.from({ length: n }, () => <div class="skel" style={{ height: px(h) }} />)}</div>;
}
export function Offline({ what }: { what: string }) {
  return (
    <div class="offline">
      <p><strong>{what} live on the website.</strong> This offline copy can't reach the community server.</p>
      <a class="btn small" href={LIVE_URL} target="_blank" rel="noopener">Open MinorMap online</a>
    </div>
  );
}
export { LIVE, AI_ON };

/** Whether people can sign in right now: undefined until we've asked, null when the server can't be reached. */
export function useSignInOpen() {
  const [on, setOn] = useState<boolean | null | undefined>(undefined);
  useEffect(() => { googleEnabled().then(setOn); }, []);
  return on;
}

// ── Helpful mark ─────────────────────────────────────────────────────────────────────────────
export function Helpful({ kind, id, score, voted, mine, s, compact }: { kind: 'post' | 'reply' | 'review' | 'resource'; id: number; score: number; voted: boolean; mine: boolean; s: SessionState; compact?: boolean }) {
  const [st, setSt] = useState({ score, voted });
  const [busy, setBusy] = useState(false);
  useEffect(() => setSt({ score, voted }), [score, voted]);
  const click = async () => {
    if (!s.signedIn) return openSignIn('to mark things helpful');
    if (mine) return toast("That's yours, so you can't mark it helpful.");
    setBusy(true);
    const prev = st;
    setSt({ voted: !st.voted, score: st.score + (st.voted ? -1 : 1) });
    try { const r = await rpc<{ voted: boolean; score: number }>('toggle_vote', { p_kind: kind, p_id: id }); setSt(r); }
    catch (e: any) { setSt(prev); toast(e.message); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" class={`act help ${st.voted ? 'on' : ''}`} aria-pressed={st.voted} onClick={click} disabled={busy}
      aria-label={`Helpful, ${st.score} ${st.score === 1 ? 'mark' : 'marks'}`}>
      <I n="heart" /><span>{compact ? st.score : <>{st.score > 0 ? st.score : ''} Helpful</>}</span>
    </button>
  );
}

// ── Reporting ────────────────────────────────────────────────────────────────────────────────
const REASONS: [string, string][] = [['spam', 'Spam or advertising'], ['abuse', 'Rude, harassing or hateful'], ['personal', 'Shares someone’s personal details'], ['wrong', 'Wrong or misleading information'], ['other', 'Something else']];
export function ReportBtn({ kind, id, s }: { kind: 'post' | 'reply' | 'review' | 'resource'; id: number; s: SessionState }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [reason, setReason] = useState('spam');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const open = () => (s.signedIn ? ref.current?.showModal() : openSignIn('to report something'));
  const send = async (e: Event) => {
    e.preventDefault();
    setBusy(true);
    try { await rpc('report', { p_kind: kind, p_id: id, p_reason: reason, p_note: note || null }); ref.current?.close(); toast('Thanks. A moderator will look at it.'); }
    catch (err: any) { toast(err.message); }
    finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" class="act" onClick={open}><I n="flag" /><span>Report</span></button>
      <dialog ref={ref} class="rp-dlg" aria-labelledby={`rp-${kind}-${id}`}>
        <form onSubmit={send} class="stack">
          <h2 id={`rp-${kind}-${id}`} class="h4">What's wrong with it?</h2>
          <fieldset class="radios">
            <legend class="sr-only">Reason</legend>
            {REASONS.map(([v, l]) => <label class="check"><input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} />{l}</label>)}
          </fieldset>
          <div class="field"><label for={`rpn-${kind}-${id}`}>Anything moderators should know? <span class="muted">(optional)</span></label>
            <textarea id={`rpn-${kind}-${id}`} rows={3} maxLength={500} value={note} onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)} /></div>
          <p class="small muted">A moderator looks at every report. If several people report the same thing, it's hidden until they do.</p>
          <div class="row"><button class="btn small" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button><button class="btn small ghost" type="button" onClick={() => ref.current?.close()}>Cancel</button></div>
        </form>
      </dialog>
    </>
  );
}

/** A delete button that asks once more inline instead of a browser pop-up. */
export function Confirm({ label, ask, onYes, icon = 'trash' }: { label: string; ask: string; onYes: () => Promise<void> | void; icon?: keyof typeof PATHS }) {
  const [arm, setArm] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!arm) return; const t = setTimeout(() => setArm(false), 5000); return () => clearTimeout(t); }, [arm]);
  if (!arm) return <button type="button" class="act" onClick={() => setArm(true)}><I n={icon} /><span>{label}</span></button>;
  return (
    <button type="button" class="act danger" disabled={busy} onClick={async () => { setBusy(true); try { await onYes(); } finally { setBusy(false); setArm(false); } }}>
      <I n={icon} /><span>{busy ? 'Working…' : ask}</span>
    </button>
  );
}

/** Hide and delete, for moderators, wherever something is shown. */
export function ModActs({ kind, id, hidden, reload }: { kind: 'post' | 'reply' | 'review' | 'resource'; id: number; hidden: boolean; reload: () => void }) {
  const run = async (fn: string, args: Record<string, unknown>, ok: string) => { try { await rpc(fn, args); toast(ok); reload(); } catch (e: any) { toast(e.message); } };
  return (
    <>
      <button type="button" class="act" onClick={() => run('mod_set_hidden', { p_kind: kind, p_id: id, p_hidden: !hidden }, hidden ? 'Visible again' : 'Hidden')}><I n={hidden ? 'eye' : 'eyeoff'} /><span>{hidden ? 'Unhide' : 'Hide'}</span></button>
      <Confirm label="Delete" ask="Delete for good?" onYes={() => run(`delete_${kind}`, { p_id: id }, 'Deleted')} />
    </>
  );
}

/** Text area with a live character count. */
export function Area({ id, label, value, set, max, min = 0, rows = 6, hint, placeholder, required }: { id: string; label: string; value: string; set: (v: string) => void; max: number; min?: number; rows?: number; hint?: ComponentChildren; placeholder?: string; required?: boolean }) {
  const n = value.trim().length;
  return (
    <div class="field">
      <label for={id}>{label}</label>
      {hint && <p class="small muted hint" id={`${id}-h`}>{hint}</p>}
      <textarea id={id} rows={rows} maxLength={max} value={value} placeholder={placeholder} required={required} aria-describedby={hint ? `${id}-h` : undefined}
        onInput={(e) => set((e.target as HTMLTextAreaElement).value)} />
      <p class={`count small ${n > max * 0.9 ? 'warn' : ''}`} aria-live="polite">{n < min ? `${min - n} more ${min - n === 1 ? 'character' : 'characters'} needed` : `${n.toLocaleString('en-IN')} / ${max.toLocaleString('en-IN')}`}</p>
    </div>
  );
}

export function Toggle({ checked, set, label, hint }: { checked: boolean; set: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label class="tgl">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => set((e.target as HTMLInputElement).checked)} />
      <span class="tgl-ui" aria-hidden="true" />
      <span><span class="tgl-l">{label}</span>{hint && <span class="small muted tgl-h">{hint}</span>}</span>
    </label>
  );
}
