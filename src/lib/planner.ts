// Semester planner: pure functions. Places minor courses into semesters, respecting the semester you're away
// on PS-2, prerequisites, the semesters each course runs in at your campus, and how many minor units you want per semester.
import type { Rule } from './runs';
import { RULES } from './rules';

export type Sem = { id: string; label: string; parity: 'odd' | 'even' | 'summer'; locked?: boolean };
/** One thing a course needs first. Any of these courses will do, and "say" is what to call it. */
export type Need = { any: string[]; say: string };
export type PlanCourse = { code: string; u: number; requires?: Need[]; core?: boolean } & Rule;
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
/** A higher-degree course has a G in its code. BITS normally lets a first-degree student take one a semester. */
const higher = (code: string) => / G\d/.test(code);
const list = (xs: string[], word = 'and') => xs.join(', ').replace(/, ([^,]+)$/, ` ${word} $1`);

/** Auto-plan: core courses first, easier levels before harder ones, always after their prerequisites. Each goes into the earliest semester that works. */
export function autoPlan(courses: PlanCourse[], sems: Sem[], cap: number, pinned: Placement = {}): Placement {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const sorted = [...courses].sort((a, b) => Number(b.core ?? false) - Number(a.core ?? false) || level(a.code) - level(b.code) || Number(!a.offered) - Number(!b.offered) || a.code.localeCompare(b.code));
  const queue: PlanCourse[] = [];
  const seen = new Set<string>();
  const visit = (c: PlanCourse) => {
    if (seen.has(c.code)) return;
    seen.add(c.code);
    for (const r of (c.requires ?? []).flatMap((n) => n.any)) if (byCode.has(r)) visit(byCode.get(r)!);
    queue.push(c);
  };
  sorted.forEach(visit);
  const plan: Placement = {};
  for (const c of courses) plan[c.code] = pinned[c.code] ?? null;
  const idx = (id: string | null) => (id ? sems.findIndex((s) => s.id === id) : -1);
  for (const c of queue) {
    if (plan[c.code]) continue;
    // After whatever it needs. Where any of several will do, that's the first of them.
    const after = Math.max(-1, ...(c.requires ?? []).map((n) => Math.min(...n.any.map((r) => idx(plan[r] ?? null)).filter((i) => i >= 0))).filter(Number.isFinite));
    const fits = (s: Sem, i: number) => i > after && !s.locked && s.parity !== 'summer' && (!c.offered || s.parity === c.offered);
    const alone = (s: Sem) => !higher(c.code) || !courses.some((x) => higher(x.code) && plan[x.code] === s.id);
    const light = (s: Sem) => unitsIn(s.id, plan, byCode) + c.u <= cap;
    // The first semester that suits everything, or else the first that breaks as little as possible.
    let i = -1;
    for (const ok of [(s: Sem) => alone(s) && light(s), alone, () => true]) if (i < 0) i = sems.findIndex((s, j) => fits(s, j) && ok(s));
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
    for (const { any } of c.requires ?? []) {
      const here = any.filter((r) => byCode.has(r)), ready = here.some((r) => idx(plan[r]) >= 0 && idx(plan[r]) < idx(s));
      if (here.length && !ready) w.push({ code: c.code, sem: s, level: 'error', text: `${c.code} needs ${list(here, 'or')} first, so place ${here.length > 1 ? 'one of them' : here[0]} in an earlier semester.` });
    }
  }
  // What has to come first and isn't one of the courses in the plan.
  const before = new Map<string, string[]>();
  for (const c of courses) for (const n of c.requires ?? []) if (!n.any.some((r) => byCode.has(r))) before.set(n.say, [...(before.get(n.say) ?? []), c.code]);
  for (const [say, codes] of before) w.push({ level: 'info', text: `${list(codes)} ${codes.length > 1 ? 'need' : 'needs'} ${say} first, which isn't in this plan.` });
  const off = courses.filter((c) => c.gap);
  if (off.length) w.push({ level: 'warn', text: `${off.map((c) => `${c.code} (${c.gap})`).join(', ')}: not in ${campus}'s newest timetables. Ask the department before you count on ${off.length > 1 ? 'them' : 'it'}.` });
  for (const s of sems) {
    const g = courses.filter((c) => higher(c.code) && plan[c.code] === s.id).map((c) => c.code);
    if (g.length > RULES.higherMax) w.push({ sem: s.id, level: 'warn', text: `${s.label} has ${g.length} higher-degree courses, ${list(g)}. BITS normally lets you take one a semester.` });
    const u = unitsIn(s.id, plan, byCode);
    if (u > cap) w.push({ sem: s.id, level: 'warn', text: `${s.label} has ${u} minor units, more than the ${cap} you said you're comfortable with.` });
  }
  return w.sort((a, b) => ['error', 'warn', 'info'].indexOf(a.level) - ['error', 'warn', 'info'].indexOf(b.level));
}

export const unitsBySem = (courses: PlanCourse[], sems: Sem[], plan: Placement) => {
  const byCode = new Map(courses.map((c) => [c.code, c]));
  return Object.fromEntries(sems.map((s) => [s.id, unitsIn(s.id, plan, byCode)]));
};
