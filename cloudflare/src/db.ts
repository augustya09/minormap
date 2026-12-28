// Small helpers around D1 that every API function uses.

export interface Env {
  DB: D1Database;
  /** Where the website is, e.g. https://minorpilani.vercel.app */
  SITE: string;
  /** The address it had before, which still answers. */
  OLD_SITE?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

/** An error the website knows how to show. Its text reads "MM_INPUT: titles need 8 to 160 characters". */
export class Fail extends Error {
  constructor(public code: 'MM_AUTH' | 'MM_BANNED' | 'MM_FORBIDDEN' | 'MM_INPUT' | 'MM_LIMIT', text: string) { super(`${code}: ${text}`); }
  get status() { return { MM_AUTH: 401, MM_BANNED: 403, MM_FORBIDDEN: 403, MM_INPUT: 400, MM_LIMIT: 429 }[this.code]; }
}
export const bad = (text: string) => new Fail('MM_INPUT', text);

export const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
/** Today in India, which is when daily limits start again. */
export const TODAY = "date('now', '+330 minutes')";
export const ago = (span: string) => `strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${span}')`;

export type Me = { id: string; handle: string; role: 'member' | 'mod' | 'admin'; banned: number };
type Value = string | number | boolean | null | undefined;
/** `condition && statement` leaves something falsy when the condition fails; those are skipped. */
type Maybe = D1PreparedStatement | null | undefined | false | '' | 0;

/** One request: the database, and who is asking (already checked against their session). */
export class Ctx {
  private lim = 0;
  constructor(public env: Env, public me: Me | null) {}
  get uid() { return this.me?.id ?? null; }
  get isMod() { return this.me?.role === 'mod' || this.me?.role === 'admin'; }

  q(sql: string, ...args: Value[]) {
    return this.env.DB.prepare(sql).bind(...args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v)));
  }
  one<T = any>(sql: string, ...args: Value[]) { return this.q(sql, ...args).first<T>(); }
  async all<T = any>(sql: string, ...args: Value[]) { return (await this.q(sql, ...args).all<T>()).results; }
  /** Several statements that happen together or not at all. */
  async batch(...list: Maybe[]) {
    try { return await this.env.DB.batch<any>(list.filter((s) => !!s) as D1PreparedStatement[]); } catch (e: any) {
      if (/MM_LIMIT/.test(e?.message)) throw new Fail('MM_LIMIT', `daily limit reached (${this.lim} per day). Try again tomorrow.`);
      throw e;
    }
  }
  /** The same, for changes other people can see: the saved totals are worked out afresh afterwards. */
  write(...list: Maybe[]) { return this.batch(...list, this.q('delete from cached')); }

  /** Someone who is signed in, suspended or not. */
  signedIn() { if (!this.me) throw new Fail('MM_AUTH', 'sign in with your BITS account first'); return this.me; }
  /** Someone who may write. */
  member() { const me = this.signedIn(); if (me.banned) throw new Fail('MM_BANNED', 'this account has been suspended by a moderator'); return me; }
  mod() { const me = this.member(); if (!this.isMod) throw new Fail('MM_FORBIDDEN', 'moderators only'); return me; }

  /** Counts one use towards a daily limit. In a batch with the write it guards, going over undoes both. */
  take(bucket: string, lim: number) {
    this.lim = lim;
    return this.q('insert into quotas (user_id, bucket, lim) values (?, ?, ?) on conflict (user_id, bucket, day) do update set n = n + 1, lim = excluded.lim returning n', this.uid, bucket, lim);
  }

  /** Adding up the whole site reads every row, and D1 bills by rows read, so keep the answer until something is written. */
  async cached<T>(key: string, make: () => Promise<T>): Promise<T> {
    const hit = await this.one<{ value: string }>(`select value from cached where key = ? and at > ${ago('10 minutes')}`, key);
    if (hit) return JSON.parse(hit.value);
    const value = await make();
    await this.q(`insert into cached (key, value, at) values (?, ?, ${NOW}) on conflict (key) do update set value = excluded.value, at = excluded.at`, key, JSON.stringify(value)).run().catch(() => {});
    return value;
  }
}

// ── Reading what the browser sent ────────────────────────────────────────────────────────────
/** Text with control characters and outer spaces taken off, or null if nothing is left. */
export function clean(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  return v.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim() || null;
}
/** Counts what people see as characters, the way the database does, so an emoji is one. */
export const size = (s: string) => [...s].length;
export const cut = (s: string | null, n: number) => (s === null ? null : [...s].slice(0, n).join(''));
export function sized(v: unknown, min: number, max: number, complaint: string): string {
  const s = clean(v);
  if (!s || size(s) < min || size(s) > max) throw bad(complaint);
  return s;
}
export function id(v: unknown): number {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) throw bad('that item is gone');
  return n;
}
export const whole = (v: unknown, fallback: number, min: number, max: number) => {
  const n = v === null || v === undefined ? NaN : Math.trunc(Number(v));
  return Number.isNaN(n) ? fallback : Math.min(Math.max(n, min), max);
};
export function link(v: unknown): string | null {
  const s = clean(v);
  if (s && (!/^https:\/\/[^\s<>"]{3,}$/.test(s) || s.length > 500)) throw bad('links must start with https:// and be under 500 characters');
  return s;
}

// ── Small crypto helpers ─────────────────────────────────────────────────────────────────────
export async function sha256(s: string) {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const random = (bytes: number) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
