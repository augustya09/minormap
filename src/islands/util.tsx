import { useEffect, useState } from 'preact/hooks';

export const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
/** State that survives reloads, on this device only. */
export function useLocal<T>(key: string, init: T) {
  const [v, setV] = useState<T>(() => store.get(key, init));
  useEffect(() => store.set(key, v), [key, v]);
  return [v, setV] as const;
}
export const toast = (m: string) => (window as any).mmToast?.(m);
export const link = (p: string) => {
  if (typeof document === 'undefined') return p; // server render: plain root-relative path
  const root = document.documentElement;
  const base = root.dataset.root || '/';
  const [pq, hash] = p.split('#');
  const [path, query] = pq.split('?');
  let u = base + path.replace(/^\//, '');
  if (root.dataset.ix === '1' && (u.endsWith('/') || u === '')) u += 'index.html';
  if (query) u += `?${query}`;
  return hash ? `${u}#${hash}` : u;
};
export const slug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
export async function copy(text: string, ok = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(ok); return true; } catch { toast('Copying was blocked here. Select the text and copy it yourself.'); return false; }
}
export const onColor = (hex: string) => {
  const ch = (i: number) => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * ch(1) + 0.7152 * ch(3) + 0.0722 * ch(5);
  return 1.05 / (L + 0.05) >= 4.5 ? '#ffffff' : '#16140f';
};
export function Badge({ c, line, label }: { c: string; line: string; label?: string }) {
  return <span class="badge" style={{ '--c': c, '--on': onColor(c) } as any} aria-hidden={label ? undefined : 'true'} role={label ? 'img' : undefined} aria-label={label}>{line}</span>;
}
/** Reads and writes the location hash (letters, digits and hyphens only, so it works everywhere). */
export function useHash() {
  const [h, setH] = useState(() => location.hash.slice(1));
  useEffect(() => { const f = () => setH(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const set = (v: string) => { history.replaceState(null, '', v ? `#${v}` : location.pathname + location.search); setH(v); };
  return [h, set] as const;
}
