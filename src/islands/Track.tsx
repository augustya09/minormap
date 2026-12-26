import { useEffect, useRef, useState } from 'preact/hooks';
import type { Card } from '../lib/cards';
import { GRADES, gpa, POINTS } from '../lib/grades';
import { RULES } from '../lib/rules';
import { store, useLocal, useHash, Badge, link, slug, copy, toast, onColor } from './util';

type Done = Record<string, string>; // code -> grade ('' = done, no grade entered)

export default function Track({ minors, titles }: { minors: Card[]; titles: Record<string, string> }) {
  const byId = Object.fromEntries(minors.map((m) => [m.id, m]));
  const [hash, setHash] = useHash();
  const [id, setId] = useState(() => (byId[hash] ? hash : store.get('mm:plan-minor', '') || store.get<string[]>('mm:shortlist', [])[0] || minors[0].id));
  const m = byId[id] ?? minors[0];
  const [all, setAll] = useLocal<Record<string, Done>>('mm:track', {});
  const done = all[m.id] ?? {};
  const setDone = (d: Done) => setAll({ ...all, [m.id]: d });
  const [name, setName] = useLocal<string>('mm:name', '');
  const [grad, setGrad] = useLocal<string>('mm:grad', '');
  useEffect(() => { setHash(m.id); store.set('mm:plan-minor', m.id); }, [m.id]);

  const u = (code: string) => [...m.core, ...m.electives].flatMap((s) => s.options).find((c) => c.code === code)!;
  const isDone = (c: string) => c in done;
  const coreDone = m.core.map((s) => s.options.find((c) => isDone(c.code)));
  const elecCodes = m.electives.flatMap((s) => s.options).filter((c) => isDone(c.code));
  // Only one project course counts.
  let proj = 0;
  const elecCounted = elecCodes.filter((c) => (c.kind === 'project' ? ++proj <= RULES.projectMax : true));
  const counted = [...coreDone.filter(Boolean), ...elecCounted] as { code: string; u: number }[];
  const units = counted.reduce((a, c) => a + c.u, 0);
  const g = gpa(counted.map((c) => ({ u: c.u, g: done[c.code] })));
  const checks = [
    { ok: coreDone.every(Boolean), t: `Every core course (${coreDone.filter(Boolean).length} of ${m.core.length})` },
    { ok: elecCounted.length >= 2, t: `At least 2 electives (${elecCounted.length})` },
    { ok: counted.length >= m.requirement.courses, t: `${m.requirement.courses} courses in all (${counted.length})` },
    { ok: units >= m.requirement.units, t: `${m.requirement.units} units in all (${units})` },
    { ok: g.gpa !== null && g.gpa >= RULES.minGpa, t: `GPA of 4.5 or more in these courses (${g.gpa === null ? 'add grades' : g.gpa.toFixed(2)})` },
  ];
  const pct = Math.min(100, Math.round((units / m.requirement.units) * 100));
  const toggle = (code: string) => { const n = { ...done }; code in n ? delete n[code] : (n[code] = ''); setDone(n); };
  const grade = (code: string, v: string) => setDone({ ...done, [code]: v });
  const top = counted.slice(0, 4).map((c) => titles[c.code]);
  const resume = `Minor in ${m.name}, BITS Pilani${grad ? ` (expected ${grad})` : ''}${top.length ? `. Coursework: ${top.join(', ')}` : ''}.`;

  const row = (c: { code: string; u: number; kind?: string }, tag: string) => (
    <li class={isDone(c.code) ? 'on' : ''}>
      <label class="check"><input type="checkbox" checked={isDone(c.code)} onChange={() => toggle(c.code)} /><span><code>{c.code}</code> {titles[c.code]} <span class="muted small">{c.u}u · {tag}{c.kind === 'project' && ' · project'}</span></span></label>
      {isDone(c.code) && <select aria-label={`Grade in ${c.code}`} value={done[c.code]} onChange={(e) => grade(c.code, (e.target as HTMLSelectElement).value)}><option value="">Grade?</option>{GRADES.map(([l]) => <option>{l}</option>)}</select>}
    </li>
  );

  return (
    <div class="tr" style={{ '--c': m.color } as any}>
      <div class="field tr-pick"><label for="tr-m">Minor</label><select id="tr-m" value={m.id} onChange={(e) => setId((e.target as HTMLSelectElement).value)}>{minors.map((x) => <option value={x.id}>{x.name}</option>)}</select></div>
      <div class="tr-grid">
        <div>
          <h2 class="h3">Tick what you've finished</h2>
          <ul class="tr-list">{m.core.flatMap((s, k) => s.options.map((c) => row(c, `core ${k + 1}`)))}</ul>
          <details><summary><strong>Electives</strong> <span class="muted small">({m.electives.reduce((a, s) => a + s.options.length, 0)})</span></summary>
            <ul class="tr-list">{m.electives.flatMap((s) => s.options.map((c) => row(c, s.pool ? `${s.pool} elective` : 'elective')))}</ul>
          </details>
          <p class="small muted">Courses that also count for your degree (at most 2) are fine to tick; the fit checker works out the overlap limit. Grades use the BITS scale; check the current Academic Regulations.</p>
        </div>
        <div class="tr-side">
          <div class="tr-ring" style={{ '--p': pct } as any} role="img" aria-label={`${units} of ${m.requirement.units} units, ${pct}%`}>
            <span><strong>{units}</strong>/{m.requirement.units} units</span>
          </div>
          <ul class="tr-checks">{checks.map((c) => <li class={c.ok ? 'ok' : ''}><span aria-hidden="true">{c.ok ? '✓' : '○'}</span>{c.t}</li>)}</ul>
          {checks.every((c) => c.ok) && <p class="note ok"><span>On paper, you've met every requirement. Confirm with AUGSD before graduation.</span></p>}
        </div>
      </div>
      <section class="tr-share" aria-labelledby="wr-h">
        <h2 id="wr-h" class="h3">Your minor, as a card</h2>
        <div class="tr-wr">
          <Wrapped m={m} name={name} units={units} courses={counted.length} gpaV={g.gpa} pct={pct} titles={counted.map((c) => titles[c.code])} />
          <div class="stack">
            <div class="field"><label for="tr-n">Name on the card (optional)</label><input id="tr-n" type="text" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} maxLength={40} /></div>
            <div class="field"><label for="tr-g">Expected graduation (for the CV line)</label><input id="tr-g" type="text" placeholder="e.g. 2028" value={grad} onInput={(e) => setGrad((e.target as HTMLInputElement).value)} maxLength={12} /></div>
            <div><p class="kicker">CV line</p><p class="tr-cv">{resume}</p><button class="btn small ghost" type="button" onClick={() => copy(resume, 'CV line copied')}>Copy CV line</button></div>
            <p class="small muted">Right-click or long-press the card to save it. <a href={link('/guides/show-it/')}>How to show a minor on a CV or LinkedIn</a></p>
          </div>
        </div>
      </section>
    </div>
  );
}

function Wrapped({ m, name, units, courses, gpaV, pct, titles }: { m: Card; name: string; units: number; courses: number; gpaV: number | null; pct: number; titles: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      const x = ref.current?.getContext('2d'); if (!x) return;
      const W = 1080, H = 1350, L = 80, on = onColor(m.color);
      const family = getComputedStyle(document.body).fontFamily;
      const type = (weight: number, size: number, width = '') => { x.font = `${weight} ${width} ${size}px ${family}`; };
      x.textAlign = 'left'; x.fillStyle = m.color; x.fillRect(0, 0, W, H);
      x.fillStyle = on; type(700, 44); x.fillText('MY MINOR', L, 132);
      x.beginPath(); (x as any).roundRect(L, 176, 150, 124, 24); x.fill();
      x.fillStyle = m.color; type(800, 74, 'semi-condensed'); x.textAlign = 'center'; x.fillText(m.line, L + 75, 266); x.textAlign = 'left';
      // the name, as large as its longest word allows
      const words = m.name.split(' '); let size = 176;
      type(800, size, 'condensed');
      while (size > 90 && words.some((w) => x.measureText(w).width > W - 2 * L)) { size -= 6; type(800, size, 'condensed'); }
      const lines: string[] = [];
      for (const w of words) { const t = [lines.at(-1), w].filter(Boolean).join(' '); if (lines.length && x.measureText(t).width <= W - 2 * L) lines[lines.length - 1] = t; else lines.push(w); }
      if (lines.length > 2) { const k = 2.35 / lines.length; size = Math.round(size * k); type(800, size, 'condensed'); }
      x.fillStyle = on;
      lines.forEach((t, i) => x.fillText(t, L - 4, 336 + size * 0.78 + i * size * 0.88));
      const stats: [string, string][] = [[String(courses), 'courses done'], [String(units), 'units'], [gpaV === null ? '—' : gpaV.toFixed(1), 'minor GPA']];
      stats.forEach(([n, l], i) => { const sx = L + i * 320; type(800, 150, 'condensed'); x.fillText(n, sx, 946); type(600, 38); x.fillText(l, sx, 996); });
      // the line, filled as far as you've got, with the train where you are
      const at = Math.max(L + 60, Math.min(W - 60, W * (pct / 100)));
      x.globalAlpha = 0.28; x.fillRect(0, 1084, W, 44); x.globalAlpha = 1; x.fillRect(0, 1084, at, 44);
      x.beginPath(); (x as any).roundRect(at - 62, 1066, 124, 80, 26); x.fillStyle = '#16140f'; x.fill();
      x.beginPath(); (x as any).roundRect(at - 48, 1080, 96, 52, 14); x.fillStyle = '#ffd21f'; x.fill();
      x.fillStyle = on;
      type(700, 42); x.fillText(name ? `${name} · ${pct}% there` : `${pct}% there`, L, 1222);
      type(500, 30); x.fillText('MinorMap · unofficial student guide · BITS Pilani', L, 1278);
    };
    draw(); document.fonts?.ready.then(draw);
  }, [m.id, name, units, courses, gpaV, pct, titles.join()]);
  return <canvas ref={ref} width={1080} height={1350} class="tr-canvas" role="img" aria-label={`Card: ${m.name} minor, ${courses} courses, ${units} units, ${pct}% complete`} />;
}
