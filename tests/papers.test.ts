import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { count, EXAMS, fileOf, keysOf, nameOf, rows, sumOf, viewOf, whenOf, zipped, type Exam, type Paper } from '../src/lib/papers';
import { search, type Doc } from '../src/lib/search';

const read = (f: string) => parse(readFileSync(new URL(`../src/content/${f}`, import.meta.url), 'utf8'));
const classes: { courses: string[]; files: Paper[] }[] = read('papers.yaml');
const all = classes.flatMap((c) => c.files.map((f) => ({ ...f, of: c.courses.join(', ') })));
const kinds = Object.keys(EXAMS) as Exam[];

describe('the list of old papers', () => {
  it('has only courses on this site, each in one class', () => {
    const codes = new Set(read('courses.yaml').map((c: any) => c.code)), listed = classes.flatMap((c) => c.courses);
    expect(listed.filter((c) => !codes.has(c))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
    expect(classes.filter((c) => !c.files.length)).toEqual([]);
  });
  it('gives no year that hasn’t started', () => {
    const newest = Math.max(...read('timetables.yaml').map((t: any) => t.year));
    expect(all.filter((p) => p.year && (p.year < 2000 || p.year > newest)).map((p) => p.file)).toEqual([]);
  });
  it('has each file once for an exam', () => { // a file can hold the papers of two years, and is then listed under both
    const seen = all.map((p) => `${p.of} ${p.exam} ${p.year} ${p.sem} ${p.id}`);
    expect(seen.filter((s, i) => seen.indexOf(s) !== i)).toEqual([]);
  });
  // Our own words, and the names in the folder: nobody's email or ID number may get in through either.
  it('names no one', () => {
    expect(all.filter((p) => /@|\b(19|20)\d\d\s?[A-Z0-9]{2,4}\s?\d{3,4}\s?[PGH]?\b.*\b[PGH]\b|\b20\d\d[A-Z][A-Z0-9]\w{2}\d{4}/.test(`${p.title ?? ''} ${p.file}`)).map((p) => p.file)).toEqual([]);
  });
  it('tells apart the files of one exam', () => {
    for (const c of classes) for (const row of rows(c.files, kinds)) for (const s of row.of) {
      const said = (s?.files ?? []).map((p) => Object.values(nameOf(p)).join(' '));
      expect(said.filter((x, i) => said.indexOf(x) !== i), `${c.courses[0]} ${s?.exam} ${s?.when}`).toEqual([]);
    }
  });
  it('gives every file a place of its own on the page', () => {
    for (const c of classes) { const keys = [...keysOf(c.files).values()]; expect(new Set(keys).size, c.courses[0]).toBe(c.files.length); expect(keys.filter((k) => !/^[a-z0-9-]+$/.test(k))).toEqual([]); }
  });
  it('puts every file in the table once, newest first', () => {
    for (const c of classes) {
      const table = rows(c.files, kinds), shown = table.flatMap((r) => r.of.flatMap((s) => s?.files ?? []));
      expect(shown.length, c.courses[0]).toBe(c.files.length);
      const years = table.map((r) => r.of.find(Boolean)!.files[0].year ?? 0);
      expect(years, c.courses[0]).toEqual([...years].sort((a, b) => b - a));
    }
  });
});

describe('a paper', () => {
  const p = (over: Partial<Paper> = {}): Paper => ({ exam: 'midsem', year: 2024, sem: 2, id: 'a'.repeat(33), from: 'library', file: 'x.pdf', ...over });
  it('is called by what it is, and by what sets it apart', () => {
    const say = (over: Partial<Paper>) => { const { name, more } = nameOf(p(over)); return more ? `${name} | ${more}` : name; };
    expect([say({}), say({ has: 'answers' }), say({ has: 'both' }), say({ title: 'Part B', has: 'answers' }), say({ title: 'Make-up' }), say({ away: true })]).toEqual(['Paper', 'Answers', 'Paper with answers', 'Answers | Part B', 'Paper | make-up', 'Paper | another campus']);
    expect([say({ exam: 'quiz', title: 'Quiz 2', has: 'answers' }), say({ exam: 'tutorial', title: 'Tutorial 1' }), say({ exam: 'lab', title: 'Lab 3', file: 'x.zip' })]).toEqual(['Quiz 2 | answers', 'Tutorial 1', 'Lab 3 | zip']);
  });
  it('says when it was set, as far as anyone knows', () => {
    expect([whenOf(p()), whenOf(p({ sem: 'summer' })), whenOf(p({ sem: undefined })), whenOf(p({ year: undefined, sem: undefined }))]).toEqual(['Semester 2, 2024-25', 'Summer 2025', '2024-25', 'Year not known']);
  });
  it('opens in Google’s viewer and downloads from Google, and a zip only downloads', () => {
    const id = 'a'.repeat(33);
    expect(viewOf(p())).toBe(`https://drive.google.com/file/d/${id}/preview`);
    expect(fileOf(p())).toBe(`https://drive.usercontent.google.com/download?id=${id}&export=download`);
    expect([zipped(p()), zipped(p({ file: 'Lab.ZIP' }))]).toEqual([false, true]);
  });
  it('counts once however many places it has', () => {
    const a = p(), b = p({ id: 'b'.repeat(33), year: 2019 });
    expect(count([[a, b], [a], undefined])).toBe(2);
    expect([sumOf([a, b]), sumOf([a]), sumOf([p({ year: undefined, sem: undefined })])]).toEqual(['2 files since 2019-20', '1 file, 2024-25', '1 file']);
  });
});

describe('searching for old papers', () => {
  const docs: Doc[] = [
    { t: 'CS F212 Database Systems', k: 'course', u: '/courses/cs-f212/', x: 'CSF212 ds', p: '95 files since 2007-08' },
    { t: 'CS F372 Operating Systems', k: 'course', u: '/courses/cs-f372/', x: 'CSF372 os', p: '45 files since 2015-16' },
    { t: 'PHY F244 Modern Physics Lab', k: 'course', u: '/courses/phy-f244/', x: 'PHYF244 mpl' },
    { t: 'Data Science', k: 'minor', u: '/minors/data-science/', x: 'python databases', p: '155 files' },
    { t: 'Past papers', k: 'paper', u: '/papers/', x: 'pyq previous year question paper midsem compre' },
    { t: 'What the compre covers', k: 'rule', u: '/rules/#components', x: 'midsem compre quiz' },
  ];
  const first = (q: string) => search(docs, q)[0]?.u;
  it('goes to the papers of the course or minor asked about', () => {
    expect(['cs f212 pyq', 'database systems previous year papers', 'os midsem 2023', 'CSF372 compre solutions', 'data science question papers'].map(first)).toEqual(['/courses/cs-f212/#papers', '/courses/cs-f212/#papers', '/courses/cs-f372/#papers', '/courses/cs-f372/#papers', '/papers/#data-science']);
  });
  it('goes to all of them when no course is named, and to the course itself when it has none', () => {
    expect(['pyq', 'past papers', 'previous year question papers'].map(first)).toEqual(['/papers/', '/papers/', '/papers/']);
    expect(first('modern physics lab pyq')).toBe('/courses/phy-f244/');
  });
  it('leaves every other search as it was', () => {
    expect(['cs f212', 'database systems', 'data science'].map(first)).toEqual(['/courses/cs-f212/', '/courses/cs-f212/', '/minors/data-science/']);
  });
});
