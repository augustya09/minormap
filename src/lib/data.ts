import { getCollection, type CollectionEntry } from 'astro:content';
import type { MinorReq, Slot } from './rules';
import { runsAt, type Timetable } from './runs';
import { forCourse, type Video } from './videos';

export const slug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
export const SOURCE = { title: 'Minors handbook', date: 'Dec 2022', file: 'minor-doc.pdf', verified: '21 Dec 2026' };
/** The second source: the timetables BITS publishes each semester, with their lists of textbooks. */
export const TIMETABLES = { title: 'BITS timetables', verified: '27 Dec 2026' };

type Course = CollectionEntry<'courses'>['data'] & { id: string };
export type ViewSlot = { options: Course[]; pool?: string };
export type Minor = CollectionEntry<'minors'>['data'] & { id: string; coreSlots: ViewSlot[]; electiveSlots: ViewSlot[]; excludesCS: boolean };
export type Role = { minor: Minor; role: 'core' | 'elective'; pool?: string };

let cache: ReturnType<typeof build> | undefined;
export const loadAll = () => (cache ??= build());

async function build() {
  const [minorsRaw, coursesRaw, offerings, prerequisites, timetablesRaw, textbooks, papersRaw, videosRaw] = await Promise.all([
    getCollection('minors'), getCollection('courses'), getCollection('offerings'), getCollection('prerequisites'),
    getCollection('timetables'), getCollection('textbooks'), getCollection('papers'), getCollection('videos'),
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
  const minors: Minor[] = minorsRaw
    .map((m) => ({
      id: m.id, ...m.data,
      coreSlots: m.data.core.map((s) => norm(s, `Minor ${m.id} (core)`)),
      electiveSlots: m.data.electives.map((s) => norm(s, `Minor ${m.id} (electives)`)),
      excludesCS: m.data.restrictions.some((r) => r.excludesCS),
    }))
    .sort((a, b) => a.order - b.order);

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
  const unused = courses.filter((c) => !roles.has(c.code));
  if (unused.length) throw new Error(`Courses not used by any minor: ${unused.map((c) => c.code).join(', ')}`);

  const offered = new Map(offerings.map((o) => [need(o.data.course, 'offerings.yaml').code, o.data]));
  const prereqs = new Map(prerequisites.map((p) => [need(p.data.course, 'prerequisites.yaml').code, { ...p.data, requires: p.data.requires.map((r) => need(r, 'prerequisites.yaml').code) }]));
  const interchanges = courses.filter((c) => (roles.get(c.code)?.length ?? 0) > 1);

  const timetables: Timetable[] = timetablesRaw.map((t) => ({ id: t.id, ...t.data, courses: t.data.courses.map((c) => need(c, `Timetable ${t.id}`).code) }));
  const byTable = new Map(timetables.map((t) => [t.id, t]));
  /** Campuses we have timetables for, the one with the most first. */
  const campuses = [...new Set(timetables.map((t) => t.campus))].sort((a, b) => timetables.filter((t) => t.campus === b).length - timetables.filter((t) => t.campus === a).length);
  const runs = new Map(courses.map((c) => [c.code, campuses.map((x) => runsAt(c.code, x, timetables))]));
  const books = new Map(textbooks.map(({ data }) => [need(data.course, 'textbooks.yaml').code, data.lists.map((l) => {
    const from = byTable.get(l.in);
    if (!from) throw new Error(`textbooks.yaml: ${data.course} refers to ${l.in}, which is not in src/content/timetables.yaml`);
    return { ...l, from };
  })]));
  const rank = (x: string) => (campuses.includes(x) ? campuses.indexOf(x) : campuses.length);
  const papers = papersRaw.map((p) => ({ id: p.id, ...p.data })).sort((a, b) => rank(a.campus) - rank(b.campus));
  /** What to watch for each course, best first: the order of the file. */
  const videos = new Map<string, Video[]>(courses.map((c) => [c.code, []]));
  for (const { data: { for: where, at, ...v } } of [...videosRaw].sort((a, b) => a.data.at - b.data.at)) for (const [code, note] of where.map(forCourse)) videos.get(need(code, 'videos.yaml').code)!.push({ ...v, note });
  return { minors, courses, byCode, roles, offered, prereqs, interchanges, timetables, campuses, runs, books, papers, videos };
}

/** Compact, serialisable form of a minor for the interactive tools. */
export function toReq(m: Minor) {
  const s = (x: ViewSlot) => ({ pool: x.pool, options: x.options.map((c) => ({ code: c.code, u: c.u, kind: c.kind, title: c.title })) });
  return {
    id: m.id, name: m.name, line: m.line, color: m.color, requirement: m.requirement,
    core: m.coreSlots.map(s), electives: m.electiveSlots.map(s), excludesCS: m.excludesCS,
  } satisfies MinorReq & Record<string, unknown>;
}
export type ReqJSON = ReturnType<typeof toReq>;
export type { Slot };

export const units = (slots: ViewSlot[]) => slots.reduce((a, s) => a + Math.max(...s.options.map((c) => c.u)), 0);
export const lpu = (c: Course) => (c.l === null ? `${c.u} units` : `${c.l}-${c.p}-${c.u}`);
