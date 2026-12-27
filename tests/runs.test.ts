import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { answer, longOf, pack, pieces, ruleOf, runsAt, shortOf, termOf, unpack, yearOf, type Timetable } from '../src/lib/runs';

const yaml = (f: string) => parse(readFileSync(new URL(`../src/content/${f}.yaml`, import.meta.url), 'utf8')) as any[];
const tt = (year: number, sem: Timetable['sem'], courses: string[], campus = 'Pilani'): Timetable => ({ id: `${campus}-${year}-${sem}`, campus, year, sem, url: '', courses });
const all = [
  tt(2026, 1, ['A F1', 'B F1', 'F F1']),
  tt(2025, 'summer', ['B F1', 'E F1']),
  tt(2025, 2, ['B F1', 'C F1']),
  tt(2025, 1, ['A F1', 'B F1', 'F F1']),
  tt(2024, 2, ['C F1']),
  tt(2024, 1, ['A F1', 'D F1']),
  tt(2023, 2, ['C F1', 'F F1']),
  tt(2023, 1, ['B F1', 'D F1']),
  tt(2024, 1, ['C F1'], 'Hyderabad'),
];
const at = (c: string, campus = 'Pilani') => runsAt(c, campus, all);

describe('when a course runs', () => {
  it('names years and semesters the way BITS does', () => {
    expect(yearOf(2026)).toBe('2026-27');
    expect(yearOf(2099)).toBe('2099-00');
    expect(termOf({ year: 2025, sem: 2 })).toBe('Semester 2, 2025-26');
    expect(termOf({ year: 2025, sem: 'summer' })).toBe('Summer 2026');
  });
  it('finds the years and semesters a line must not split', () => {
    expect(pieces('CS F317 is in 3-2, but not since 2023-24.')).toEqual(['CS F317 is in ', '3-2', ', but not since ', '2023-24', '.']);
    expect(pieces('Summer 2026')).toEqual(['Summer 2026']);
  });
  it('goes by the newest timetable of each semester', () => {
    expect(['A F1', 'B F1', 'C F1', 'D F1', 'Z F1'].map((c) => at(c).now)).toEqual([1, 'both', 2, null, null]);
    expect(['A F1', 'B F1', 'C F1', 'D F1', 'Z F1'].map((c) => shortOf(at(c)))).toEqual(['Sem 1', 'Both', 'Sem 2', 'Not since 2024-25', 'Not listed']);
    expect(['A F1', 'B F1', 'C F1', 'D F1', 'Z F1'].map((c) => longOf(at(c)))).toEqual(['Semester 1', 'Both semesters', 'Semester 2', 'Not since 2024-25', 'Not listed']);
  });
  it('says what it counted', () => {
    expect(answer(at('A F1'))).toEqual({ head: 'Semester 1', text: 'In 3 of 4 Semester 1 timetables since 2023-24, and no Semester 2 one.' });
    expect(answer(at('B F1'))).toEqual({ head: 'Both semesters', text: 'In 3 of 4 Semester 1 and 1 of 3 Semester 2 timetables since 2023-24.' });
    expect(answer(at('D F1'))).toEqual({ head: 'Not lately', text: 'Last listed in Semester 1, 2024-25. In 2 of 7 timetables since 2023-24.' });
    expect(answer(at('F F1'))).toEqual({ head: 'Semester 1', text: 'In 2 of 4 Semester 1 timetables since 2023-24. Semester 2 last had it in 2023-24.' });
    expect(answer(at('Z F1'))).toEqual({ head: 'Not listed', text: "It isn't in any of the 7 timetables since 2023-24." });
  });
  it('keeps campuses and summers apart', () => {
    expect(at('C F1', 'Hyderabad').now).toBe(1);
    expect(at('E F1').last).toBeUndefined();
    expect(at('E F1').summers.map(termOf)).toEqual(['Summer 2026']);
    expect(at('A F1', 'Goa')).toMatchObject({ now: null, since: '', first: { of: 0 }, second: { of: 0 } });
  });
  it('gives the planner a rule only as strong as the record', () => {
    expect(ruleOf(at('A F1'))).toEqual({ offered: 'odd', soft: false, why: 'Pilani has listed it only in Semester 1 (3 times since 2023-24)', gap: undefined, summer: undefined });
    expect(ruleOf(at('C F1', 'Hyderabad'))).toMatchObject({ offered: 'odd', soft: true, why: 'Hyderabad has listed it only in Semester 1 (once since 2024-25)' });
    expect(ruleOf(at('B F1'))).toEqual({ gap: undefined, summer: 'summer 2026' });
    expect(ruleOf(at('D F1'))).toMatchObject({ offered: 'odd', soft: true, gap: 'last in Semester 1, 2024-25' });
    expect(ruleOf(at('F F1'))).toMatchObject({ offered: 'odd', soft: true, why: "Pilani hasn't listed it in Semester 2 since 2023-24" });
    expect(ruleOf(at('Z F1'))).toEqual({ gap: 'never listed', summer: undefined });
  });
  it('never lets the planner and the course page disagree', () => {
    const T = yaml('timetables') as Timetable[];
    for (const { code } of yaml('courses')) for (const campus of ['Pilani', 'Hyderabad']) {
      const r = runsAt(code, campus, T), rule = ruleOf(r);
      if (r.now) expect([code, rule.offered, rule.gap]).toEqual([code, { 1: 'odd', 2: 'even', both: undefined }[r.now], undefined]);
      else expect(rule.gap, code).toBeTruthy();
    }
  });
  it('survives being packed for the planner', () => {
    const codes = ['A F1', 'B F1', 'C F1', 'D F1', 'E F1', 'F F1', 'Z F1'];
    const back = unpack(JSON.parse(JSON.stringify(pack(all, codes))), codes);
    for (const c of codes) for (const x of ['Pilani', 'Hyderabad']) expect(ruleOf(runsAt(c, x, back))).toEqual(ruleOf(runsAt(c, x, all)));
  });
});

describe('the timetable data', () => {
  const T = yaml('timetables') as Timetable[], B = yaml('textbooks'), C = new Set(yaml('courses').map((c) => c.code));
  it('has one row per timetable, with an id that says which', () => {
    expect(new Set(T.map((t) => t.id)).size).toBe(T.length);
    for (const t of T) {
      expect(t.id).toBe(`${t.campus.toLowerCase()}-${t.year}-${t.sem}`);
      expect(new Set(t.courses).size, `${t.id} lists a course twice`).toBe(t.courses.length);
      for (const c of t.courses) expect(C.has(c), `${t.id}: ${c}`).toBe(true);
    }
  });
  it('has no missing semester between the first and the last', () => {
    for (const campus of new Set(T.map((t) => t.campus))) {
      const s = T.filter((t) => t.campus === campus && t.sem !== 'summer').map((t) => t.year * 2 + Number(t.sem)).sort((a, b) => a - b);
      expect(s).toEqual(s.map((_, i) => s[0] + i));
    }
  });
  it('lists textbooks once per campus, from a timetable we have, for courses we have', () => {
    const ids = new Map(T.map((t) => [t.id, t]));
    expect(new Set(B.map((b) => b.course)).size).toBe(B.length);
    for (const b of B) {
      expect(C.has(b.course)).toBe(true);
      const campuses = b.lists.map((l: any) => ids.get(l.in)?.campus);
      expect(campuses.every(Boolean), `${b.course} points at a timetable we don't have`).toBe(true);
      expect(new Set(campuses).size).toBe(campuses.length);
      for (const l of b.lists) for (const k of l.books) expect(k.title.trim().length, b.course).toBeGreaterThan(3);
    }
  });
});
