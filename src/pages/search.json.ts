import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { loadAll, slug } from '../lib/data';
import { GUIDES, STUDY, TOOLS } from '../lib/nav';
import type { Doc } from '../lib/search';

export const GET: APIRoute = async () => {
  const { minors, courses, roles } = await loadAll();
  const terms = await getCollection('glossary');
  const docs: Doc[] = [
    ...minors.map((m) => ({ t: m.name, k: 'minor' as const, u: `/minors/${m.id}/`, s: m.pitch, x: `${m.line} ${m.areas.join(' ')} ${m.careers.skills.join(' ')} ${m.careers.roles.join(' ')}` })),
    ...courses.map((c) => ({ t: `${c.code} ${c.title}`, k: 'course' as const, u: `/courses/${slug(c.code)}/`, s: roles.get(c.code)!.map((r) => r.minor.name).join(', '), x: c.code.replace(' ', '') })),
    ...terms.map((g) => ({ t: g.data.term, k: 'term' as const, u: `/guides/glossary/#${g.id}`, s: g.data.def.slice(0, 90) + (g.data.def.length > 90 ? '…' : '') })),
    ...[STUDY, ...GUIDES].map((g) => ({ ...g, k: 'guide' as const })),
    ...TOOLS.map((g) => ({ ...g, k: 'tool' as const })),
  ];
  return new Response(JSON.stringify(docs), { headers: { 'content-type': 'application/json' } });
};
