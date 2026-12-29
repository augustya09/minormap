import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob, file } from 'astro/loaders';
import { parse } from 'yaml';
import { EXAMS, type Exam } from './lib/papers';
import { CITE } from './lib/sources';

export const slug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
const code = z.string().regex(/^[A-Z]+ [FG]\d{3}$/, 'Course codes look like "CS F320"');
/** The page a fact is on, such as "bulletin IV-129" or "regs 43". */
const cite = z.string().regex(CITE, 'Give a page as "bulletin IV-129", "regs 43" or "handbook 8"');
const slot = z.union([z.array(code).min(1), z.object({ options: z.array(code).min(1), pool: z.string().optional() })]);
const fact = z.object({ text: z.string(), cite });

const minors = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/minors' }),
  schema: z.object({
    name: z.string(),
    line: z.string().length(2),
    areas: z.array(z.enum(['computing', 'maths', 'business', 'engineering', 'science', 'humanities'])),
    offeredBy: z.string().optional(),
    requirement: z.object({ courses: z.number(), units: z.number() }),
    cite,
    pitch: z.string(),
    about: z.string(),
    core: z.array(slot).min(1).max(4),
    electives: z.array(slot).min(2),
    /** How many electives have to come from each group, where BITS says. The names are the electives' own "pool". */
    atLeast: z.record(z.string(), z.number().int().min(1)).optional(),
    /** Who can take it, where that isn't everyone. */
    restrictions: z.array(fact.extend({ excludesCS: z.boolean().optional() })).default([]),
    /** What would change a student's plans: a line of the contents each, with its answer in a few words. */
    notes: z.array(fact.extend({ ask: z.string(), answer: z.string() })).default([]),
    /** Our own view. The skills are only for the search. */
    careers: z.object({ roles: z.array(z.string()), skills: z.array(z.string()) }),
  }),
});

/** Astro hands entries back sorted by id, so each one also carries its place in the file: declare "at" where that matters. */
const yamlList = (path: string, idFrom?: (x: any) => string) =>
  file(path, { parser: (t) => (parse(t) as any[]).map((x, at) => (idFrom ? { id: idFrom(x), at, ...x } : x)) });

const courses = defineCollection({
  loader: yamlList('src/content/courses.yaml', (c) => slug(c.code)),
  schema: z.object({
    code,
    title: z.string(),
    l: z.number().nullable(),
    p: z.number().nullable(),
    u: z.number(),
    kind: z.enum(['project']).optional(),
    unitsNote: z.string().optional(),
    about: z.string().optional(),
    /** Where BITS describes it, if "about" sums that up. Without it, "about" is only our words for its title. */
    page: z.string().regex(/^VI-\d+$/).optional(),
  }),
});

const rules = defineCollection({
  loader: yamlList('src/content/rules.yaml', (r) => r.id),
  schema: z.object({ part: z.enum(['takes', 'steps', 'grades', 'also']), ask: z.string(), answer: z.string(), title: z.string(), cite: z.union([cite, z.array(cite)]), text: z.string(), caveat: z.string().optional(), at: z.number() }),
});
const prerequisites = defineCollection({
  loader: yamlList('src/content/prerequisites.yaml', (p) => slug(p.course)),
  // Each of "needs" is one requirement, met by any of its courses. One that isn't on the site comes with its title.
  schema: z.object({ course: code, needs: z.array(z.array(z.union([code, z.record(code, z.string())])).min(1)).min(1), cite }),
});
// Everything below comes from BITS's own pages, so a link to anywhere else is a mistake.
const bits = z.url().refine((u) => /^https:\/\/([a-z]+\.)+?bits-pilani\.ac\.in\//.test(u), 'Only https links to bits-pilani.ac.in');
const campus = z.enum(['Pilani', 'Hyderabad', 'Goa']);
const timetables = defineCollection({
  loader: yamlList('src/content/timetables.yaml'),
  schema: z.object({ campus, year: z.number().int().min(2010), sem: z.union([z.literal(1), z.literal(2), z.literal('summer')]), url: bits, courses: z.array(code).min(1) }),
});
const textbooks = defineCollection({
  loader: yamlList('src/content/textbooks.yaml', (t) => slug(t.course)),
  schema: z.object({
    course: code,
    lists: z.array(z.object({
      in: z.string(),
      page: z.number().int().min(1),
      books: z.array(z.object({ title: z.string(), by: z.string().optional(), note: z.string().optional(), free: z.boolean().optional() })),
    })).min(1),
  }),
});
// Lectures on YouTube, chosen by us. A row is a playlist or one video, and "for" lists the courses it suits.
const videos = defineCollection({
  loader: yamlList('src/content/videos.yaml', (v) => v.list ?? v.video),
  schema: z.object({
    list: z.string().regex(/^(PL|UU)[\w-]{16,}$/, 'A playlist id starts with PL, or with UU for everything on a channel').optional(),
    video: z.string().regex(/^[\w-]{11}$/, 'A video id is 11 characters long').optional(),
    title: z.string(),
    by: z.string(),
    for: z.array(z.union([code, z.record(code, z.string())])).min(1),
    at: z.number(),
  }).refine((v) => !v.list !== !v.video, 'Give either a list or a video'),
});
// The marks behind each grade, on The Curve. scripts/grades.mjs writes the file.
const grades = defineCollection({
  loader: yamlList('src/content/grades.yaml', (g) => slug(g.course)),
  schema: z.object({
    course: code, parts: z.literal(true).optional(),
    classes: z.array(z.object({ year: z.number().int().min(2020), sem: z.union([z.literal(1), z.literal(2)]), avg: z.number().positive(), from: z.array(z.number().nullable()).length(8) })),
  }),
});
// Old question papers, each a file in one shared Google Drive folder. A row is one class, under every code it runs as.
const papers = defineCollection({
  loader: yamlList('src/content/papers.yaml', (p) => slug(p.courses[0])),
  schema: z.object({
    courses: z.array(code).min(1),
    files: z.array(z.strictObject({
      exam: z.enum(Object.keys(EXAMS) as [Exam, ...Exam[]]),
      year: z.number().int().min(2000).optional(),
      sem: z.union([z.literal(1), z.literal(2), z.literal('summer')]).optional(),
      title: z.string().optional(),
      has: z.enum(['answers', 'both']).optional(),
      away: z.literal(true).optional(),
      id: z.string().regex(/^[\w-]{25,}$/, "That isn't a Google Drive file's id"),
      from: z.enum(['library', 'studydeck']),
      file: z.string(),
    }).refine((p) => p.year || !p.sem, 'A semester needs its year')).min(1),
  }),
});
const glossary = defineCollection({
  loader: yamlList('src/content/glossary.yaml'),
  schema: z.object({ term: z.string(), def: z.string() }),
});

export const collections = { minors, courses, rules, prerequisites, timetables, textbooks, videos, grades, papers, glossary };
