import { getCollection, type CollectionEntry } from 'astro:content';
import type { MinorReq, Slot } from './rules';
import { runsAt, termOf, type Timetable } from './runs';
import { standing } from './standing';
import { forCourse, type Video } from './videos';
import { atAverage, mostly } from './grades';
import type { Paper } from './papers';
import type { Need } from './planner';
import { BOOKS } from '../figures/books';

export const slug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
/** Beside the documents in sources.ts: the timetables BITS publishes each semester, with their lists of textbooks. */
export const TIMETABLES = { verified: '27 Dec 2026' };
/** The site goes by this campus's timetables. Another campus's rows are used only for a textbook that this one doesn't name. */
export const CAMPUS = 'Pilani';
/** Its library's own collection of old question papers, for the ones that papers.yaml doesn't have. */
export const PAPERS = 'https://library.bits-pilani.ac.in/me/pyq/Pilani';

type Course = CollectionEntry<'courses'>['data'] & { id: string };
export type ViewSlot = { options: Course[]; pool?: string };
export type Minor = CollectionEntry<'minors'>['data'] & { id: string; coreSlots: ViewSlot[]; electiveSlots: ViewSlot[]; excludesCS: boolean };
export type Role = { minor: Minor; role: 'core' | 'elective'; pool?: string };
/** One thing a course needs first, met by any of these. Only a course on this site has a page to link to. */
export type NeedFirst = Need & { from: { code: string; title: string; here: boolean }[] };

let cache: ReturnType<typeof build> | undefined;
export const loadAll = () => (cache ??= build());

async function build() {
  const [minorsRaw, coursesRaw, prerequisites, timetablesRaw, textbooks, videosRaw, gradesRaw, papersRaw] = await Promise.all([
    getCollection('minors'), getCollection('courses'), getCollection('prerequisites'),
    getCollection('timetables'), getCollection('textbooks'), getCollection('videos'), getCollection('grades'), getCollection('papers'),
  ]);
  const courses: Course[] = coursesRaw.map((c) => ({ id: c.id, ...c.data }));
  const byCode = new Map(courses.map((c) => [c.code, c]));
  const need = (code: string, where: string) => {
    const c = byCode.get(code);
    // A bad reference fails the build, so a typo never ships.
    if (!c) throw new Error(`${where} refers to ${code}, which is not in src/content/courses.yaml`);
    return c;
  };
  const norm = (s: any, where: string): ViewSlot => {
    const o = Array.isArray(s) ? { options: s } : s;
    return { pool: o.pool, options: o.options.map((x: string) => need(x, where)) };
  };
  const shelf = Object.keys(BOOKS);
  const minors: Minor[] = minorsRaw
    .map((m) => ({
      id: m.id, ...m.data,
      coreSlots: m.data.core.map((s) => norm(s, `Minor ${m.id} (core)`)),
      electiveSlots: m.data.electives.map((s) => norm(s, `Minor ${m.id} (electives)`)),
      excludesCS: m.data.restrictions.some((r) => r.excludesCS),
    }))
    .sort((a, b) => shelf.indexOf(a.id) - shelf.indexOf(b.id));
  const lost = [...minors.filter((m) => !BOOKS[m.id]).map((m) => m.id), ...shelf.filter((id) => !minors.some((m) => m.id === id))];
  if (lost.length) throw new Error(`Only in src/content/minors or only in src/figures/books.ts: ${lost.join(', ')}`);

  const roles = new Map<string, Role[]>();
  for (const m of minors) {
    const add = (s: ViewSlot, role: Role['role']) => s.options.forEach((c) => {
      const list = roles.get(c.code) ?? [];
      if (!list.some((r) => r.minor.id === m.id)) list.push({ minor: m, role, pool: s.pool });
      roles.set(c.code, list);
    });
    m.coreSlots.forEach((s) => add(s, 'core'));
    m.electiveSlots.forEach((s) => add(s, 'elective'));
  }
  // Where a course matters most goes first: the minors it's compulsory for, big ones ahead, and then the rest, small ones ahead.
  const size = (m: Minor) => m.coreSlots.length + m.electiveSlots.length;
  for (const rs of roles.values()) rs.sort((a, b) => Number(b.role === 'core') - Number(a.role === 'core') || (size(b.minor) - size(a.minor)) * (a.role === 'core' ? 1 : -1));
  const unused = courses.filter((c) => !roles.has(c.code));
  if (unused.length) throw new Error(`Courses not used by any minor: ${unused.map((c) => c.code).join(', ')}`);

  const prereqs = new Map(prerequisites.map(({ data: p }) => [need(p.course, 'prerequisites.yaml').code, {
    cite: p.cite,
    needs: p.needs.map((group): NeedFirst => {
      const from = group.flatMap((x) => (typeof x === 'string' ? [{ code: x, title: need(x, 'prerequisites.yaml').title, here: true }] : Object.entries(x).map(([code, title]) => {
        if (byCode.has(code)) throw new Error(`prerequisites.yaml gives ${code} a title, but it's one of the site's own courses`);
        return { code, title, here: false };
      })));
      return { from, any: from.map((c) => c.code), say: [...new Set(from.map((c) => c.title))].join(', ').replace(/, ([^,]+)$/, ' or $1') };
    }),
  }]));

  const all: Timetable[] = timetablesRaw.map((t) => ({ id: t.id, ...t.data, courses: t.data.courses.map((c) => need(c, `Timetable ${t.id}`).code) }));
  const timetables = all.filter((t) => t.campus === CAMPUS);
  const runs = new Map(courses.map((c) => [c.code, runsAt(c.code, CAMPUS, timetables)]));
  /** Courses in neither of this campus's newest timetables, and what those two are called. */
  const idle = courses.map((c) => c.code).filter((c) => !runs.get(c)!.now);
  const newest = ([1, 2] as const).map((sem) => termOf(timetables.filter((t) => t.sem === sem).sort((a, b) => b.year - a.year)[0]));
  const standings = new Map(minors.map((m) => [m.id, standing(toReq(m), (c) => idle.includes(c))]));
  /** The newest list of textbooks for a course: this campus's own, or else another campus's. */
  const books = new Map(textbooks.map(({ data }) => {
    const lists = data.lists.map((l) => {
      const from = all.find((t) => t.id === l.in);
      if (!from) throw new Error(`textbooks.yaml: ${data.course} refers to ${l.in}, which is not in src/content/timetables.yaml`);
      return { books: l.books, from, away: from.campus !== CAMPUS };
    });
    return [need(data.course, 'textbooks.yaml').code, lists.find((l) => !l.away) ?? lists[0]];
  }));
  /** What to watch for each course, best first: the order of the file. */
  const videos = new Map<string, Video[]>(courses.map((c) => [c.code, []]));
  for (const { data: { for: where, at, ...v } } of [...videosRaw].sort((a, b) => a.data.at - b.data.at)) for (const [code, note] of where.map(forCourse)) videos.get(need(code, 'videos.yaml').code)!.push({ ...v, note });
  /** The marks behind each grade, newest semester first. A course with none here was looked up, but its classes are too small to use. */
  const grades = new Map(gradesRaw.map(({ data: { course, ...g } }) => [need(course, 'grades.yaml').code, g]));
  /** Old question papers for each course that has any. */
  const papers = new Map<string, Paper[]>();
  for (const { data } of papersRaw) for (const c of data.courses) {
    if (papers.has(need(c, 'papers.yaml').code)) throw new Error(`papers.yaml has ${c} twice`);
    papers.set(c, data.files);
  }
  /** For each minor: its courses running now that we have grades for, with the grade that average marks last got in each. Codes for
      one and the same class, such as EEE F212 and ECE F212, are one course here. */
  const graded = new Map(minors.map((m) => {
    const core = new Set(m.coreSlots.flatMap((s) => s.options)), list: { c: Course; also: string[]; core: boolean; got: string; same: string }[] = [];
    for (const c of new Set([...core, ...m.electiveSlots.flatMap((s) => s.options)])) {
      const last = runs.get(c.code)!.now && grades.get(c.code)?.classes[0];
      if (!last) continue;
      const same = JSON.stringify(last), twin = list.find((x) => x.same === same);
      if (twin) twin.also.push(c.code); else list.push({ c, also: [], core: core.has(c), got: atAverage(last)!, same });
    }
    return [m.id, { list, most: mostly(list.map((x) => x.got)) }];
  }));
  return { minors, courses, byCode, roles, prereqs, timetables, runs, idle, newest, standings, books, videos, grades, graded, papers };
}

/** Compact, serialisable form of a minor for the interactive tools. */
export function toReq(m: Minor) {
  const s = (x: ViewSlot) => ({ pool: x.pool, options: x.options.map((c) => ({ code: c.code, u: c.u, kind: c.kind, title: c.title })) });
  return {
    id: m.id, name: m.name, requirement: m.requirement,
    core: m.coreSlots.map(s), electives: m.electiveSlots.map(s), atLeast: m.atLeast, excludesCS: m.excludesCS,
  } satisfies MinorReq & Record<string, unknown>;
}
export type ReqJSON = ReturnType<typeof toReq>;
export type { Slot };

export const units = (slots: ViewSlot[]) => slots.reduce((a, s) => a + Math.max(...s.options.map((c) => c.u)), 0);
export const lpu = (c: Course) => (c.l === null ? `${c.u} units` : `${c.l}-${c.p}-${c.u}`);
export const plural = (n: number, s: string) => `${n} ${s}${n === 1 ? '' : 's'}`;
