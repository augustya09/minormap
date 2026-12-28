import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { fitNow } from '../lib/fit';
import { NAME } from '../lib/address.mjs';
import { OLD } from '../lib/old-links';
import { semesters, autoPlan, check, unitsBySem, type Need, type Placement, type PlanCourse, type Sem } from '../lib/planner';
import { electivesNeeded } from '../lib/standing';
import { longOf, pieces, ruleOf, runsAt, unpack, type Packed } from '../lib/runs';
import { Options, copy, firstOf, ink, store, toast, useHash } from './util';

type Opts = { years: 4 | 5; from: string; ps2: string | null; summers: boolean; cap: number };
type Props = { minors: Card[]; titles: Record<string, string>; tables: Packed; prereqs: Record<string, Need[]> };
const DEFAULTS: Opts = { years: 4, from: '2-1', ps2: '4-1', summers: false, cap: 6 };
const CAMPUS = 'Pilani';
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const ALL_SEMS = (o: Opts) => semesters({ years: o.years, ps2: null, from: '1-1', summers: o.summers });

const isCore = (m: Card, code: string) => m.core.some((s) => s.options.some((o) => o.code === code));
const codesOf = (m: Card) => [...m.core, ...m.electives].flatMap((s) => s.options.map((c) => c.code));

const short = (code: string) => code.toLowerCase().replace(' ', '');

/** The plan in a shared link: #minor--options--courses, each course with its semester at the end: "csf3201". Before 28 Dec 2026
    a link gave a course's place in the minor's list instead, in two figures, and options could end with a campus, which is ignored. */
function fromLink(hash: string, m?: Card): { opts: Opts; sel: string[]; plan: Placement } | null {
  const [, o, p] = hash.split('--');
  if (!m || !o || p === undefined) return null;
  try {
    const all = ALL_SEMS({ years: +o[0] as 4 | 5, summers: o[3] === '1' } as Opts), codes = codesOf(m);
    const opts: Opts = { years: (+o[0] as 4 | 5) || 4, from: all[B36.indexOf(o[1])]?.id ?? '2-1', ps2: o[2] === 'z' ? null : all[B36.indexOf(o[2])]?.id ?? null, summers: o[3] === '1', cap: B36.indexOf(o[4]) || 6 };
    const s = semesters(opts), sel: string[] = [], plan: Placement = {}, was = OLD[m.id]?.split('|') ?? [];
    const pairs = /^\d/.test(p) ? (p.match(/.{3}/g) ?? []).map((x) => [was[B36.indexOf(x[0]) * 36 + B36.indexOf(x[1])], x[2]]) : p.split('-').map((x) => [codes.find((c) => short(c) === x.slice(0, -1)), x.slice(-1)]);
    for (const [code, sem] of pairs) if (code && sem && codes.includes(code)) { sel.push(code); plan[code] = sem === 'z' ? null : s[B36.indexOf(sem)]?.id ?? null; }
    return { opts, sel, plan };
  } catch { return null; }
}

export default function Roadmap({ minors, titles, tables, prereqs }: Props) {
  const timetables = useMemo(() => unpack(tables, Object.keys(titles)), []);
  const at = (c: string) => runsAt(c, CAMPUS, timetables);
  const planCourse = (mn: Card, c: string): PlanCourse =>
    ({ code: c, u: [...mn.core, ...mn.electives].flatMap((s) => s.options).find((x) => x.code === c)?.u ?? 3, requires: prereqs[c], core: isCore(mn, c), ...ruleOf(at(c)) });
  /** An example set: the fewest courses that meet the minimum, the same as in the fit checker. */
  const suggest = (mn: Card) => fitNow({ minor: mn, overlap: new Set(store.get<string[]>('mm:overlap', [])), isCS: store.get('mm:cs', false) }, (c) => !!ruleOf(at(c)).gap).chosen.map((c) => c.code);
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const [id, setId] = useState(() => firstOf(minors, hash.split('--')[0]));
  const m = byId[id];
  /** The courses chosen last time that are still in the minor, or null. */
  const kept = (mn: Card) => { const own = codesOf(mn), was = store.get<string[] | null>(`mm:plan-sel:${mn.id}`, null)?.filter((c) => own.includes(c)); return was?.length ? was : null; };
  const [linked] = useState(() => fromLink(hash, byId[hash.split('--')[0]]));
  const [opts, setOpts] = useState<Opts>(() => linked?.opts ?? { ...DEFAULTS, ...store.get<Partial<Opts>>('mm:plan-opts', {}) });
  const sems = useMemo(() => semesters({ years: opts.years, ps2: opts.ps2, from: opts.from, summers: opts.summers }), [opts]);
  const [sel, setSel] = useState<string[]>(() => linked?.sel ?? kept(m) ?? suggest(m));
  // True while the electives are ones we filled in, not ones the student picked.
  const [example, setExample] = useState<boolean>(() => !linked && store.get(`mm:plan-eg:${m.id}`, !kept(m)));
  const [choosing, setChoosing] = useState(false);
  const [more, setMore] = useState(false);
  const [hist, setHist] = useState<{ past: Placement[]; now: Placement; future: Placement[] }>(() => {
    // Open mid-use: a minor with no saved plan starts laid out, ready to adjust.
    const saved = linked?.plan ?? store.get<Placement>(`mm:plan:${m.id}`, {});
    return { past: [], now: linked || Object.values(saved).some(Boolean) ? saved : autoPlan(sel.map((c) => planCourse(m, c)), sems, opts.cap), future: [] };
  });
  const plan = hist.now;
  const [picked, setPicked] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ code: string; x: number; y: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (linked) toast('Loaded the plan from the link');
    // Another plan's link, followed while this page is open, changes only what comes after the #.
    const again = () => location.reload();
    addEventListener('hashchange', again); return () => removeEventListener('hashchange', again);
  }, []);

  const courses: PlanCourse[] = useMemo(() => sel.map((c) => planCourse(m, c)), [sel, m.id]);
  const warnings = useMemo(() => check(courses, sems, opts.cap, plan, CAMPUS), [courses, sems, opts.cap, plan]);
  const units = unitsBySem(courses, sems, plan);
  const bad = new Set(warnings.filter((w) => w.level === 'error' && w.code && w.text.indexOf("isn't placed") < 0).map((w) => w.code));

  // Persist, and keep the link in sync so it can be shared.
  useEffect(() => {
    store.set('mm:plan-minor', m.id); store.set('mm:plan-opts', opts); store.set(`mm:plan-sel:${m.id}`, sel); store.set(`mm:plan:${m.id}`, plan); store.set(`mm:plan-eg:${m.id}`, example);
    const all = ALL_SEMS(opts);
    const o = `${opts.years}${B36[all.findIndex((s) => s.id === opts.from)]}${opts.ps2 ? B36[all.findIndex((s) => s.id === opts.ps2)] : 'z'}${opts.summers ? 1 : 0}${B36[opts.cap]}`;
    const p = sel.map((c) => { const si = sems.findIndex((s) => s.id === plan[c]); return short(c) + (si < 0 ? 'z' : B36[si]); }).join('-');
    setHash(`${m.id}--${o}--${p}`);
  }, [m.id, opts, sel, plan, example]);

  const commit = (next: Placement) => setHist((h) => ({ past: [...h.past.slice(-49), h.now], now: next, future: [] }));
  const undo = () => setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h));
  const redo = () => setHist((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h));
  const move = (code: string, sem: string | null) => { if (plan[code] !== sem) commit({ ...plan, [code]: sem }); setPicked(null); };

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      if (e.key === 'Escape') setPicked(null);
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);

  const switchMinor = (nid: string) => {
    const nm = byId[nid];
    setId(nid);
    const s = kept(nm) ?? suggest(nm);
    const saved = store.get<Placement>(`mm:plan:${nid}`, {});
    const cs = s.map((c) => planCourse(nm, c));
    setExample(store.get(`mm:plan-eg:${nid}`, !kept(nm)));
    setSel(s); setHist({ past: [], now: Object.values(saved).some(Boolean) ? saved : autoPlan(cs, sems, opts.cap), future: [] }); setPicked(null);
  };
  const auto = (keep: boolean) => commit(autoPlan(courses, sems, opts.cap, keep ? Object.fromEntries(Object.entries(plan).filter(([c, s]) => s && sems.some((x) => x.id === s && !x.locked) && sel.includes(c))) : {}));

  // Requirement check for the selected set (simple form; the fit checker does the full overlap maths).
  const coreCodes = m.core.map((s) => s.options.find((c) => sel.includes(c.code)));
  const elec = sel.filter((c) => !isCore(m, c));
  const uOf = (c: string) => courses.find((x) => x.code === c)?.u ?? 0;
  const totalU = sel.reduce((a, c) => a + uOf(c), 0);
  const pools = Object.entries(m.atLeast ?? {}).map(([name, n]) => ({ name, n, on: m.electives.filter((s) => s.pool === name && s.options.some((c) => sel.includes(c.code))).length }));
  const okSet = coreCodes.every(Boolean) && elec.length >= electivesNeeded(m) && pools.every((p) => p.on >= p.n) && sel.length >= m.requirement.courses && totalU >= m.requirement.units;
  const wants = `Needs ${m.requirement.courses} courses and ${m.requirement.units} units, with every core course and ${electivesNeeded(m)} electives${pools.length ? `, at least ${pools.map((p) => `${p.n} in ${p.name.toLowerCase()}`).join(' and ')}` : ''}`;
  const toggleSel = (code: string, slotCodes?: string[]) => {
    let next = slotCodes ? [...sel.filter((c) => !slotCodes.includes(c)), code] : sel.includes(code) ? sel.filter((c) => c !== code) : [...sel, code];
    setSel(next);
    if (!isCore(m, code)) setExample(false);
    if (!next.includes(code)) commit(Object.fromEntries(Object.entries(plan).filter(([c]) => c !== code)));
  };

  // What-if: how many problems would each PS-2 choice cause with the current plan?
  const ps2Options = ALL_SEMS(opts).filter((s) => s.parity !== 'summer' && s.id >= '3-1');
  const whatIf = ps2Options.map((s) => {
    const ss = semesters({ years: opts.years, ps2: s.id, from: opts.from, summers: opts.summers });
    return { s, n: check(courses, ss, opts.cap, plan).filter((w) => w.text.includes('PS-2')).length };
  });

  const onPointerDown = (e: PointerEvent, code: string) => {
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement; const r = el.getBoundingClientRect();
    const start = { x: e.clientX, y: e.clientY };
    let active = false;
    const mv = (ev: PointerEvent) => {
      if (!active && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8) return;
      active = true; ev.preventDefault();
      setDrag({ code, x: ev.clientX, y: ev.clientY, ox: start.x - r.left, oy: start.y - r.top });
    };
    const up = (ev: PointerEvent) => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      if (!active) return;
      setDrag(null);
      const col = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => (x as HTMLElement).dataset?.sem !== undefined) as HTMLElement | undefined;
      if (col) move(code, col.dataset.sem || null);
      (window as any).__mmDragged = Date.now();
    };
    addEventListener('pointermove', mv, { passive: false }); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  const onCardKey = (e: KeyboardEvent, code: string) => {
    const i = sems.findIndex((s) => s.id === plan[code]);
    if (e.key === 'ArrowRight' && i < sems.length - 1) { e.preventDefault(); move(code, sems[i + 1].id); refocus(code); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); move(code, i > 0 ? sems[i - 1].id : null); refocus(code); }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); move(code, null); refocus(code); }
  };
  const refocus = (code: string) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-card="${code}"]`)?.focus());

  const card = (code: string) => {
    const c = courses.find((x) => x.code === code)!;
    return (
      <li key={code}>
        <button type="button" class={`rm-card${c.gap ? ' off' : ''}${picked === code ? ' on' : ''}${bad.has(code) ? ' bad' : ''}${drag?.code === code ? ' ghosted' : ''}`} data-card={code}
          aria-pressed={picked === code} aria-label={`${code} ${titles[code]}, ${c.u} units. ${plan[code] ? `In ${plan[code]}` : 'Not placed'}. Arrow keys move it between semesters.`}
          onClick={() => { if (Date.now() - ((window as any).__mmDragged || 0) < 200) return; setPicked(picked === code ? null : code); }}
          onKeyDown={(e) => onCardKey(e as any, code)} onPointerDown={(e) => onPointerDown(e as any, code)}>
          <span class="rm-code">{code}</span>
          <span class="rm-t">{titles[code]}</span>
          <span class="rm-meta">{c.gap ? 'Not running now' : longOf(at(code))}{c.requires?.length ? `, after ${c.requires.map((n) => n.say).join(' and ')}` : ''}</span>
        </button>
      </li>
    );
  };
  const unknown = sel.filter((c) => !prereqs[c]);
  const unplaced = sel.filter((c) => !plan[c] || !sems.some((s) => s.id === plan[c]));

  const asText = () => [`${m.name} minor plan (${NAME})`, ...sems.map((s) => `${s.label}${s.locked ? ' (PS-2)' : ''}: ${sel.filter((c) => plan[c] === s.id).map((c) => `${c} ${titles[c]}`).join('; ') || '—'}`), unplaced.length ? `Not placed: ${unplaced.join(', ')}` : '', `Link: ${location.href}`].filter(Boolean).join('\n');

  /** What the student picked up and hasn't put down: with a finger, a mouse or the Enter key. */
  const held = drag?.code ?? picked;

  return (
    <div class="rm" style={ink(m)}>
      <div class="rm-bar">
        <div class="field"><label for="rm-m">Minor</label>
          <select id="rm-m" value={m.id} onChange={(e) => switchMinor((e.target as HTMLSelectElement).value)}><Options minors={minors} /></select></div>
        <div class="field"><label for="rm-p">PS-2 semester</label>
          <select id="rm-p" value={opts.ps2 ?? ''} onChange={(e) => setOpts({ ...opts, ps2: (e.target as HTMLSelectElement).value || null })}><option value="">Not decided, or none</option>{ps2Options.map((s) => <option value={s.id}>{s.label}</option>)}</select></div>
        <button class="btn ghost" type="button" aria-expanded={more} aria-controls="rm-more" onClick={() => setMore(!more)}>{more ? 'Fewer options' : 'More options'}</button>
      </div>
      <div class="rm-bar" id="rm-more" hidden={!more}>
        <div class="field"><label for="rm-y">Degree length</label>
          <select id="rm-y" value={opts.years} onChange={(e) => setOpts({ ...opts, years: +(e.target as HTMLSelectElement).value as 4 | 5 })}><option value="4">4 years (single degree)</option><option value="5">5 years (dual degree)</option></select></div>
        <div class="field"><label for="rm-f">Starting from</label>
          <select id="rm-f" value={opts.from} onChange={(e) => setOpts({ ...opts, from: (e.target as HTMLSelectElement).value })}>{ALL_SEMS(opts).filter((s) => s.parity !== 'summer').map((s) => <option value={s.id}>{s.label}</option>)}</select></div>
        <div class="field"><label for="rm-c">Minor units per semester: <strong>{opts.cap}</strong></label>
          <input id="rm-c" type="range" min="3" max="12" step="1" value={opts.cap} onInput={(e) => setOpts({ ...opts, cap: +(e.target as HTMLInputElement).value })} /></div>
        <label class="check"><input type="checkbox" checked={opts.summers} onChange={(e) => setOpts({ ...opts, summers: (e.target as HTMLInputElement).checked })} /><span>Show summer terms</span></label>
      </div>

      <details class="rm-sel" open={choosing} onToggle={(e) => setChoosing((e.target as HTMLDetailsElement).open)}>
        <summary>{sel.length} courses, {totalU} units <span class={okSet ? 'ok-t' : 'bad-t'}>{okSet ? 'Meets the minimum' : wants}</span><span class="rm-ch">{choosing ? 'Done' : 'Change courses'}</span></summary>
        <div class="rm-sel-b">
          <div><h2>Core courses</h2>{m.core.map((s, k) => (
            <fieldset><legend class={s.options.length > 1 ? 'muted' : 'sr-only'}>{s.options.length > 1 ? 'Any one of these' : `Core ${k + 1}`}</legend>{s.options.map((c) => (
              <label class="check"><input type={s.options.length > 1 ? 'radio' : 'checkbox'} name={`core-${k}`} checked={sel.includes(c.code)} onChange={() => (s.options.length > 1 ? toggleSel(c.code, s.options.map((o) => o.code)) : toggleSel(c.code))} /><span><code>{c.code}</code> {titles[c.code]} <span class="muted">{longOf(at(c.code))}</span></span></label>
            ))}</fieldset>
          ))}</div>
          <div id="rm-elec"><h2>Electives</h2>
            <div class="rm-el">{m.electives.flatMap((s) => s.options.map((c) => (
              <label class="check"><input type="checkbox" checked={sel.includes(c.code)} onChange={() => toggleSel(c.code)} /><span><code>{c.code}</code> {titles[c.code]} <span class="muted">{[c.u !== 3 && `${c.u} units`, s.pool, c.kind === 'project' && 'project', longOf(at(c.code))].filter(Boolean).join(', ')}</span></span></label>
            )))}</div>
          </div>
        </div>
      </details>
      {example && elec.length > 0 && !choosing && <p class="rm-eg muted">The {elec.length} electives are only examples.</p>}

      <div class="rm-board" role="region" aria-label="Semester board" tabindex={0}>
        {sems.map((s: Sem) => {
          const u = units[s.id] ?? 0;
          return (
            <section class={`rm-col${s.locked ? ' locked' : ''}${held ? ' target' : ''}`} data-sem={s.id} aria-label={`${s.label}${s.locked ? ', PS-2' : ''}, ${u} minor units`}
              onClick={(e) => { if (picked && !(e.target as HTMLElement).closest('.rm-card')) move(picked, s.id); }}>
              <header><strong>{s.label}</strong><span class={u > opts.cap ? 'bad-t' : 'muted'}>{u > 0 && `${u} unit${u === 1 ? '' : 's'}`}</span></header>
              {s.locked && <p class="rm-lock">Away on PS-2</p>}
              <ul>{sel.filter((c) => plan[c] === s.id).map(card)}</ul>
              {picked && plan[picked] !== s.id && <p class="rm-drop">Move {picked} here</p>}
            </section>
          );
        })}
      </div>
      {(unplaced.length > 0 || held) && (
        <section class={`rm-tray${held && plan[held] ? ' target' : ''}`} data-sem="" aria-label="Not placed yet" onClick={(e) => { if (picked && !(e.target as HTMLElement).closest('.rm-card, .btn')) move(picked, null); }}>
          <header><strong>Not placed</strong>{unplaced.length > 0 ? <button class="btn ghost" type="button" onClick={() => auto(true)}>Place {unplaced.length === 1 ? 'it' : 'them'} for me</button> : <span class="muted">Put {held} here to take it off the plan</span>}</header>
          <ul>{unplaced.map(card)}</ul>
        </section>
      )}
      <p class="muted rm-help">Drag a course to another semester, or tap it and then tap where it should go.</p>
      <div class="row rm-act">
        <button class="btn ghost" type="button" onClick={() => auto(false)}>Lay it out again</button>
        <button class="btn ghost" type="button" onClick={() => copy(location.href, 'Link copied. It opens this exact plan.')}>Copy link</button>
        <button class="btn ghost" type="button" onClick={() => copy(asText(), 'Plan copied as text')}>Copy as text</button>
        {hist.past.length > 0 && <button class="btn ghost" type="button" onClick={undo} aria-keyshortcuts="Control+Z">Undo</button>}
        {hist.future.length > 0 && <button class="btn ghost" type="button" onClick={redo} aria-keyshortcuts="Control+Shift+Z">Redo</button>}
      </div>

      <section class="rm-checks" aria-labelledby="rm-ch">
        <h2 id="rm-ch">Checks</h2>
        <div class="rm-foot">
          {warnings.length === 0 ? <p class="note ok">No clashes with PS-2, the timetables or your unit limit.</p> : (
            <ul class="rm-w">{warnings.map((w) => <li class={`note ${w.level === 'error' ? 'err' : ''}`}>{pieces(w.text).map((t, i) => (i % 2 ? <span class="nw">{t}</span> : t))}</li>)}</ul>
          )}
          <p class="muted">{unknown.length > 0 && <>BITS's bulletin doesn't say what you need before {unknown.length === sel.length ? 'any of these' : unknown.map((c, i) => <>{i > 0 && (i === unknown.length - 1 ? ' or ' : ', ')}<code>{c}</code></>)}, so look {unknown.length === 1 ? 'it' : 'them'} up in AUGSD's list of prerequisites. </>}Semesters come from {CAMPUS}'s timetables and can change.</p>
          <details>
            <summary>What if PS-2 moves?</summary>
            <ul class="rm-what">{whatIf.map(({ s, n }) => (
              <li><button type="button" class="chip" aria-pressed={opts.ps2 === s.id} onClick={() => setOpts({ ...opts, ps2: s.id })}>PS-2 in {s.label}</button> <span class={n ? 'bad-t' : 'ok-t'}>{n ? `${n} course${n > 1 ? 's' : ''} to move` : 'No clashes'}</span></li>
            ))}</ul>
          </details>
        </div>
      </section>

      {drag && (
        <div class="rm-ghost" style={{ left: `${drag.x - drag.ox}px`, top: `${drag.y - drag.oy}px` }} aria-hidden="true">
          <span class="rm-code">{drag.code}</span><span class="rm-t">{titles[drag.code]}</span>
        </div>
      )}
    </div>
  );
}
