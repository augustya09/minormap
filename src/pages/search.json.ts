import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { loadAll, slug } from '../lib/data';
import { RULE_WORDS, TOOLS } from '../lib/nav';
import type { Doc } from '../lib/search';

export const GET: APIRoute = async () => {
  const { minors, courses, roles } = await loadAll();
  const [terms, rules] = await Promise.all([getCollection('glossary'), getCollection('rules')]);
  const docs: Doc[] = [
    ...minors.map((m) => ({ t: m.name, k: 'minor' as const, u: `/minors/${m.id}/`, s: m.coreSlots.map((s) => s.options[0].title).join(', '), x: `${m.line} ${m.areas.join(' ')} ${m.careers.skills.join(' ')} ${m.careers.roles.join(' ')}` })),
    ...courses.map((c) => ({ t: `${c.code} ${c.title}`, k: 'course' as const, u: `/courses/${slug(c.code)}/`, s: roles.get(c.code)!.map((r) => r.minor.name).join(', '), x: c.code.replace(' ', '') })),
    ...rules.map((r) => ({ t: r.data.title, k: 'rule' as const, u: `/rules/#${r.id}`, x: RULE_WORDS[r.id] })),
    ...terms.map((g) => ({ t: g.data.term, k: 'term' as const, u: `/rules/#${g.id}`, s: g.data.def.slice(0, 90) + (g.data.def.length > 90 ? '…' : '') })),
    ...TOOLS.map(({ u, t, s, x }) => ({ u, t, s, x, k: 'tool' as const })),
  ];
  return new Response(JSON.stringify(docs), { headers: { 'content-type': 'application/json' } });
};
