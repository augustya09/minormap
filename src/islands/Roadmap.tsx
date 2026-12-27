import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { fit } from '../lib/fit';
import { semesters, autoPlan, check, unitsBySem, type Placement, type PlanCourse, type Sem } from '../lib/planner';
import { longOf, pieces, ruleOf, runsAt, unpack, type Packed, type Rule } from '../lib/runs';
import { store, useHash, Badge, link, slug, copy, toast } from './util';

type Opts = { years: 4 | 5; from: string; ps2: string | null; summers: boolean; cap: number; campus: string };
type Props = { minors: Card[]; titles: Record<string, string>; tables: Packed; goa: Record<string, 'odd' | 'even'>; prereqs: Record<string, string[]> };
const DEFAULTS: Opts = { years: 4, from: '2-1', ps2: '4-1', summers: false, cap: 6, campus: 'Pilani' };
const CAMPUSES = ['Pilani', 'Hyderabad', 'Goa']; // the order is part of shared links, so only add to the end
const B36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const ALL_SEMS = (o: Opts) => semesters({ years: o.years, ps2: null, from: '1-1', summers: o.summers });

const isCore = (m: Card, code: string) => m.core.some((s) => s.options.some((o) => o.code === code));

export default function Roadmap({ minors, titles, tables, goa, prereqs }: Props) {
  const timetables = useMemo(() => unpack(tables, Object.keys(titles)), []);
  const ruleAt = (c: string, campus: string): Rule => campus !== 'Goa' ? ruleOf(runsAt(c, campus, timetables))
    : goa[c] ? { offered: goa[c], why: `the handbook says Goa runs it in ${goa[c]} semesters` } : {};
  const planCourse = (mn: Card, c: string, campus: string): PlanCourse =>
    ({ code: c, u: [...mn.core, ...mn.electives].flatMap((s) => s.options).find((x) => x.code === c)?.u ?? 3, requires: prereqs[c], core: isCore(mn, c), ...ruleAt(c, campus) });
  // There are no timetables for Goa, so there "running" means running at one of the other two.
  const running = (c: string, campus: string) => (campus === 'Goa' ? CAMPUSES.slice(0, 2) : [campus]).some((x) => !ruleAt(c, x).gap);
  /** An example set: the fewest courses that meet the minimum, from what's running if that's enough. */
  const suggest = (mn: Card, campus: string) => {
    const on = (o: { code: string }) => running(o.code, campus);
    const student = { overlap: new Set(store.get<string[]>('mm:overlap', [])), isCS: store.get('mm:cs', false) };
    const live = {
      ...mn,
      core: mn.core.map((s) => (s.options.some(on) ? { ...s, options: s.options.filter(on) } : s)),
      electives: mn.electives.map((s) => ({ ...s, options: s.options.filter(on) })).filter((s) => s.options.length),
    };
    const f = fit({ minor: live, ...student });
    return (f.feasible ? f : fit({ minor: mn, ...student })).chosen.map((c) => c.code);
  };
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const [id, setId] = useState(() => { const h = hash.split('--')[0]; return byId[h] ? h : store.get('mm:plan-minor', '') || store.get<string[]>('mm:shortlist', [])[0] || 'data-science'; });
  const m = byId[id] ?? minors[0];
  const flat = useMemo(() => [...m.core, ...m.electives].flatMap((s) => s.options.map((c) => c.code)), [m.id]);
  const [opts, setOpts] = useState<Opts>(() => ({ ...DEFAULTS, ...store.get<Partial<Opts>>('mm:plan-opts', {}) }));
  const sems = useMemo(() => semesters({ years: opts.years, ps2: opts.ps2, from: opts.from, summers: opts.summers }), [opts]);
  const [sel, setSel] = useState<string[]>(() => store.get<string[] | null>(`mm:plan-sel:${m.id}`, null) ?? suggest(m, opts.campus));
  // True while the electives are ones we filled in, not ones the student picked.
  const [example, setExample] = useState<boolean>(() => store.get(`mm:plan-eg:${m.id}`, !store.get(`mm:plan-sel:${m.id}`, null)));
  const [choosing, setChoosing] = useState(false);
  const [hist, setHist] = useState<{ past: Placement[]; now: Placement; future: Placement[] }>(() => ({ past: [], now: store.get(`mm:plan:${m.id}`, {}), future: [] }));
  const plan = hist.now;
  const [picked, setPicked] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ code: string; x: number; y: number; ox: number; oy: number } | null>(null);
  const loaded = useRef(false);

  // Load a shared plan from the link once: #minor--opts--pairs
  useEffect(() => {
    if (loaded.current) return; loaded.current = true;
    const [h, o, p] = hash.split('--');
    if (!byId[h] || !o || p === undefined) {
      // Open mid-use: a minor with no saved plan starts laid out, ready to adjust.
      if (!Object.values(plan).some(Boolean)) setHist({ past: [], now: autoPlan(courses, sems, opts.cap), future: [] });
      return;
    }
    try {
      const all = ALL_SEMS({ years: +o[0] as 4 | 5, summers: o[3] === '1' } as Opts);
      const next: Opts = { years: (+o[0] as 4 | 5) || 4, from: all[B36.indexOf(o[1])]?.id ?? '2-1', ps2: o[2] === 'z' ? null : all[B36.indexOf(o[2])]?.id ?? null, summers: o[3] === '1', cap: B36.indexOf(o[4]) || 6, campus: CAMPUSES[+(o[5] ?? 0)] ?? 'Pilani' };
      const s = semesters({ ...next, ps2: next.ps2 });
      const codes: string[] = []; const pl: Placement = {};
      for (let i = 0; i + 3 <= p.length; i += 3) {
        const code = byId[h] && [...byId[h].core, ...byId[h].electives].flatMap((x) => x.options.map((c) => c.code))[B36.indexOf(p[i]) * 36 + B36.indexOf(p[i + 1])];
        if (!code) continue;
        codes.push(code); pl[code] = p[i + 2] === 'z' ? null : s[B36.indexOf(p[i + 2])]?.id ?? null;
      }
      setOpts(next); setExample(false); setSel(codes); setHist({ past: [], now: pl, future: [] });
      toast('Loaded the plan from the link');
    } catch {}
  }, []);

  const courses: PlanCourse[] = useMemo(() => sel.map((c) => planCourse(m, c, opts.campus)), [sel, m.id, opts.campus]);
  const warnings = useMemo(() => check(courses, sems, opts.cap, plan, opts.campus), [courses, sems, opts.cap, plan]);
  const units = unitsBySem(courses, sems, plan);
  const bad = new Set(warnings.filter((w) => w.level === 'error' && w.code && w.text.indexOf("isn't placed") < 0).map((w) => w.code));

  // Persist, and keep the link in sync so it can be shared.
  useEffect(() => {
    store.set('mm:plan-minor', m.id); store.set('mm:plan-opts', opts); store.set(`mm:plan-sel:${m.id}`, sel); store.set(`mm:plan:${m.id}`, plan); store.set(`mm:plan-eg:${m.id}`, example);
    if (!loaded.current) return;
    const all = ALL_SEMS(opts);
    const o = `${opts.years}${B36[all.findIndex((s) => s.id === opts.from)]}${opts.ps2 ? B36[all.findIndex((s) => s.id === opts.ps2)] : 'z'}${opts.summers ? 1 : 0}${B36[opts.cap]}${CAMPUSES.indexOf(opts.campus)}`;
    const p = sel.map((c) => { const i = flat.indexOf(c); const si = sems.findIndex((s) => s.id === plan[c]); return B36[Math.floor(i / 36)] + B36[i % 36] + (si < 0 ? 'z' : B36[si]); }).join('');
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
    const s = store.get<string[] | null>(`mm:plan-sel:${nid}`, null) ?? suggest(nm, opts.campus);
    const saved = store.get<Placement>(`mm:plan:${nid}`, {});
    const cs = s.map((c) => planCourse(nm, c, opts.campus));
    setExample(store.get(`mm:plan-eg:${nid}`, !store.get(`mm:plan-sel:${nid}`, null)));
    setSel(s); setHist({ past: [], now: Object.values(saved).some(Boolean) ? saved : autoPlan(cs, sems, opts.cap), future: [] }); setPicked(null);
  };
  const switchCampus = (campus: string) => {
    setOpts({ ...opts, campus });
    if (!example) return; // the student's own courses stay where they put them, and the checks say what clashes
    const s = suggest(m, campus);
    setSel(s); commit(autoPlan(s.map((c) => planCourse(m, c, campus)), sems, opts.cap));
  };
  const auto = (keep: boolean) => commit(autoPlan(courses, sems, opts.cap, keep ? Object.fromEntries(Object.entries(plan).filter(([c, s]) => s && sems.some((x) => x.id === s && !x.locked) && sel.includes(c))) : {}));

  // Requirement check for the selected set (simple form; the fit checker does the full overlap maths).
  const coreCodes = m.core.map((s) => s.options.find((c) => sel.includes(c.code)));
  const elec = sel.filter((c) => !isCore(m, c));
  const uOf = (c: string) => courses.find((x) => x.code === c)?.u ?? 0;
  const totalU = sel.reduce((a, c) => a + uOf(c), 0);
  const okSet = coreCodes.every(Boolean) && elec.length >= 2 && sel.length >= m.requirement.courses && totalU >= m.requirement.units;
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
        <button type="button" class={`rm-card${picked === code ? ' on' : ''}${bad.has(code) ? ' bad' : ''}${drag?.code === code ? ' ghosted' : ''}`} data-card={code}
          aria-pressed={picked === code} aria-label={`${code} ${titles[code]}, ${c.u} units. ${plan[code] ? `In ${plan[code]}` : 'Not placed'}. Arrow keys move it between semesters.`}
          onClick={() => { if (Date.now() - ((window as any).__mmDragged || 0) < 200) return; setPicked(picked === code ? null : code); }}
          onKeyDown={(e) => onCardKey(e as any, code)} onPointerDown={(e) => onPointerDown(e as any, code)}>
          <span class="rm-code">{code}</span>
          <span class="rm-t">{titles[code]}</span>
          <span class="rm-meta">{c.u}u{c.offered && ` · Sem ${c.offered === 'odd' ? 1 : 2}`}{c.gap && <b class="rm-eg"> · not lately</b>}{c.requires?.length ? ` · after ${c.requires.join(', ')}` : ''}{example && !c.core && <b class="rm-eg"> · example</b>}</span>
        </button>
      </li>
    );
  };
  const unknown = sel.filter((c) => !prereqs[c]);
  /** Which semester, for the lists people choose from. We have no timetables for Goa. */
  const runsIn = (c: string) => (opts.campus === 'Goa' ? '' : ` · ${longOf(runsAt(c, opts.campus, timetables)).toLowerCase()}`);
  const goaKnown = sel.filter((c) => goa[c]);
  const unplaced = sel.filter((c) => !plan[c] || !sems.some((s) => s.id === plan[c]));

  const asText = () => [`${m.name} minor plan, ${opts.campus} (MinorMap)`, ...sems.map((s) => `${s.label}${s.locked ? ' (PS-2)' : ''}: ${sel.filter((c) => plan[c] === s.id).map((c) => `${c} ${titles[c]}`).join('; ') || '—'}`), unplaced.length ? `Not placed: ${unplaced.join(', ')}` : '', `Link: ${location.href}`].filter(Boolean).join('\n');

  return (
    <div class="rm" style={{ '--c': m.color } as any}>
      <div class="rm-bar">
        <div class="field"><label for="rm-m">Minor</label>
          <select id="rm-m" value={m.id} onChange={(e) => switchMinor((e.target as HTMLSelectElement).value)}>{minors.map((x) => <option value={x.id}>{x.name}</option>)}</select></div>
        <div class="field"><label for="rm-x">Campus</label>
          <select id="rm-x" value={opts.campus} onChange={(e) => switchCampus((e.target as HTMLSelectElement).value)}>{CAMPUSES.map((x) => <option>{x}</option>)}</select></div>
        <div class="field"><label for="rm-y">Degree length</label>
          <select id="rm-y" value={opts.years} onChange={(e) => setOpts({ ...opts, years: +(e.target as HTMLSelectElement).value as 4 | 5 })}><option value="4">4 years (single degree)</option><option value="5">5 years (dual degree)</option></select></div>
        <div class="field"><label for="rm-f">Starting from</label>
          <select id="rm-f" value={opts.from} onChange={(e) => setOpts({ ...opts, from: (e.target as HTMLSelectElement).value })}>{ALL_SEMS(opts).filter((s) => s.parity !== 'summer').map((s) => <option value={s.id}>{s.label}</option>)}</select></div>
        <div class="field"><label for="rm-p">PS-2 semester</label>
          <select id="rm-p" value={opts.ps2 ?? ''} onChange={(e) => setOpts({ ...opts, ps2: (e.target as HTMLSelectElement).value || null })}><option value="">Not decided / none</option>{ps2Options.map((s) => <option value={s.id}>{s.label}</option>)}</select></div>
        <div class="field"><label for="rm-c">Minor units per semester: <strong>{opts.cap}</strong></label>
          <input id="rm-c" type="range" min="3" max="12" step="1" value={opts.cap} onInput={(e) => setOpts({ ...opts, cap: +(e.target as HTMLInputElement).value })} /></div>
        <label class="check"><input type="checkbox" checked={opts.summers} onChange={(e) => setOpts({ ...opts, summers: (e.target as HTMLInputElement).checked })} /><span>Show summer terms</span></label>
      </div>

      {example && elec.length > 0 && (
        <div class="note rm-note"><div><strong>The {elec.length} electives here are examples.</strong> We picked them only because they meet the minimum with the fewest courses{elec.every((c) => running(c, opts.campus)) && ` and run at ${opts.campus === 'Goa' ? 'Pilani or Hyderabad' : opts.campus}`}. Swap in the ones you want.
          <div class="row"><button class="btn small" type="button" onClick={() => { setChoosing(true); requestAnimationFrame(() => document.getElementById('rm-elec')?.scrollIntoView({ block: 'center' })); }}>Choose my electives</button><button class="btn small ghost" type="button" onClick={() => setExample(false)}>Keep these</button></div></div></div>
      )}
      <details class="rm-sel" open={choosing} onToggle={(e) => setChoosing((e.target as HTMLDetailsElement).open)}>
        <summary><Badge c={m.color} line={m.line} /> <strong>{sel.length} courses, {totalU} units</strong> <span class={okSet ? 'ok-t' : 'bad-t'}>{okSet ? 'meets the minimum' : `needs ${m.requirement.courses} courses and ${m.requirement.units} units, with every core and 2+ electives`}</span> <span class="muted small">Change courses</span></summary>
        <div class="rm-sel-b">
          <div><h2 class="h-s">Core</h2>{m.core.map((s, k) => (
            <fieldset><legend class="small muted">Core {k + 1}</legend>{s.options.map((c) => (
              <label class="check"><input type={s.options.length > 1 ? 'radio' : 'checkbox'} name={`core-${k}`} checked={sel.includes(c.code)} onChange={() => (s.options.length > 1 ? toggleSel(c.code, s.options.map((o) => o.code)) : toggleSel(c.code))} /><span><code>{c.code}</code> {titles[c.code]} <span class="muted">{c.u}u{runsIn(c.code)}</span></span></label>
            ))}</fieldset>
          ))}</div>
          <div id="rm-elec"><h2 class="h-s">Electives <span class="muted small">({elec.length} picked)</span></h2>
            <div class="rm-el">{m.electives.flatMap((s) => s.options.map((c) => (
              <label class="check"><input type="checkbox" checked={sel.includes(c.code)} onChange={() => toggleSel(c.code)} /><span><code>{c.code}</code> {titles[c.code]} <span class="muted">{c.u}u{s.pool && ` · ${s.pool}`}{c.kind === 'project' && ' · project'}{runsIn(c.code)}</span></span></label>
            )))}</div>
          </div>
        </div>
      </details>

      <div class="row rm-act">
        <button class="btn small" type="button" onClick={() => auto(true)}>Auto-place the rest</button>
        <button class="btn small ghost" type="button" onClick={() => auto(false)}>Re-plan everything</button>
        <button class="btn small ghost" type="button" onClick={undo} disabled={!hist.past.length} aria-keyshortcuts="Control+Z">Undo</button>
        <button class="btn small ghost" type="button" onClick={redo} disabled={!hist.future.length} aria-keyshortcuts="Control+Shift+Z">Redo</button>
        <button class="btn small ghost" type="button" onClick={() => copy(asText(), 'Plan copied as text')}>Copy plan</button>
        <button class="btn small ghost" type="button" onClick={() => copy(location.href, 'Link copied. It opens this exact plan.')}>Copy link</button>
      </div>
      <p class="small muted" id="rm-help">Drag a course to a semester, or tap it and then tap a semester. With a keyboard, focus a course and use the left and right arrow keys; Delete sends it back to “Not placed”.</p>

      <div class="rm-board scroll" role="region" aria-label="Semester board" tabindex={0}>
        <section class={`rm-col tray${picked ? ' target' : ''}`} data-sem="" aria-label="Not placed yet" onClick={(e) => { if (picked && !(e.target as HTMLElement).closest('.rm-card')) move(picked, null); }}>
          <header><strong>Not placed</strong><span class="small muted">{unplaced.length}</span></header>
          <ul>{unplaced.map(card)}</ul>
          {!unplaced.length && <p class="small muted rm-empty">All placed.</p>}
        </section>
        {sems.map((s: Sem) => {
          const u = units[s.id] ?? 0;
          return (
            <section class={`rm-col${s.locked ? ' locked' : ''}${s.parity === 'summer' ? ' summer' : ''}${picked ? ' target' : ''}`} data-sem={s.id} aria-label={`${s.label}${s.locked ? ', PS-2' : ''}, ${u} minor units`}
              onClick={(e) => { if (picked && !(e.target as HTMLElement).closest('.rm-card')) move(picked, s.id); }}>
              <header>
                <strong>{s.label}</strong>
                <span class={`small ${u > opts.cap ? 'bad-t' : 'muted'}`}>{u}/{opts.cap}u</span>
                <span class="rm-meter" aria-hidden="true"><i style={{ width: `${Math.min(100, (u / opts.cap) * 100)}%` }} /></span>
              </header>
              {s.locked && <p class="rm-lock small">PS-2: away from campus</p>}
              <ul>{sel.filter((c) => plan[c] === s.id).map(card)}</ul>
              {picked && <p class="rm-drop small">Tap to move {picked} here</p>}
            </section>
          );
        })}
      </div>

      <div class="rm-foot">
        <div>
          <h2 class="h3">Checks</h2>
          {warnings.length === 0 ? <p class="note ok"><span><strong>No clashes with PS-2{opts.campus === 'Goa' ? '' : ', the timetables'} or your unit limit.</strong> We can't check everything, so read the next part too.</span></p> : (
            <ul class="rm-w">{warnings.map((w) => <li class={`note ${w.level === 'error' ? 'err' : ''}`}><span>{pieces(w.text).map((t, i) => (i % 2 ? <span class="nw">{t}</span> : t))}</span></li>)}</ul>
          )}
          <div class="rm-unk">
            <h3 class="h-s">What to check yourself</h3>
            {unknown.length > 0 && <p>The handbook doesn't list prerequisites for {unknown.length === sel.length ? 'any of these courses' : `${unknown.length} of these ${sel.length} courses`}. Look {unknown.length === 1 ? 'it' : 'them'} up in AUGSD's prerequisite list before you rely on this order: {unknown.map((c, i) => <>{i > 0 && ', '}<code>{c}</code></>)}.</p>}
            {opts.campus === 'Goa' ? <p>We haven't found any Goa timetables, so we {goaKnown.length ? `know only when ${goaKnown.join(', ').replace(/, ([^,]+)$/, ' and $1')} run${goaKnown.length === 1 ? 's' : ''}` : "don't know which semester any of them runs in"}. Look in your timetable each semester.</p>
              : <p>Which semester each course runs in comes from <a href={link('/sources/#timetables')}>{opts.campus}'s own timetables</a>. That can change, so look in the new one each semester.</p>}
          </div>
        </div>
        <div>
          <h2 class="h3">What if PS-2 moves?</h2>
          <ul class="rm-what">{whatIf.map(({ s, n }) => (
            <li><button type="button" class="chip" aria-pressed={opts.ps2 === s.id} onClick={() => setOpts({ ...opts, ps2: s.id })}>PS-2 in {s.label}</button> <span class={n ? 'bad-t' : 'ok-t'}>{n ? `${n} course${n > 1 ? 's' : ''} to move` : 'no clashes'}</span></li>
          ))}</ul>
          <p class="small muted"><a href={link(`/minors/${m.id}/`)}>Open {m.name}</a> · <a href={link('/plan/track/')}>Track progress</a></p>
        </div>
      </div>

      {drag && (
        <div class="rm-ghost" style={{ left: `${drag.x - drag.ox}px`, top: `${drag.y - drag.oy}px` }} aria-hidden="true">
          <span class="rm-code">{drag.code}</span><span class="rm-t">{titles[drag.code]}</span>
        </div>
      )}
    </div>
  );
}
