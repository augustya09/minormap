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

export function toast(msg: string) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout((t as any)._h);
  (t as any)._h = setTimeout(() => t.classList.remove('on'), 2600);
}
(window as any).mmToast = toast;

/* Theme: light or dark, kept on this device. */
document.getElementById('theme')?.addEventListener('click', () => {
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  store.set('mm:theme', (root.dataset.theme = dark ? 'light' : 'dark'));
});

/* A link to one line of a page opens it, and whatever it's folded inside. */
{
  const show = () => {
    const at = document.getElementById(location.hash.slice(1)), line = at?.closest<HTMLElement>('.ln') ?? at;
    if (!line?.closest('details')) return;
    for (let d = line.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    line.scrollIntoView({ block: 'start', behavior: 'instant' });
  };
  show();
  addEventListener('hashchange', show);
}

/* Search */
{
  const dlg = document.getElementById('palette') as HTMLDialogElement | null;
  const q = document.getElementById('pal-q') as HTMLInputElement | null;
  const list = document.getElementById('pal-list')!;
  const foot = document.getElementById('pal-foot')!, hint = foot.textContent!;
  let docs: Doc[] | null = null;
  let sel = 0;
  const kinds: Record<string, string> = { minor: 'Minor', course: 'Course', term: 'Term', rule: 'Rule', tool: 'Tool', paper: 'Past papers' };
  const recent = (): Doc[] => { try { return JSON.parse(store.get('mm:recent') || '[]'); } catch { return []; } };
  const keys = matchMedia('(hover: hover)').matches ? ' Use ↑ ↓ and Enter.' : ''; // of no use without a keyboard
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
      const k = document.createElement('span'); k.className = 'k'; k.textContent = kinds[d.k] ?? '';
      a.append(t, k);
      a.addEventListener('click', () => store.set('mm:recent', JSON.stringify([d, ...recent().filter((r) => r.u !== d.u)].slice(0, 6))));
      li.append(a); list.append(li);
    });
    foot.textContent = heading ?? (items.length ? `${items.length} result${items.length > 1 ? 's' : ''}.${keys}` : 'Nothing found. Try a course code, such as ECON F212.');
  };
  const run = () => {
    if (!docs || !q) return;
    if (!q.value.trim()) { const r = recent(); return render(r, r.length ? 'Recent' : hint); }
    render(search(docs, q.value));
  };
  const open = async () => {
    if (!dlg || !q || dlg.open) return;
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

  addEventListener('keydown', (e) => {
    const slash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !(e.target as HTMLElement).closest('input, textarea, select, [contenteditable]');
    if (slash || (e.key === 'k' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); open(); }
  });
}

/* What a BITS term means, on any element with data-term. */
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

/* Offline support where allowed (never inside an embedded frame). */
if ('serviceWorker' in navigator && location.protocol === 'https:' && window.top === window) {
  addEventListener('load', () => navigator.serviceWorker.register(link('/sw.js')).catch(() => {}));
}

/* My links: personal bookmarks per minor or course, never uploaded anywhere. */
document.querySelectorAll<HTMLFormElement>('form[data-mylinks]').forEach((f) => {
  const key = 'mm:links:' + f.dataset.mylinks;
  const ul = f.parentElement!.querySelector('.ml-list')!;
  const web = (u: unknown) => /^https?:\/\//i.test(String(u));
  const get = (): { u: string; t: string }[] => { try { return JSON.parse(store.get(key) || '[]').filter((l: any) => web(l?.u)); } catch { return []; } };
  const render = () => {
    ul.textContent = '';
    get().forEach((l, i) => {
      const li = document.createElement('li'); li.className = 'row';
      const a = document.createElement('a'); a.href = l.u; a.textContent = l.t || l.u; a.rel = 'noopener noreferrer'; a.target = '_blank';
      const x = document.createElement('button'); x.type = 'button'; x.className = 'linkish'; x.textContent = 'Remove'; x.setAttribute('aria-label', `Remove ${l.t || l.u}`);
      x.onclick = () => { const v = get(); v.splice(i, 1); store.set(key, JSON.stringify(v)); render(); };
      li.append(a, x); ul.append(li);
    });
  };
  render();
  if (get().length) f.closest('details')!.open = true;
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = new FormData(f), u = String(d.get('u') || '').trim(), t = String(d.get('t') || '').trim();
    if (!web(u)) { toast('Links must start with http:// or https://'); return; }
    store.set(key, JSON.stringify([...get(), { u, t }])); f.reset(); render(); toast('Saved on this device');
  });
});
