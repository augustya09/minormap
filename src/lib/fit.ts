import { RULES, type C, type MinorReq, type Slot } from './rules';

export type FitInput = {
  minor: MinorReq;
  /** Course codes that are compulsory for the student's degree(s): CDCs or general institutional requirements (not humanities). */
  overlap: Set<string>;
  /** Course codes already used by another minor the student is doing. */
  usedElsewhere?: Set<string>;
  isCS?: boolean;
};

export type FitResult = {
  eligible: boolean;
  reasons: string[];
  feasible: boolean;
  chosen: C[];
  /** Courses compulsory for your degree that also count for the minor (max 2, 6 units). */
  counted: C[];
  /** Compulsory courses that fill a minor slot but don't count towards its totals (over the overlap cap). */
  uncounted: C[];
  extra: C[];
  extraCourses: number;
  extraUnits: number;
  totalCourses: number;
  totalUnits: number;
};

const sum = (xs: C[]) => xs.reduce((a, c) => a + c.u, 0);
function split(chosen: C[], overlap: Set<string>) {
  const ov = chosen.filter((c) => overlap.has(c.code)).sort((a, b) => b.u - a.u);
  const counted: C[] = [];
  const uncounted: C[] = [];
  for (const c of ov) {
    if (counted.length < RULES.overlapMax.courses && sum(counted) + c.u <= RULES.overlapMax.units) counted.push(c);
    else uncounted.push(c);
  }
  return { counted, uncounted, nonOv: chosen.filter((c) => !overlap.has(c.code)) };
}
const less = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
};

/** Finds the cheapest valid way to complete a minor, under the handbook's rules (p.4). Pure and deterministic. */
export function fit({ minor, overlap, usedElsewhere = new Set(), isCS = false }: FitInput): FitResult {
  const reasons: string[] = [];
  let eligible = true;
  if (minor.excludesCS && isCS) {
    eligible = false;
    reasons.push('This minor is only for students whose degrees do not include Computer Science.');
  }
  const usable = (c: C) => !usedElsewhere.has(c.code);
  const coreSlots = minor.core.map((s) => ({ ...s, options: s.options.filter(usable) }));
  if (coreSlots.some((s) => s.options.length === 0)) {
    return { eligible, reasons: [...reasons, 'A core course is already counted for another minor.'], feasible: false, chosen: [], counted: [], uncounted: [], extra: [], extraCourses: 0, extraUnits: 0, totalCourses: 0, totalUnits: 0 };
  }
  const elecSlots: Slot[] = minor.electives.map((s) => ({ ...s, options: s.options.filter(usable) })).filter((s) => s.options.length);

  // Per slot, the only choices that can matter: the overlapping option, and the largest and smallest non-overlapping ones.
  const variants = (s: Slot) => {
    const ov = s.options.filter((c) => overlap.has(c.code)).sort((a, b) => b.u - a.u);
    const no = s.options.filter((c) => !overlap.has(c.code)).sort((a, b) => b.u - a.u);
    return [...new Set([ov[0], no[0], no[no.length - 1]].filter(Boolean))] as C[];
  };

  let best: { key: number[]; chosen: C[] } | null = null;
  const consider = (chosen: C[]) => {
    const elec = chosen.slice(coreSlots.length);
    if (elec.length < RULES.electiveMin.courses || sum(elec) < RULES.electiveMin.units) return;
    if (chosen.filter((c) => c.kind === 'project').length > RULES.projectMax) return;
    // Overlapping courses still satisfy their slot, but at most 2 of them (6 units) count towards the totals.
    const { counted, nonOv } = split(chosen, overlap);
    const countable = [...nonOv, ...counted];
    if (countable.length < minor.requirement.courses || sum(countable) < minor.requirement.units) return;
    const extra = nonOv;
    const key = [extra.length, sum(extra), chosen.length, sum(chosen)];
    if (!best || less(key, best.key)) best = { key, chosen: [...chosen] };
  };

  const maxElectives = Math.min(elecSlots.length, Math.max(RULES.electiveMin.courses, minor.requirement.courses - coreSlots.length) + 2);
  const coreCombos: C[][] = coreSlots.reduce<C[][]>((acc, s) => acc.flatMap((a) => variants(s).map((c) => [...a, c])), [[]]);
  for (const core of coreCombos) {
    const walk = (i: number, picked: C[]) => {
      if (picked.length >= RULES.electiveMin.courses) consider([...core, ...picked]);
      if (picked.length === maxElectives || i === elecSlots.length) return;
      for (const c of variants(elecSlots[i])) walk(i + 1, [...picked, c]);
      walk(i + 1, picked);
    };
    walk(0, []);
  }

  if (!best) return { eligible, reasons: [...reasons, 'No combination meets the requirements with the courses still available.'], feasible: false, chosen: [], counted: [], uncounted: [], extra: [], extraCourses: 0, extraUnits: 0, totalCourses: 0, totalUnits: 0 };
  const chosen = (best as { chosen: C[] }).chosen;
  const { counted, nonOv: extra, uncounted } = split(chosen, overlap);
  return { eligible, reasons, feasible: true, chosen, counted, uncounted, extra, extraCourses: extra.length, extraUnits: sum(extra), totalCourses: chosen.length, totalUnits: sum(chosen) };
}

/** The cheapest way that can be done now: from courses that are running, then with others only where those aren't enough.
    A course the degree makes you take counts as running, since you'll have it either way. */
export function fitNow(input: FitInput, idle: (code: string) => boolean): FitResult {
  const { minor, overlap } = input;
  const on = (c: C) => overlap.has(c.code) || !idle(c.code);
  const runs = (s: Slot) => s.options.some(on), live = (s: Slot) => (runs(s) ? { ...s, options: s.options.filter(on) } : s);
  const core = minor.core.map(live), electives = minor.electives.filter(runs).map(live);
  // Where two sets cost the same, fit() keeps the first it meets, so in the second try the running ones still go first.
  for (const m of [{ ...minor, core, electives }, { ...minor, core, electives: [...electives, ...minor.electives.filter((s) => !runs(s))] }]) {
    const r = fit({ ...input, minor: m });
    if (r.feasible) return r;
  }
  return fit(input);
}

/** Which of the student's compulsory courses could overlap with this minor at all. */
export function overlapCandidates(minor: MinorReq, overlap: Set<string>) {
  return [...minor.core, ...minor.electives].flatMap((s) => s.options).filter((c) => overlap.has(c.code));
}
