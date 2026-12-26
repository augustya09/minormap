// Site-wide behaviour. Small, dependency-free, and every feature degrades to plain links without it.
import { search, type Doc } from '../lib/search';
import { logError } from '../lib/report';

addEventListener('error', (e) => { if (e.message) logError(`${e.message} (${(e.filename || '').split('/').pop()}:${e.lineno})`); });
addEventListener('unhandledrejection', (e) => logError(`Unhandled: ${e.reason?.message || e.reason}`));

const root = document.documentElement;
export const link = (p: string) => {
  const base = root.dataset.root || '/';
  const [pq, hash] = p.split('#');
  const [path, query] = pq.split('?');
  let u = base + path.replace(/^\//, '');
  if (root.dataset.ix === '1' && (u.endsWith('/') || u === '')) u += 'index.html';
  if (query) u += `?${query}`;
  return hash ? `${u}#${hash}` : u;
};
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} },
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function toast(msg: string) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout((t as any)._h);
  (t as any)._h = setTimeout(() => t.classList.remove('on'), 2600);
}
(window as any).mmToast = toast;

/* Theme: light/dark, with a circular reveal from the button where supported. */
{
  const btn = document.getElementById('theme');
  btn?.addEventListener('click', (e) => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const next = dark ? 'light' : 'dark';
    const apply = () => { root.dataset.theme = next; store.set('mm:theme', next); };
    const vt = (document as any).startViewTransition;
    if (!vt || reduced()) return apply();
    const x = (e as MouseEvent).clientX || innerWidth - 40, y = (e as MouseEvent).clientY || 32;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add('vt-theme');
    const t = vt.call(document, apply);
    t.ready.then(() => root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] }, { duration: 450, easing: 'cubic-bezier(0.2,0,0,1)', pseudoElement: '::view-transition-new(root)' }));
    t.finished.finally(() => root.classList.remove('vt-theme'));
  });
  const s = document.createElement('style');
  s.textContent = '.vt-theme::view-transition-old(root),.vt-theme::view-transition-new(root){animation:none;mix-blend-mode:normal}';
  document.head.append(s);
}

/* Command palette */
{
  const dlg = document.getElementById('palette') as HTMLDialogElement | null;
  const q = document.getElementById('pal-q') as HTMLInputElement | null;
  const list = document.getElementById('pal-list')!;
  const foot = document.getElementById('pal-foot')!;
  let docs: Doc[] | null = null;
  let sel = 0;
  const kinds: Record<string, string> = { minor: 'Minor', course: 'Course', term: 'Glossary', guide: 'Guide', tool: 'Tool' };
  const recent = (): Doc[] => { try { return JSON.parse(store.get('mm:recent') || '[]'); } catch { return []; } };
  const render = (items: Doc[], heading?: string) => {
    list.textContent = '';
    sel = 0;
    items.forEach((d, i) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = link(d.u);
      a.setAttribute('role', 'option');
      a.setAttribute('aria-selected', String(i === 0));
      const t = document.createElement('span');
      t.textContent = d.t;
      if (d.s) { const s = document.createElement('span'); s.className = 's'; s.textContent = d.s; t.append(s); }
      const k = document.createElement('span'); k.className = 'k'; k.textContent = kinds[d.k];
      a.append(t, k);
      a.addEventListener('click', () => store.set('mm:recent', JSON.stringify([d, ...recent().filter((r) => r.u !== d.u)].slice(0, 6))));
      li.append(a); list.append(li);
    });
    foot.textContent = heading ?? (items.length ? `${items.length} result${items.length > 1 ? 's' : ''}. Use ↑ ↓ and Enter.` : 'Nothing found. Try a course code like “ECON F212”, or a word like “robots”.');
  };
  const run = () => {
    if (!docs || !q) return;
    if (!q.value.trim()) { const r = recent(); return render(r, r.length ? 'Recent' : 'Search minors, all 227 courses, guides, tools and BITS terms. Typos are fine.'); }
    render(search(docs, q.value));
  };
  const open = async () => {
    if (!dlg || !q) return;
    dlg.showModal(); q.value = ''; q.focus();
    if (!docs) {
      foot.textContent = 'Loading the index…';
      try { docs = await (await fetch(link('/search.json'))).json(); } catch { foot.textContent = 'Search could not load. Browse Minors or Courses instead.'; return; }
    }
    run();
  };
  (window as any).mmSearch = open;
  q?.addEventListener('input', run);
  q?.addEventListener('keydown', (e) => {
    const opts = [...list.querySelectorAll('a')];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % Math.max(1, opts.length);
      opts.forEach((o, i) => o.setAttribute('aria-selected', String(i === sel)));
      opts[sel]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') { e.preventDefault(); opts[sel]?.click(); }
  });
  dlg?.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.querySelectorAll('[data-open-search]').forEach((b) => b.addEventListener('click', open));

  /* Keyboard shortcuts */
  const keys = document.getElementById('keys') as HTMLDialogElement | null;
  document.querySelectorAll('[data-open-keys]').forEach((b) => b.addEventListener('click', () => keys?.showModal()));
  let g = 0;
  const konami = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'];
  let ki = 0;
  addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    const typing = el.closest('input, textarea, select, [contenteditable]');
    ki = e.key === konami[ki] ? ki + 1 : e.key === konami[0] ? 1 : 0;
    if (ki === konami.length) {
      ki = 0;
      const on = root.classList.toggle('compre');
      store.set('mm:compre', on ? '1' : null);
      toast(on ? 'Compre Mode on. Deep breaths. (Konami code again to leave.)' : 'Compre Mode off. You survived.');
    }
    if (typing || e.altKey) return;
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !e.metaKey && !e.ctrlKey)) { e.preventDefault(); open(); return; }
    if (e.metaKey || e.ctrlKey) return;
    if (e.key === '?') { keys?.showModal(); return; }
    if (e.key === 'g' && Date.now() - g >= 1200) { g = Date.now(); return; }
    if (Date.now() - g < 1200) {
      const to: Record<string, string> = { m: '/minors/', c: '/courses/', p: '/plan/', h: '/', g: '/guides/' };
      if (to[e.key]) location.href = link(to[e.key]);
      g = 0;
    }
  });
}

/* Glossary tooltips: any element with data-term. */
{
  const data: Record<string, [string, string]> = JSON.parse(document.getElementById('glossary-data')?.textContent || '{}');
  let tip: HTMLDivElement | null = null, of: HTMLElement | null = null;
  let again = false; // is this tap on the word whose meaning was already showing?
  const word = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>('[data-term]');
  const hide = () => { tip?.remove(); of?.removeAttribute('aria-describedby'); tip = of = null; };
  const show = (el: HTMLElement) => {
    const g = data[el.dataset.term || ''];
    if (!g || of === el) return;
    hide();
    of = el;
    tip = document.createElement('div');
    tip.className = 'tip'; tip.id = 'tip'; tip.setAttribute('role', 'tooltip');
    const s = document.createElement('strong'); s.textContent = g[0];
    tip.append(s, document.createTextNode(g[1]));
    document.body.append(tip);
    el.setAttribute('aria-describedby', 'tip');
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8);
    const top = r.top - h - 8 > 8 ? r.top - h - 8 : r.bottom + 8;
    tip.style.left = `${left}px`; tip.style.top = `${top}px`;
  };
  // Hover is for a mouse only: a finger's tap sends the same events, and a leave right after them.
  document.addEventListener('pointerover', (e) => { const t = word(e); if (t && e.pointerType === 'mouse') show(t); });
  document.addEventListener('pointerout', (e) => { if (word(e) && e.pointerType === 'mouse') hide(); });
  document.addEventListener('focusin', (e) => { const t = word(e); t ? show(t) : hide(); });
  // A tap focuses the word and then clicks it, so the click mustn't undo what the focus did.
  document.addEventListener('pointerdown', (e) => { again = e.pointerType !== 'mouse' && !!of && of === word(e); }, true);
  document.addEventListener('click', (e) => { const t = word(e); !t || (e.detail ? again : of === t) ? hide() : show(t); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  addEventListener('scroll', hide, { passive: true });
}

/* Copy buttons: <button data-copy="#id or text"> */
document.addEventListener('click', async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-copy]');
  if (!b) return;
  const v = b.dataset.copy!;
  const text = v.startsWith('#') ? document.querySelector(v)?.textContent?.trim() ?? '' : v === 'url' ? location.href : v;
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copy was blocked here. Select the text and copy it yourself.'); }
});

/* Offline support where allowed (never inside an embedded frame). */
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window) {
  addEventListener('load', () => navigator.serviceWorker.register(link('/sw.js')).catch(() => {}));
}

/* Shortlist: minors you're considering, kept on this device. */
{
  const key = 'mm:shortlist';
  const get = (): string[] => { try { return JSON.parse(store.get(key) || '[]'); } catch { return []; } };
  const sync = () => document.querySelectorAll<HTMLButtonElement>('[data-shortlist]').forEach((b) => {
    const on = get().includes(b.dataset.shortlist!);
    b.setAttribute('aria-pressed', String(on));
    const s = b.querySelector('span'); if (s) s.textContent = on ? 'Shortlisted' : 'Shortlist';
  });
  sync();
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-shortlist]');
    if (!b) return;
    const id = b.dataset.shortlist!, list = get();
    const next = list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
    store.set(key, JSON.stringify(next)); sync();
    toast(next.includes(id) ? 'Added to your shortlist. Compare it in Plan.' : 'Removed from your shortlist');
  });
}

/* My links: personal bookmarks per minor or course, never uploaded anywhere. */
document.querySelectorAll<HTMLFormElement>('form[data-mylinks]').forEach((f) => {
  const key = 'mm:links:' + f.dataset.mylinks;
  const ul = f.querySelector('.ml-list')!;
  const get = (): { u: string; t: string }[] => { try { return JSON.parse(store.get(key) || '[]'); } catch { return []; } };
  const render = () => {
    ul.textContent = '';
    get().forEach((l, i) => {
      const li = document.createElement('li'); li.className = 'row';
      const a = document.createElement('a'); a.href = l.u; a.textContent = l.t || l.u; a.rel = 'noopener noreferrer'; a.target = '_blank';
      const x = document.createElement('button'); x.type = 'button'; x.className = 'btn ghost small'; x.textContent = 'Remove'; x.setAttribute('aria-label', `Remove ${l.t || l.u}`);
      x.onclick = () => { const v = get(); v.splice(i, 1); store.set(key, JSON.stringify(v)); render(); };
      li.append(a, x); ul.append(li);
    });
  };
  render();
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = new FormData(f), u = String(d.get('u') || '').trim(), t = String(d.get('t') || '').trim();
    if (!/^https?:\/\//i.test(u)) { toast('Links must start with http:// or https://'); return; }
    store.set(key, JSON.stringify([...get(), { u, t }])); f.reset(); render(); toast('Saved on this device');
  });
});

/* Account chip: shows the signed-in handle from a small cache, without loading the sign-in library. */
{
  const chip = document.querySelector<HTMLAnchorElement>('[data-acct]');
  const paint = (me: { handle: string; unread?: number } | null) => {
    if (!chip) return;
    const label = chip.querySelector('span')!;
    if (me) {
      chip.href = link('/community/me/');
      chip.classList.add('in');
      label.textContent = me.handle;
      const n = me.unread || 0;
      n ? chip.setAttribute('data-n', n > 9 ? '9+' : String(n)) : chip.removeAttribute('data-n');
      chip.setAttribute('aria-label', `Your account: ${me.handle}${n ? `, ${n} new` : ''}`);
    } else {
      chip.href = link(`/community/signin/?next=${encodeURIComponent(location.pathname + location.search)}`);
      chip.classList.remove('in');
      label.textContent = 'Sign in';
      chip.removeAttribute('data-n');
      chip.setAttribute('aria-label', 'Sign in');
    }
  };
  const cached = () => {
    try { return /(?:^|;\s*)mm-in=[^;]/.test(document.cookie) ? JSON.parse(store.get('mm:me') || 'null') : null; } catch { return null; }
  };
  if (chip) {
    paint(cached());
    addEventListener('mm:session', (e) => paint((e as CustomEvent).detail));
    addEventListener('storage', (e) => { if (e.key === 'mm:me') paint(cached()); });
  }
}

/* The menus that slide sideways on a phone: when the keyboard reaches a tab that's half out of sight, slide it in. Browsers leave it there. */
document.addEventListener('focusin', (e) => {
  const tab = e.target as HTMLElement, bar = tab.closest<HTMLElement>('.cm-sub-in, .jump-in');
  if (!bar || !tab.matches(':focus-visible')) return; // a finger or mouse is already on it, and moving it would lose the press
  const t = tab.getBoundingClientRect(), b = bar.getBoundingClientRect(), air = 28;
  if (t.left < b.left) bar.scrollLeft += t.left - b.left - air;
  else if (t.right > b.right) bar.scrollLeft += t.right - b.right + air;
});

/* The ride: the strip, row or link you press opens into its minor's coloured board, where the browser can animate between pages. */
{
  const rides = '.metro-pick, .mcard, .nb-list a, .pn a, .lines a, .rideable';
  const named = new Set<HTMLElement>();
  const name = (el: HTMLElement, n: string) => { (el.style as any).viewTransitionName = n; named.add(el); };
  addEventListener('pageswap', (e) => {
    const to = (e as any).activation?.entry?.url as string | undefined;
    if (!(e as any).viewTransition || !to) return;
    const path = new URL(to).pathname;
    if (!/\/minors\/[^/]+\//.test(path)) return;
    const seen = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return !!r.height && r.bottom > 0 && r.top < innerHeight; };
    // From one minor to the next: its own board changes colour if you can see it, or else it hands over to the link you pressed.
    const board = document.querySelector<HTMLElement>('.mhero');
    if (board && seen(board)) return;
    if (board) name(board, 'none');
    const on = [...document.querySelectorAll<HTMLAnchorElement>(rides)].find((a) => !a.hidden && a.pathname === path && seen(a));
    if (on) name(on, 'line');
  });
  // Coming back from the browser's memory: everything gets its own name back.
  addEventListener('pageshow', () => { named.forEach((el) => { (el.style as any).viewTransitionName = ''; }); named.clear(); });
}
