// Where the facts come from. In src/content a fact names its page as "bulletin IV-129", "regs 43" or "handbook 8".
export const SOURCES = {
  bulletin: { name: 'Academic Bulletin 2025-26', short: 'Bulletin', url: 'https://www.bits-pilani.ac.in/wp-content/uploads/uploadsnew/Academic-Bulletin-2025-26.pdf', size: '34 MB' },
  regs: { name: 'Academic Regulations 2023', short: 'Regulations', url: 'https://academic.bits-pilani.ac.in/Downloads/Academic-Regulations-2023.pdf', size: '1 MB' },
  /** Not published, so there's nothing to link to. */
  handbook: { name: 'minors handbook of December 2022', short: 'Minors handbook', url: '', size: '' },
};
/** The marks behind each grade are from here and not from BITS, so wherever we show them there's a link to its own page. */
export const CURVE = { name: 'The Curve', url: 'https://curve.thepilani.online/', read: '28 Dec 2026', page: (code: string) => `https://curve.thepilani.online/course/${code.replace(' ', '-')}` };
/** When we last compared every entry with them. */
export const CHECKED = '28 Dec 2026';
export const CITE = /^(?:bulletin (II|III|IV|VI)-\d+|regs \d+|handbook \d+)$/;
/** What to add to the number printed on a page to get its place in the PDF. The bulletin numbers each part from 1. */
const BEFORE: Record<string, number> = { II: 107, III: 144, IV: 208, VI: 609, regs: 3 };

export type Cited = { from: keyof typeof SOURCES; page: string; text: string; /** the PDF, open at that page */ url?: string };
export function cite(ref: string): Cited {
  if (!CITE.test(ref)) throw new Error(`"${ref}" isn't a page we can point to`);
  const [from, page] = ref.split(' ') as [Cited['from'], string], [part, n] = page.includes('-') ? page.split('-') : [from, page];
  const { short, url } = SOURCES[from];
  return { from, page, text: `${short}, page ${page}`, url: url ? `${url}#page=${BEFORE[part] + Number(n)}` : undefined };
}
