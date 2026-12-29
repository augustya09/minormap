import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { loadAll, plural, slug, type Minor } from '../lib/data';
import { count, sumOf } from '../lib/papers';
import { RULE_WORDS, TOOLS } from '../lib/nav';
import type { Doc } from '../lib/search';

/** "os" for Operating Systems, and "poe" as well as "pe" for Principles of Economics. */
const initials = (t: string) => { const w = t.toLowerCase().match(/[a-z]+/g)!, of = (l: string[]) => l.map((x) => x[0]).join(''); return [...new Set([of(w), of(w.filter((x) => !/^(and|of|the|in|for|to|on|an?|with)$/.test(x)))])].filter((x) => x.length > 1).join(' '); };

export const GET: APIRoute = async () => {
  const { minors, courses, roles, papers } = await loadAll();
  const of = (m: Minor) => count([...m.coreSlots, ...m.electiveSlots].flatMap((s) => s.options.map((c) => papers.get(c.code))));
  const [terms, rules] = await Promise.all([getCollection('glossary'), getCollection('rules')]);
  const docs: Doc[] = [
    ...minors.map((m) => ({ t: m.name, k: 'minor' as const, u: `/minors/${m.id}/`, s: m.coreSlots.map((s) => s.options[0].title).join(', '), x: `${m.line} ${m.areas.join(' ')} ${m.careers.skills.join(' ')} ${m.careers.roles.join(' ')}`, p: plural(of(m), 'file') })),
    ...courses.map((c) => ({ t: `${c.code} ${c.title}`, k: 'course' as const, u: `/courses/${slug(c.code)}/`, s: roles.get(c.code)!.map((r) => r.minor.name).join(', '), x: `${c.code.replace(' ', '')} ${initials(c.title)}`, p: papers.has(c.code) ? sumOf(papers.get(c.code)!) : undefined })),
    { t: 'Past papers', k: 'paper', u: '/papers/', s: `${count(papers.values()).toLocaleString('en-IN')} old papers, answers, tutorials and lab sheets, by minor and course.`, x: 'pyq pyqs previous year question paper midsem compre quiz solutions exam download' },
    ...rules.map((r) => ({ t: r.data.title, k: 'rule' as const, u: `/rules/#${r.id}`, x: RULE_WORDS[r.id] })),
    ...terms.map((g) => ({ t: g.data.term, k: 'term' as const, u: `/rules/#${g.id}`, s: g.data.def.slice(0, 90) + (g.data.def.length > 90 ? '…' : '') })),
    ...TOOLS.map(({ u, t, s, x }) => ({ u, t, s, x, k: 'tool' as const })),
  ];
  return new Response(JSON.stringify(docs), { headers: { 'content-type': 'application/json' } });
};
