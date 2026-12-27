import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { parse } from 'yaml';
import { KINDS, hasMaterial, type Study } from '../src/lib/studydeck';

const read = (f: string) => readFileSync(new URL(`../src/content/${f}.yaml`, import.meta.url), 'utf8');
const rows: (Study & { code: string })[] = parse(read('studydeck')).map((r: any) => ({ handouts: [], ...r }));
const codes = new Set(parse(read('courses')).map((c: any) => c.code));

describe('what StudyDeck has', () => {
  it('is about courses on this site, one line each', () => {
    expect(rows.filter((r) => !codes.has(r.code))).toEqual([]);
    expect(new Set(rows.map((r) => r.code)).size).toBe(rows.length);
  });
  // StudyDeck is for signed-in students and this site is public.
  it('is counts and semesters only: no file names, people or links', () => {
    const kinds = KINDS.map((k) => k.id as string);
    for (const { code, handouts, ...counts } of rows) {
      expect(Object.keys(counts).filter((k) => !kinds.includes(k)), code).toEqual([]);
      expect(Object.values(counts).every((n) => Number.isInteger(n) && (n as number) > 0), code).toBe(true);
      expect(handouts.every((h) => /^20\d\d-\d\d Sem [12]$/.test(h)), code).toBe(true);
    }
    expect(read('studydeck')).not.toMatch(/https?:|access=|\.(pdf|pptx?|docx?|zip)\b/i);
  });
  it('lists handouts once each, oldest first', () => {
    for (const r of rows) expect(r.handouts, r.code).toEqual([...new Set(r.handouts)].sort());
  });
  // A course page shows both, so they mustn't contradict each other.
  it('has handouts only for semesters in which a BITS timetable lists the course', () => {
    const ran = new Set(parse(read('timetables')).flatMap((t: any) => t.courses.map((c: string) => `${c} ${t.year}-${String((t.year + 1) % 100).padStart(2, '0')} Sem ${t.sem}`)));
    expect(rows.flatMap((r) => r.handouts.map((h) => `${r.code} ${h}`)).filter((x) => !ran.has(x))).toEqual([]);
  });
  it('has a handout wherever it has nothing else to study from, as the pages say', () => {
    expect(rows.filter((r) => !hasMaterial(r) && !r.handouts.length).map((r) => r.code)).toEqual([]);
  });
});
