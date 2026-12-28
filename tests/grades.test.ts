import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { GRADES, atAverage, mostly, type Class } from '../src/lib/grades';
import { LETTERS, fromPage, toClass } from '../scripts/grades.mjs';

const read = (f: string) => parse(readFileSync(new URL(`../src/content/${f}`, import.meta.url), 'utf8'));
const rows: { course: string; classes: Class[] }[] = read('grades.yaml');
const all = rows.flatMap((r) => r.classes.map((c) => ({ ...c, course: r.course, is: `${r.course}, ${c.year} semester ${c.sem}` })));

describe('the marks behind each grade', () => {
  it('are there for half the courses, each once, newest semester first', () => {
    const codes = new Set(read('courses.yaml').map((c: any) => c.code));
    expect(rows.filter((r) => !codes.has(r.course))).toEqual([]);
    expect(new Set(rows.map((r) => r.course)).size).toBe(rows.length);
    expect(rows.filter((r) => r.classes.length).length).toBeGreaterThan(codes.size / 2);
    for (const r of rows) { const when = r.classes.map((c) => c.year * 10 + c.sem); expect(when, r.course).toEqual([...new Set(when)].sort((a, b) => b - a)); }
  });
  it('go down from A to E, with the average somewhere among them', () => {
    for (const c of all) {
      const from = c.from.filter((n) => n !== null) as number[];
      expect(from.length, c.is).toBeGreaterThan(3);
      expect(from, c.is).toEqual([...new Set(from)].sort((a, b) => b - a));
      expect(atAverage(c), c.is).toBeTruthy();
    }
  });
  // The Curve doesn't say which campus its numbers are for. If a class isn't on Pilani's timetable, they aren't Pilani's.
  it('are all for classes that Pilani ran that semester', () => {
    const ran = new Map(read('timetables.yaml').filter((t: any) => t.campus === 'Pilani').map((t: any) => [`${t.year}-${t.sem}`, new Set(t.courses)]));
    expect(all.filter((c) => !(ran.get(`${c.year}-${c.sem}`) as Set<string> | undefined)?.has(c.course)).map((c) => c.is)).toEqual([]);
  });
});

describe('what an average student got', () => {
  const c = (avg: number): Class => ({ year: 2025, sem: 1, avg, from: [126, 116, null, 89, 78, 51, 36, null] });
  it('is the highest grade whose lowest mark the average reaches', () => {
    expect([126, 125.9, 100, 88.9, 78, 36].map((n) => atAverage(c(n)))).toEqual(['A', 'A-', 'B-', 'C', 'C', 'D']);
    expect(atAverage(c(20))).toBeUndefined();
  });
  it('is summed up over several courses, ties and all', () => {
    expect(mostly(['B-', 'C', 'B-', 'B'])).toBe('B- in 2 of 4 courses');
    expect(mostly(['C', 'B-', 'C', 'B-', 'B'])).toBe('B- or C in 4 of 5 courses');
    expect([['B-', 'B-', 'B-'], ['C', 'C'], ['B'], []].map(mostly)).toEqual(['B- in all 3 courses', 'C in both courses', 'B in one course', 'No marks to show']);
  });
});

describe('bringing them in from The Curve', () => {
  const o = { 'Academic Year': '2025-2026', Semester: 1, 'Class Average': 87.27, A: '160-126', 'A-': '121-116', B: '113-102', 'B-': '99-89', C: '86-78', 'C-': '67-51', D: '42-36', E: null };
  const page = (data: unknown) => { const s = JSON.stringify(`6:["$",{"course":${JSON.stringify(data)},"x":"}"}]`); return `<script>self.__next_f.push([1,"0:[]"])</script><script>self.__next_f.push([1,${s.slice(0, 60)}"])</script><script>self.__next_f.push([1,"${s.slice(60)}])</script>`; };
  it('uses the same letters as the site', () => expect(LETTERS).toEqual(GRADES.map(([g]) => g)));
  it('finds the course in a page, even with brackets in its name', () => {
    const course = { code: 'CS F320', name: 'DATA } "SCIENCE" {', offerings: [o] };
    expect(fromPage(page(course))).toEqual(course);
    expect(() => fromPage('<p>All new</p>')).toThrow(/changed/);
  });
  it('keeps the lowest mark for each grade, and never the highest, which is somebody’s own', () => expect(toClass(o)).toEqual({ year: 2025, sem: 1, avg: 87.27, from: [126, 116, 102, 89, 78, 51, 36, null] }));
  it('leaves out a class so small that a cut-off is one person’s marks', () => {
    expect(toClass({ ...o, B: null, 'B-': null, C: null, 'C-': null, D: null })).toBeNull();
    expect(toClass({ ...o, A: '126-126', 'A-': '116-116', B: '102-102', 'B-': '89-89' })).toBeNull();
    expect(toClass({ ...o, 'Class Average': 0 })).toBeNull();
  });
});
