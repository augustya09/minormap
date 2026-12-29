// Old question papers. Each is a file in one shared Google Drive folder: we link to it and keep no copy.
import { termOf, yearOf, type Term } from './runs';

/** What a paper is from, in the order a page shows them. */
export const EXAMS = { midsem: 'Midsem', compre: 'Compre', quiz: 'Quizzes and tests', tutorial: 'Tutorials and problem sets', lab: 'Lab sheets and tests', other: 'Notes and samples' };
export type Exam = keyof typeof EXAMS;
export type Paper = {
  exam: Exam;
  /** The year the academic year starts in. Without it, nobody knows. */
  year?: number;
  sem?: Term;
  /** What tells it from the others of that exam and semester. */
  title?: string;
  /** What's in it, when that's more than the questions. */
  has?: 'answers' | 'both';
  /** It was set at another campus. */
  away?: true;
  id: string;
  from: 'library' | 'studydeck';
  /** Its name in the folder. */
  file: string;
};

/** Google's own page for reading a file, which other sites may show in a frame. */
export const viewOf = (p: Pick<Paper, 'id'>) => `https://drive.google.com/file/d/${p.id}/preview`;
/** The file itself, which a browser saves. */
export const fileOf = (p: Pick<Paper, 'id'>) => `https://drive.usercontent.google.com/download?id=${p.id}&export=download`;
/** Google can't show what's in a zip, so there's nothing to open but the file. */
export const zipped = (p: Pick<Paper, 'file'>) => /\.zip$/i.test(p.file);

const at = (p: Pick<Paper, 'year' | 'sem'>) => (p.year ?? 0) * 10 + (p.sem === 'summer' ? 3 : (p.sem ?? 0));
export const whenOf = (p: Pick<Paper, 'year' | 'sem'>) => (!p.year ? 'Year not known' : p.sem ? termOf({ year: p.year, sem: p.sem }) : yearOf(p.year));

/** All the files of one exam in one semester. */
export type Sitting = { exam: Exam; when: string; files: Paper[] };
/** One semester's row of a table, with a sitting for each exam it has, newest first. What has no year goes last. */
export function rows(papers: Paper[], exams: Exam[]): { when: string; of: (Sitting | undefined)[] }[] {
  const mine = papers.filter((p) => exams.includes(p.exam));
  return [...new Set(mine.map(at))].sort((a, b) => b - a).map((n) => {
    const here = mine.filter((p) => at(p) === n), when = whenOf(here[0]);
    return { when, of: exams.map((exam) => { const files = here.filter((p) => p.exam === exam); return files.length ? { exam, when, files } : undefined; }) };
  });
}

const big = (p: Paper) => p.exam === 'midsem' || p.exam === 'compre';
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) && !/^(Part|Set|Section|Quiz) /.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** What it's called where its exam and semester are already said: a midsem is a paper or its answers, and a quiz goes by its own name. */
export function nameOf(p: Paper): { name: string; more: string } {
  const what = p.has === 'answers' ? 'Answers' : p.has === 'both' ? 'Paper with answers' : 'Paper';
  const name = big(p) || !p.title ? what : p.title;
  const more = [name === what ? p.title && lower(p.title) : p.has === 'answers' ? 'answers' : p.has === 'both' && 'with answers', p.away && 'another campus', zipped(p) && 'zip'];
  return { name, more: more.filter(Boolean).join(', ') };
}

/** An address on its page for every paper, such as #midsem-2024-2-answers. */
export function keysOf(papers: Paper[]): Map<Paper, string> {
  const taken = new Map<string, number>(), keys = new Map<Paper, string>();
  for (const p of papers) {
    const key = [p.exam, p.year ? [p.year, p.sem].filter(Boolean).join('-') : 'undated', p.title, p.has].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const n = (taken.get(key) ?? 0) + 1;
    taken.set(key, n);
    keys.set(p, n > 1 ? `${key}-${n}` : key);
  }
  return keys;
}

/** How many files there are in these, each counted once however many courses or exams it's for. */
export const count = (lists: Iterable<Paper[] | undefined>) => new Set([...lists].flatMap((l) => l ?? []).map((p) => p.id)).size;

/** "27 files since 2018-19", or "1 file, 2026-27". */
export function sumOf(papers: Paper[]): string {
  const n = count([papers]), years = papers.flatMap((p) => p.year ?? []), first = Math.min(...years);
  const many = `${n} file${n === 1 ? '' : 's'}`;
  return !years.length ? many : new Set(years).size === 1 ? `${many}, ${yearOf(first)}` : `${many} since ${yearOf(first)}`;
}
