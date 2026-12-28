import { useEffect, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';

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
/** A minor's colours, for the style of whatever stands for it. */
export const ink = (m: Card) => `--cloth:${m.ink.cloth};--paper:${m.ink.paper};--deep:${m.ink.deep};--spot:${m.ink.spot}`;
/** Every minor to choose from, in the order and under the names of the shelf. */
export const Options = ({ minors, taken }: { minors: Card[]; taken?: (id: string) => boolean }) => (
  <>{[...new Set(minors.map((m) => m.shelf))].map((s) => <optgroup label={s}>{minors.filter((m) => m.shelf === s).map((m) => <option value={m.id} disabled={taken?.(m.id)}>{m.name}</option>)}</optgroup>)}</>
);
/** The minor a tool opens with: the one in its address, the one worked on last, or else Data Science. */
export const firstOf = (minors: Card[], asked = '') => [asked, store.get('mm:plan-minor', ''), 'data-science'].find((id) => minors.some((m) => m.id === id))!;
/** A minor's courses as books on a shelf: the ones a degree already has, the ones that are there, and gaps for the rest. */
export const Places = ({ had = 0, there = 0, gaps = 0 }) => <span class="places" aria-hidden="true">{[...Array(had).fill('had'), ...Array(there).fill('on'), ...Array(gaps).fill('gap')].map((k) => <i class={k} />)}</span>;
type OnShelf = { /** the course that stands there, if one does */ code?: string; /** how tall, from 0 to 1 */ h?: number; /** what's written small at its head */ note?: string };
/** A minor on its shelf, course by course, with a gap for each one still to come. It's a picture: the words beside it say the same. */
export const Stand = ({ m, groups, line, children }: { m: Card; groups: [string, OnShelf[]][]; /** a mark across, at this height */ line?: { at: number; say: string }; children?: any }) => (
  <div class="stand" style={ink(m)}>
    <div class="stand-b" aria-hidden="true">
      {line && <span class="stand-l" style={`--at:${line.at}`}><b>{line.say}</b></span>}
      {groups.map(([name, books]) => <div style={`--n:${books.length}`}><ul>{books.map((b, i) => <li key={i} class={b.code ? '' : 'gap'} style={`--h:${b.h ?? 1 - ((i * 3) % 4) * 0.035}`}>{b.note && <small>{b.note}</small>}{b.code && <span><i>{b.code}</i></span>}</li>)}</ul><p>{name}</p></div>)}
    </div>
    <div class="stand-s">{children}</div>
  </div>
);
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
/** Reads and writes the location hash (letters, digits and hyphens only, so it works everywhere). */
export function useHash() {
  const [h, setH] = useState(() => location.hash.slice(1));
  useEffect(() => { const f = () => setH(location.hash.slice(1)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const set = (v: string) => { history.replaceState(null, '', v ? `#${v}` : location.pathname + location.search); setH(v); };
  return [h, set] as const;
}
