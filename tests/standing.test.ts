import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { counting, gpa } from '../src/lib/grades';
import { runsAt, type Timetable } from '../src/lib/runs';
import { electivesNeeded, standing } from '../src/lib/standing';
import { MOVED, movedRoutes } from '../integrations/moved.mjs';

const c = (code: string, u = 3, kind?: 'project') => ({ code, u, kind, title: `The ${code} course` });
const one = (...codes: string[]) => ({ options: codes.map((x) => c(x)) });
const minor = (core: ReturnType<typeof one>[], electives: ReturnType<typeof one>[], requirement = { courses: 5, units: 15 }) => ({ id: 'm', name: 'M', requirement, core, electives });
const E = ['E1', 'E2', 'E3', 'E4'].map((x) => one(x));

describe('can a minor be finished with what is running', () => {
  const m = minor([one('A1', 'A2'), one('B1'), one('C1')], E);
  const now = (...idle: string[]) => { const { ok, why } = standing(m, (x) => idle.includes(x)); return ok ? 'yes' : why; };
  it('says yes when every core course and enough electives run', () => {
    expect([now(), now('E1', 'E2')]).toEqual(['yes', 'yes']);
    expect(standing(m, (x) => x === 'E1')).toEqual({ core: { on: 3, of: 3 }, electives: { on: 3, of: 4, need: 2, pools: [] }, ok: true, why: undefined });
  });
  it('is content with one of the courses that can fill a place', () => {
    expect([now('A1'), now('A2')]).toEqual(['yes', 'yes']);
    expect(now('A1', 'A2')).toBe("One of its core courses, The A1 course or The A2 course, isn't running");
  });
  it('says what is missing', () => {
    expect(now('B1')).toBe("One of its core courses, The B1 course, isn't running");
    expect(now('B1', 'C1')).toBe("2 of its 3 core courses aren't running");
    expect(now('A1', 'A2', 'B1', 'C1')).toBe('None of its 3 core courses is running');
    expect(now('E1', 'E2', 'E3')).toBe('Only 1 of its 4 electives is running, and you need 2');
    expect(now('E1', 'E2', 'E3', 'E4')).toBe('None of its 4 electives is running, and you need 2');
    expect(standing(minor([one('A1'), one('B1')], E), (x) => /[AB]/.test(x)).why).toBe('Neither of its core courses is running');
    expect(standing(minor([one('A1'), one('B1')], [...E, one('E5')]), (x) => /E[123]/.test(x)).why).toBe('Only 2 of its 5 electives are running, and you need 3');
  });
  it('notices when enough courses run but their units fall short', () => {
    const short = minor([one('A1'), one('B1'), one('C1')], [{ options: [c('P1', 3, 'project')] }, { options: [c('P2', 3, 'project')] }, one('E1')]);
    expect(standing(short, () => false).ok).toBe(true);
    expect(standing(short, (x) => x === 'E1').why).toBe("The courses running now don't add up to its 15 units"); // two projects, and only one can count
  });
  it('counts each group a minor asks for some from', () => {
    const of = (pool: string, ...codes: string[]) => codes.map((x) => ({ pool, options: [c(x)] }));
    const g = { ...minor([one('A1'), one('B1')], [...of('Science', 'S1', 'S2'), ...of('Engineering', 'E1', 'E2', 'E3')]), atLeast: { Science: 1, Engineering: 2 } };
    expect(standing(g, (x) => x === 'S1').electives).toEqual({ on: 4, of: 5, need: 3, pools: [{ name: 'Science', on: 1, of: 2, need: 1 }, { name: 'Engineering', on: 3, of: 3, need: 2 }] });
    expect(standing(g, (x) => /S/.test(x)).why).toBe('None of its 2 science electives is running, and you need 1');
    expect(standing(g, (x) => /E[12]/.test(x)).why).toBe('Only 1 of its 3 engineering electives is running, and you need 2');
  });
  it("agrees with the bulletin's lists and Pilani's timetables, counted another way", () => {
    const yaml = (f: string) => parse(readFileSync(new URL(`../src/content/${f}`, import.meta.url), 'utf8'));
    const tables: Timetable[] = yaml('timetables.yaml'), units = new Map<string, any>(yaml('courses.yaml').map((x: any) => [x.code, x]));
    const running = new Set([1, 2].flatMap((sem) => tables.filter((t) => t.campus === 'Pilani' && t.sem === sem).sort((a, b) => b.year - a.year)[0].courses));
    const slots = (l: any[]) => l.map((s) => ({ pool: s.pool, options: (Array.isArray(s) ? s : s.options).map((x: string) => c(x, units.get(x).u, units.get(x).kind)) }));
    for (const f of readdirSync(new URL('../src/content/minors', import.meta.url))) {
      const m = yaml(`minors/${f}`), req = { id: f, name: m.name, requirement: m.requirement, core: slots(m.core), electives: slots(m.electives), atLeast: m.atLeast };
      const on = (l: any[]) => l.filter((s) => s.options.some((x: any) => running.has(x.code))).length;
      const r = standing(req, (x) => !runsAt(x, 'Pilani', tables).now);
      expect([m.name, r.core.on, r.electives.on, r.ok]).toEqual([m.name, on(req.core), on(req.electives), on(req.core) === req.core.length && on(req.electives) >= electivesNeeded(req) && Object.entries(m.atLeast ?? {}).every(([p, n]) => on(req.electives.filter((s) => s.pool === p)) >= (n as number))]);
    }
  });
});

describe('what counts towards a minor', () => {
  const m = minor([one('A1', 'A2'), one('B1')], [...E, { options: [c('P1', 3, 'project')] }, { options: [c('P2', 3, 'project')] }]);
  const got = (done: Record<string, string>) => { const { core, electives } = counting(m, done); return [core, electives].map((l) => l.map((x) => x.code).join()); };
  it('counts one course where two could fill the same place, the better grade first', () => {
    expect(got({ A1: 'B', A2: 'A', B1: 'C' })).toEqual(['A2,B1', '']);
    expect(got({ A1: '', A2: 'E' })).toEqual(['A2', '']);
    expect(got({ A1: '' })).toEqual(['A1', '']);
    const done = { A1: 'B', A2: 'A', B1: 'C' }, { core } = counting(m, done);
    expect(gpa(core.map((x) => ({ u: x.u, g: (done as any)[x.code] })))).toEqual({ units: 6, gpa: 8 }); // A and C, not A, B and C
  });
  it('counts every elective, but one project at most', () => {
    expect(got({ E1: '', E2: 'B', P1: 'C', P2: 'A' })[1].split(',').sort()).toEqual(['E1', 'E2', 'P2']);
  });
});

describe('pages that moved', () => {
  it('are found with and without a slash at the end, on Vercel too', () => {
    const go = (p: string) => movedRoutes.find((r: { src: string }) => new RegExp(r.src).test(p))?.headers.Location;
    for (const [from, to] of Object.entries(MOVED)) expect([go(from), go(from + '/')]).toEqual([to, to]);
    for (const p of ['/', '/minors/data-science/', '/guides/other/', '/rules/', '/sources.html']) expect(go(p)).toBeUndefined();
  });
});
