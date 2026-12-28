import { RULES, type C, type MinorReq } from './rules';

// BITS's letter grades and their points: its Academic Bulletin 2025-26, page II-11.
export const GRADES: [string, number][] = [['A', 10], ['A-', 9], ['B', 8], ['B-', 7], ['C', 6], ['C-', 5], ['D', 4], ['E', 2]];
export const POINTS = Object.fromEntries(GRADES);
/** One semester's class: its average, and the lowest total that earned each of GRADES (null where nobody got that one). */
export type Class = { year: number; sem: 1 | 2; avg: number; from: (number | null)[] };
/** The grade that marks at the class's average got. */
export const atAverage = (c: Class) => GRADES[c.from.findIndex((n) => n !== null && c.avg >= n)]?.[0];
/** The one that comes up most, and how often: "B- in 12 of 14 courses". Those level at the top go together: "B- or C in 8 of 10 courses". */
export function mostly(got: string[]) {
  if (!got.length) return 'No marks to show';
  const n = (g: string) => got.filter((x) => x === g).length, best = Math.max(0, ...GRADES.map(([g]) => n(g)));
  const top = GRADES.map(([g]) => g).filter((g) => best && n(g) === best);
  const say = top.join(', ').replace(/, ([^,]+)$/, ' or $1'), hits = best * top.length, all = got.length;
  return `${say} in ${hits < all ? `${hits} of ${all} courses` : ['', 'one course', 'both courses'][all] ?? `all ${all} courses`}`;
}
/** The courses that count towards a minor, out of those a student has done (code to grade, '' while it has none):
    one for each core course, then the electives, with at most one project. The best grade goes first where only one can count. */
export function counting<T extends C>(m: Omit<MinorReq, 'core' | 'electives'> & Record<'core' | 'electives', { options: T[] }[]>, done: Record<string, string>) {
  const best = (xs: T[]) => xs.filter((c) => c.code in done).sort((a, b) => (POINTS[done[b.code]] ?? -1) - (POINTS[done[a.code]] ?? -1));
  let projects = 0;
  const electives = best(m.electives.flatMap((s) => s.options)).filter((c) => c.kind !== 'project' || ++projects <= RULES.projectMax);
  return { core: m.core.flatMap((s) => best(s.options).slice(0, 1)), electives };
}
export function gpa(rows: { u: number; g: string }[]) {
  const graded = rows.filter((r) => r.g in POINTS && r.u > 0);
  const units = graded.reduce((a, r) => a + r.u, 0);
  return { units, gpa: units ? graded.reduce((a, r) => a + r.u * POINTS[r.g], 0) / units : null };
}
/** Average grade point needed over `left` more units to reach `target`, given what's done. */
export function needed(done: { units: number; gpa: number | null }, left: number, target: number) {
  if (left <= 0) return null;
  const have = (done.gpa ?? 0) * done.units;
  return (target * (done.units + left) - have) / left;
}
export const letterFor = (p: number) => (p <= 0 ? 'anything' : GRADES.slice().reverse().find(([, v]) => v >= p)?.[0] ?? null);
