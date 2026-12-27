// Semester planner: pure functions. Places minor courses into semesters, respecting the semester you're away
// on PS-2, prerequisites, the semesters each course runs in at your campus, and how many minor units you want per semester.
import type { Rule } from './runs';

export type Sem = { id: string; label: string; parity: 'odd' | 'even' | 'summer'; locked?: boolean };
export type PlanCourse = { code: string; u: number; requires?: string[]; core?: boolean } & Rule;
export type Placement = Record<string, string | null>; // course code -> semester id (null = unplanned)
export type Warning = { code?: string; sem?: string; level: 'info' | 'warn' | 'error'; text: string };

export type PlanOptions = { years: 4 | 5; ps2: string | null; from: string; summers: boolean };

/** Semesters from `from` to graduation. Minor courses usually start in 2nd year. */
export function semesters({ years, ps2, from, summers }: PlanOptions): Sem[] {
  const all: Sem[] = [];
  for (let y = 1; y <= years; y++) {
    all.push({ id: `${y}-1`, label: `${y}-1`, parity: 'odd' }, { id: `${y}-2`, label: `${y}-2`, parity: 'even' });
    if (summers && y < years) all.push({ id: `st${y}`, label: `Summer ${y}`, parity: 'summer' });
  }
  const start = Math.max(0, all.findIndex((s) => s.id === from));
  return all.slice(start).map((s) => (s.id === ps2 ? { ...s, locked: true } : s));
}

const unitsIn = (sem: string, placement: Placement, byCode: Map<string, PlanCourse>) =>
  Object.entries(placement).filter(([, s]) => s === sem).reduce((a, [c]) => a + (byCode.get(c)?.u ?? 0), 0);

/** The course number's first digit is its level: F2xx before F4xx. */
const level = (code: string) => Number(code.match(/[A-Z](\d)\d\d/)?.[1] ?? 9);

/** Auto-plan: core courses first, easier levels before harder ones, always after their prerequisites. Each goes into the earliest semester that works. */
export function autoPlan(courses: PlanCourse[], sems: Sem[], cap: number, pinned: Placement = {}): Placement {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const sorted = [...courses].sort((a, b) => Number(b.core ?? false) - Number(a.core ?? false) || level(a.code) - level(b.code) || Number(!a.offered) - Number(!b.offered) || a.code.localeCompare(b.code));
  const queue: PlanCourse[] = [];
  const seen = new Set<string>();
  const visit = (c: PlanCourse) => {
    if (seen.has(c.code)) return;
    seen.add(c.code);
    for (const r of c.requires ?? []) if (byCode.has(r)) visit(byCode.get(r)!);
    queue.push(c);
  };
  sorted.forEach(visit);
  const plan: Placement = {};
  for (const c of courses) plan[c.code] = pinned[c.code] ?? null;
  const idx = (id: string | null) => (id ? sems.findIndex((s) => s.id === id) : -1);
  for (const c of queue) {
    if (plan[c.code]) continue;
    const after = Math.max(-1, ...(c.requires ?? []).map((r) => idx(plan[r] ?? null)));
    const ok = (s: Sem, i: number, respectCap: boolean) =>
      i > after && !s.locked && s.parity !== 'summer' && (!c.offered || s.parity === c.offered) &&
      (!respectCap || unitsIn(s.id, plan, byCode) + c.u <= cap);
    let i = sems.findIndex((s, j) => ok(s, j, true));
    if (i < 0) i = sems.findIndex((s, j) => ok(s, j, false));
    plan[c.code] = i >= 0 ? sems[i].id : null;
  }
  return plan;
}

/** Everything a student should know about a plan, worst first. */
export function check(courses: PlanCourse[], sems: Sem[], cap: number, plan: Placement, campus = 'your campus'): Warning[] {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const idx = (id: string | null | undefined) => (id ? sems.findIndex((s) => s.id === id) : -1);
  const w: Warning[] = [];
  for (const c of courses) {
    const s = plan[c.code];
    if (!s) { w.push({ code: c.code, level: 'error', text: `${c.code} isn't placed in any semester yet.` }); continue; }
    const sem = sems[idx(s)];
    if (!sem) continue;
    if (sem.locked) w.push({ code: c.code, sem: s, level: 'error', text: `${c.code} is in ${sem.label}, the semester you're away on PS-2.` });
    if (c.offered && sem.parity !== 'summer' && sem.parity !== c.offered)
      w.push({ code: c.code, sem: s, level: c.soft ? 'warn' : 'error', text: `${c.code} is in ${sem.label}, but ${c.why ?? `it has been offered only in ${c.offered} semesters`}.` });
    if (sem.parity === 'summer') w.push({ code: c.code, sem: s, level: 'warn', text: `${c.code} is in a summer term. ${c.summer ? `It ran in ${c.summer}, but summers differ` : 'Not every course runs in summer'}, so check before counting on it.` });
    for (const r of c.requires ?? []) {
      const ri = idx(plan[r]);
      if (byCode.has(r) && (ri < 0 || ri >= idx(s))) w.push({ code: c.code, sem: s, level: 'error', text: `${c.code} needs ${r} first, so place ${r} in an earlier semester.` });
    }
  }
  const off = courses.filter((c) => c.gap);
  if (off.length) w.push({ level: 'warn', text: `${off.map((c) => `${c.code} (${c.gap})`).join(', ')}: not in ${campus}'s newest timetables. Ask the department before you count on ${off.length > 1 ? 'them' : 'it'}.` });
  for (const s of sems) {
    const u = unitsIn(s.id, plan, byCode);
    if (u > cap) w.push({ sem: s.id, level: 'warn', text: `${s.label} has ${u} minor units, more than the ${cap} you said you're comfortable with.` });
  }
  return w.sort((a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level));
}

export const unitsBySem = (courses: PlanCourse[], sems: Sem[], plan: Placement) => {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  return Object.fromEntries(sems.map((s) => [s.id, unitsIn(s.id, plan, byCode)]));
};
