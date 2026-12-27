// What BITS's own timetables say about when a course runs. Pure functions, shared by the pages, the planner and the tests.
export type Term = 1 | 2 | 'summer';
export type Timetable = { id: string; campus: string; /** the year the academic year starts in: 2026 is 2026-27 */ year: number; sem: Term; url: string; courses: string[] };

export const yearOf = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
export const termOf = (t: Pick<Timetable, 'year' | 'sem'>) => (t.sem === 'summer' ? `Summer ${t.year + 1}` : `Semester ${t.sem}, ${yearOf(t.year)}`);
/** Cuts a sentence around 2025-26 and 3-1, so a page can keep them on one line: every second piece is one of those. */
export const pieces = (text: string) => text.split(/(\b\d{1,4}-\d{1,2}\b)/);
const newest = (ts: Timetable[]) => [...ts].sort((a, b) => b.year - a.year || Number(b.sem) - Number(a.sem));

/** One semester (1 or 2) at one campus: how many timetables we have, and which of them list the course, newest first. */
type Half = { of: number; in: Timetable[] };
export type Runs = {
  campus: string;
  first: Half;
  second: Half;
  summers: Timetable[];
  /** Going by the newest Semester 1 timetable and the newest Semester 2 one. */
  now: 1 | 2 | 'both' | null;
  /** The newest semester that lists it, summers aside. */
  last?: Timetable;
  /** The first academic year we have a timetable for. */
  since: string;
};

export function runsAt(code: string, campus: string, all: Timetable[]): Runs {
  const mine = newest(all.filter((t) => t.campus === campus && t.sem !== 'summer'));
  const half = (sem: 1 | 2) => {
    const ts = mine.filter((t) => t.sem === sem), on = ts.filter((t) => t.courses.includes(code));
    return { of: ts.length, in: on, newest: on.length > 0 && on[0] === ts[0] };
  };
  const { newest: a1, ...first } = half(1), { newest: b1, ...second } = half(2);
  return {
    campus,
    first,
    second,
    summers: all.filter((t) => t.campus === campus && t.sem === 'summer' && t.courses.includes(code)),
    now: a1 && b1 ? 'both' : a1 ? 1 : b1 ? 2 : null,
    last: mine.find((t) => t.courses.includes(code)),
    since: mine.length ? yearOf(mine[mine.length - 1].year) : '',
  };
}

/** A few words for a table cell. */
export const shortOf = (r: Runs) => (r.now === 'both' ? 'Both' : r.now ? `Sem ${r.now}` : r.last ? `Not since ${yearOf(r.last.year)}` : 'Not listed');
/** The same where there's no column heading to lean on. */
export const longOf = (r: Runs) => (r.now === 'both' ? 'Both semesters' : r.now ? `Semester ${r.now}` : shortOf(r));

/** The answer in big letters, and the evidence for it. */
export function answer(r: Runs): { head: string; text: string } {
  const { first: a, second: b, last } = r;
  const share = (h: Half, n: 1 | 2) => `${h.in.length} of ${h.of} Semester ${n}`;
  if (!last) return { head: 'Not listed', text: `It isn't in any of the ${a.of + b.of} timetables since ${r.since}.` };
  if (!r.now) return { head: 'Not lately', text: `Last listed in ${termOf(last)}. In ${a.in.length + b.in.length} of ${a.of + b.of} timetables since ${r.since}.` };
  if (r.now === 'both') return { head: 'Both semesters', text: `In ${share(a, 1)} and ${share(b, 2)} timetables since ${r.since}.` };
  const [mine, other, n, m] = r.now === 1 ? [a, b, 1 as const, 2 as const] : [b, a, 2 as const, 1 as const];
  return {
    head: `Semester ${n}`,
    text: `In ${share(mine, n)} timetables since ${r.since}${other.in.length ? `. Semester ${m} last had it in ${yearOf(other.in[0].year)}.` : `, and no Semester ${m} one.`}`,
  };
}

/** What the planner needs: the semester a course keeps to at this campus, and whether it's running at all. */
export type Rule = { offered?: 'odd' | 'even'; /** a habit it has broken before, or one with too few timetables behind it */ soft?: boolean; why?: string; /** not in the newest timetables */ gap?: string; summer?: string };
export function ruleOf(r: Runs): Rule {
  const { first: a, second: b, last } = r;
  const summer = r.summers[0] ? termOf(r.summers[0]).toLowerCase() : undefined;
  if (!last) return { gap: 'never listed', summer };
  const gap = r.now ? undefined : `last in ${termOf(last)}`;
  // The newest timetables decide, the same as on the course's own page. A course in neither keeps a semester only if it never ran in the other.
  const n = r.now ?? (a.in.length && b.in.length ? 'both' : a.in.length ? 1 : 2);
  if (n === 'both') return { gap, summer };
  const [mine, other, m] = n === 1 ? [a, b, 2] : [b, a, 1], k = mine.in.length;
  return {
    offered: n === 1 ? 'odd' : 'even',
    soft: other.in.length > 0 || k < 3,
    why: other.in.length
      ? `${r.campus} hasn't listed it in Semester ${m} since ${yearOf(other.in[0].year)}`
      : `${r.campus} has listed it only in Semester ${n} (${k === 1 ? 'once' : k === 2 ? 'twice' : `${k} times`} since ${r.since})`,
    gap,
    summer,
  };
}

/** Every timetable, small enough to send to the planner: one character per course. */
export type Packed = [campus: string, year: number, sem: Term, has: string][];
export const pack = (all: Timetable[], codes: string[]): Packed => all.map((t) => [t.campus, t.year, t.sem, codes.map((c) => (t.courses.includes(c) ? '1' : '0')).join('')]);
export const unpack = (p: Packed, codes: string[]): Timetable[] => p.map(([campus, year, sem, has]) => ({ id: `${campus}-${year}-${sem}`, url: '', campus, year, sem, courses: codes.filter((_, i) => has[i] === '1') }));
