import { describe, it, expect } from 'vitest';
import { fit, fitNow } from '../src/lib/fit';
import { autoPlan, check, semesters } from '../src/lib/planner';
import { search, dist } from '../src/lib/search';
import type { MinorReq } from '../src/lib/rules';

const c = (code: string, u = 3, kind?: 'project') => ({ code, u, kind });
const one = (...codes: string[]) => ({ options: codes.map((x) => c(x)) });

const finance: MinorReq = {
  id: 'finance', name: 'Finance', requirement: { courses: 5, units: 15 },
  core: [one('ECON F212'), one('FIN F315')],
  electives: ['ECON F241', 'ECON F312', 'ECON F355', 'FIN F311'].map((x) => one(x)),
};
const physics: MinorReq = {
  id: 'physics', name: 'Physics', requirement: { courses: 5, units: 15 },
  core: [one('PHY F212', 'EEE F212'), one('PHY F242'), one('PHY F312')],
  electives: [one('PHY F311'), one('PHY F313'), { options: [c('PHY F214', 2)] }],
};
const ds: MinorReq = {
  id: 'ds', name: 'Data Science', requirement: { courses: 5, units: 15 },
  core: [one('BITS F464'), one('CS F320'), one('MATH F432')],
  electives: [one('CS F415'), one('CS F425'), one('MATH F212')],
};

describe("fit (BITS's rules for every minor)", () => {
  it('costs a full minor when nothing overlaps', () => {
    const r = fit({ minor: finance, overlap: new Set() });
    expect(r.feasible).toBe(true);
    expect(r.extraCourses).toBe(5);
    expect(r.extraUnits).toBe(15);
  });
  it('counts an overlapping CDC, and picks the overlapping option of a core slot', () => {
    const r = fit({ minor: physics, overlap: new Set(['EEE F212']) });
    expect(r.counted.map((x) => x.code)).toEqual(['EEE F212']);
    expect(r.extraCourses).toBe(4);
  });
  it('caps overlap at 2 courses and 6 units', () => {
    const r = fit({ minor: ds, overlap: new Set(['BITS F464', 'CS F320', 'MATH F432']) });
    expect(r.counted.length).toBe(2);
    expect(r.extraCourses).toBe(3);
  });
  it('blocks Computer Science majors from a non-CS minor', () => {
    const r = fit({ minor: { ...ds, excludesCS: true }, overlap: new Set(), isCS: true });
    expect(r.eligible).toBe(false);
  });
  it('allows at most one project course', () => {
    const m: MinorReq = { id: 'w', name: 'W', requirement: { courses: 5, units: 15 }, core: [one('A F101'), one('A F102')], electives: [{ options: [c('P F101', 3, 'project')] }, { options: [c('P F102', 3, 'project')] }, one('B F101'), one('B F102')] };
    const r = fit({ minor: m, overlap: new Set() });
    expect(r.chosen.filter((x) => x.kind === 'project').length).toBeLessThanOrEqual(1);
  });
  it('takes electives from every group the minor names', () => {
    const of = (pool: string, ...codes: string[]) => codes.map((x) => ({ pool, options: [c(x)] }));
    const m: MinorReq = { id: 'g', name: 'G', requirement: { courses: 5, units: 15 }, core: [one('A F1'), one('B F1')], electives: [...of('Science', 'S F1', 'S F2'), ...of('Engineering', 'E F1', 'E F2', 'E F3')], atLeast: { Science: 1, Engineering: 2 } };
    const picks = (...overlap: string[]) => fit({ minor: m, overlap: new Set(overlap) }).chosen.slice(2).map((x) => x.code);
    expect(picks()).toEqual(['S F1', 'E F1', 'E F2']);
    expect(picks('S F1', 'S F2').filter((x) => x.startsWith('E'))).toHaveLength(2); // two cheap Science ones don't make up for Engineering
    expect(fit({ minor: { ...m, electives: of('Engineering', 'E F1', 'E F2', 'E F3') }, overlap: new Set() }).feasible).toBe(false);
  });
  it('suggests what is running, even when something else is cheaper', () => {
    const m: MinorReq = { id: 'm', name: 'M', requirement: { courses: 5, units: 13 }, core: [{ options: [c('CHE F243'), c('ME F213', 2)] }, one('MST F331'), one('MST F332')], electives: [one('A F1'), one('B F1'), one('C F1'), one('D F1')] };
    const now = (idle: string[], overlap: string[] = []) => { const r = fitNow({ minor: m, overlap: new Set(overlap) }, (x) => idle.includes(x)); return [r.feasible, r.chosen.map((x) => x.code).join()]; };
    expect(now([])).toEqual([true, 'ME F213,MST F331,MST F332,A F1,B F1']);
    expect(now(['ME F213', 'A F1'])).toEqual([true, 'CHE F243,MST F331,MST F332,B F1,C F1']);
    // Not enough of them run: keep the ones that do, and say no sooner than fit() would.
    expect(now(['MST F332', 'A F1', 'B F1', 'D F1'])).toEqual([true, 'ME F213,MST F331,MST F332,C F1,A F1']);
    // What your degree makes you take counts, whether or not it's in the newest timetable.
    expect(now(['ME F213', 'D F1'], ['ME F213', 'D F1'])).toEqual([true, 'ME F213,MST F331,MST F332,A F1,D F1']);
  });
  it('reaches the unit minimum even with a 2-unit option', () => {
    const r = fit({ minor: physics, overlap: new Set() });
    expect(r.totalUnits).toBeGreaterThanOrEqual(15);
  });
});

describe('planner', () => {
  const courses = [
    { code: 'PHY F212', u: 3, offered: 'odd' as const },
    { code: 'PHY F242', u: 3, offered: 'even' as const },
    { code: 'PHY F312', u: 3, offered: 'odd' as const, requires: [{ any: ['PHY F242'], say: 'Quantum Mechanics 1' }] },
    { code: 'PHY F311', u: 3 },
    { code: 'PHY F313', u: 3 },
  ];
  it('respects offering parity and prerequisites', () => {
    const sems = semesters({ years: 4, ps2: null, from: '2-1', summers: false });
    const p = autoPlan(courses, sems, 6);
    expect(p['PHY F212']).toBe('2-1');
    expect(p['PHY F242']).toBe('2-2');
    expect(p['PHY F312']).toBe('3-1');
    expect(check(courses, sems, 6, p).filter((w) => w.level === 'error')).toEqual([]);
  });
  it('never places a course in the PS-2 semester', () => {
    const sems = semesters({ years: 4, ps2: '3-1', from: '2-1', summers: false });
    const p = autoPlan(courses, sems, 6);
    expect(Object.values(p)).not.toContain('3-1');
    expect(p['PHY F312']).toBe('4-1');
  });
  it('honours the unit cap when it can', () => {
    const sems = semesters({ years: 4, ps2: null, from: '2-1', summers: false });
    const p = autoPlan(courses, sems, 3);
    const perSem = Object.values(p).reduce<Record<string, number>>((a, s) => ((a[s!] = (a[s!] ?? 0) + 3), a), {});
    expect(Math.max(...Object.values(perSem))).toBeLessThanOrEqual(3);
  });
  it('flags a prerequisite placed too late, and a minor that cannot finish in time', () => {
    const sems = semesters({ years: 4, ps2: '4-1', from: '4-1', summers: false });
    const p = autoPlan(courses, sems, 6);
    const w = check(courses, sems, 6, p);
    expect(w.some((x) => x.level === 'error')).toBe(true);
    const manual = { ...p, 'PHY F312': '4-2', 'PHY F242': '4-2' };
    expect(check(courses, sems, 99, manual).some((x) => x.text === 'PHY F312 needs PHY F242 first, so place PHY F242 in an earlier semester.')).toBe(true);
  });
  it('is content with any one of the courses that will do', () => {
    const sems = semesters({ years: 4, ps2: null, from: '2-1', summers: false }), needs = { code: 'C F400', u: 3, requires: [{ any: ['A F200', 'B F300'], say: 'Statics or Dynamics' }] };
    const cs = [{ code: 'A F200', u: 3 }, { code: 'B F300', u: 3 }, needs], first = (plan: Record<string, string | null>) => check(cs, sems, 9, plan).filter((w) => w.code === 'C F400').map((w) => w.text);
    expect(first({ 'A F200': '2-1', 'B F300': '4-1', 'C F400': '2-2' })).toEqual([]);
    expect(first({ 'A F200': '3-1', 'B F300': '4-1', 'C F400': '2-2' })).toEqual(['C F400 needs A F200 or B F300 first, so place one of them in an earlier semester.']);
    expect(check([needs], sems, 9, { 'C F400': '2-2' }).map((w) => [w.level, w.text])).toEqual([['info', "C F400 needs Statics or Dynamics first, which isn't in this plan."]]);
  });
  it('puts one higher-degree course in a semester, and says so when there are two', () => {
    const sems = semesters({ years: 4, ps2: null, from: '3-1', summers: false }), cs = ['ME G512', 'ME G515', 'DE G513'].map((code) => ({ code, u: 5 }));
    const p = autoPlan(cs, sems, 12);
    expect(new Set(Object.values(p)).size).toBe(3);
    expect(check(cs, sems, 12, p)).toEqual([]);
    expect(check(cs, sems, 12, { 'ME G512': '3-1', 'ME G515': '3-1', 'DE G513': '3-2' }).map((w) => w.text)).toEqual(['3-1 has 2 higher-degree courses, ME G512 and ME G515. BITS normally lets you take one a semester.']);
  });
});

describe('search', () => {
  const docs = [
    { t: 'ECON F212 · Fundamentals of Finance and Accounting', k: 'course' as const, u: '/a' },
    { t: 'Data Science', k: 'minor' as const, u: '/b' },
    { t: 'CS F320 · Foundations of Data Science', k: 'course' as const, u: '/c' },
  ];
  it('tolerates a transposition typo', () => {
    expect(dist('eocn', 'econ')).toBe(1);
    expect(search(docs, 'eocn')[0].u).toBe('/a');
  });
  it('ranks a course title above a minor that only lists it as a skill', () => {
    const d = [
      { t: 'Computational Economics', k: 'minor' as const, u: '/ce', x: 'machine learning econometrics' },
      { t: 'BITS F464 Machine Learning', k: 'course' as const, u: '/ml' },
    ];
    expect(search(d, 'machin lerning')[0].u).toBe('/ml');
  });
  it('matches compact course codes', () => {
    expect(search(docs, 'csf320')[0].u).toBe('/c');
  });
  it('ranks a minor above courses for its name', () => {
    expect(search(docs, 'data science')[0].u).toBe('/b');
  });
});
