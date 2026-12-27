import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob, file } from 'astro/loaders';
import { parse } from 'yaml';

export const slug = (code: string) => code.toLowerCase().replace(/\s+/g, '-');
const code = z.string().regex(/^[A-Z]+ [FG]\d{3}$/, 'Course codes look like "CS F320"');
const page = z.number().int().min(1).max(33);
const slot = z.union([z.array(code).min(1), z.object({ options: z.array(code).min(1), pool: z.string().optional() })]);
const fact = z.object({ text: z.string(), page });

const minors = defineCollection({
  loader: glob({ pattern: '*.yaml', base: './src/content/minors' }),
  schema: z.object({
    name: z.string(),
    line: z.string().length(2),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    order: z.number(),
    areas: z.array(z.enum(['computing', 'maths', 'business', 'engineering', 'science', 'humanities'])),
    offeredBy: z.string().optional(),
    requirement: z.object({ courses: z.number(), units: z.number() }),
    pages: z.object({ about: page, table: page }),
    pitch: z.string(),
    about: z.string(),
    core: z.array(slot).min(1).max(4),
    electives: z.array(slot).min(2),
    restrictions: z.array(fact.extend({ excludesCS: z.boolean().optional() })).default([]),
    notes: z.array(fact).default([]),
    discrepancies: z.array(fact).default([]),
    quotes: z.array(z.object({ text: z.string(), who: z.string(), page })).default([]),
    forWho: z.array(z.string()),
    skip: z.array(z.string()),
    careers: z.object({ industries: z.array(z.string()), roles: z.array(z.string()), skills: z.array(z.string()) }),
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
  }),
});

const rules = defineCollection({
  loader: yamlList('src/content/rules.yaml'),
  schema: z.object({ title: z.string(), page, text: z.string(), caveat: z.string().optional() }),
});
const offerings = defineCollection({
  loader: yamlList('src/content/offerings.yaml'),
  schema: z.object({ course: code, pattern: z.enum(['odd', 'even']), campus: z.string(), page, note: z.string() }),
});
const prerequisites = defineCollection({
  loader: yamlList('src/content/prerequisites.yaml'),
  schema: z.object({ course: code, requires: z.array(code), page, note: z.string() }),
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
const papers = defineCollection({
  loader: yamlList('src/content/papers.yaml'),
  schema: z.object({ campus, url: bits, note: z.string() }),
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
const quotes = defineCollection({
  loader: yamlList('src/content/quotes.yaml'),
  schema: z.object({ text: z.string(), who: z.string(), page }),
});
const myths = defineCollection({
  loader: yamlList('src/content/myths.yaml'),
  schema: z.object({ myth: z.string(), fact: z.string(), page }),
});
const glossary = defineCollection({
  loader: yamlList('src/content/glossary.yaml'),
  schema: z.object({ term: z.string(), def: z.string() }),
});
const changelog = defineCollection({
  loader: yamlList('src/content/changelog.yaml'),
  schema: z.object({ date: z.coerce.date(), title: z.string(), text: z.string() }),
});

export const collections = { minors, courses, rules, offerings, prerequisites, timetables, textbooks, papers, videos, quotes, myths, glossary, changelog };
