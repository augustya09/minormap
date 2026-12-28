// How well a student's answers fit each minor. This is our own judgement, not BITS's: each minor gets
// 0-3 points per strength and career direction, and answers are scored against them. Every result explains itself.
export type Answers = {
  branch: string; year: string; interests: string[]; strengths: string[]; goal: string; load: string; why: string; shape: string;
};
type Profile = { s: Record<string, number>; g: Record<string, number>; b?: Record<string, number> };
export const PROFILES: Record<string, Profile> = {
  aeronautics: { s: { maths: 2, making: 3 }, g: { core: 3, research: 2 }, b: { mech: 1 } },
  'biomedical-engineering': { s: { making: 3, analysis: 2, maths: 1 }, g: { core: 3, research: 2, startup: 1 }, b: { bio: 1, ece: 1 } },
  'computational-economics': { s: { maths: 2, analysis: 3, code: 2 }, g: { data: 3, finance: 2, research: 2, policy: 1 }, b: { econ: 1 } },
  'computational-mechanics': { s: { maths: 3, code: 2, making: 1 }, g: { core: 3, research: 2, data: 1 }, b: { mech: 1 } },
  'computing-and-intelligence': { s: { code: 3, maths: 2 }, g: { tech: 3, data: 2, startup: 1 } },
  'data-science': { s: { code: 2, maths: 2, analysis: 3 }, g: { data: 3, tech: 2, finance: 1, research: 1 }, b: { cs: 1 } },
  'data-science-climate-health': { s: { analysis: 3, code: 2, maths: 1 }, g: { data: 3, policy: 2, research: 2 } },
  'english-studies': { s: { writing: 3 }, g: { creative: 2, research: 1, policy: 1 } },
  entrepreneurship: { s: { people: 3, making: 1, analysis: 1 }, g: { startup: 3, finance: 1 } },
  'film-and-media': { s: { writing: 2, making: 2, people: 1 }, g: { creative: 3, startup: 1 } },
  finance: { s: { analysis: 3, maths: 2 }, g: { finance: 3, startup: 1, data: 1 }, b: { econ: 1 } },
  management: { s: { people: 3, analysis: 2 }, g: { startup: 2, finance: 1, policy: 1, core: 1 } },
  'materials-science': { s: { making: 2, maths: 1, analysis: 1 }, g: { core: 3, research: 2 }, b: { mech: 1 } },
  nanoscience: { s: { making: 2, analysis: 2, maths: 1 }, g: { research: 3, core: 2 }, b: { bio: 1 } },
  pep: { s: { writing: 3, analysis: 2 }, g: { policy: 3, research: 2, finance: 1 }, b: { econ: 1 } },
  physics: { s: { maths: 3, analysis: 2 }, g: { research: 3, data: 1, core: 1 }, b: { ece: 1 } },
  'public-policy': { s: { writing: 2, analysis: 2, people: 2 }, g: { policy: 3, research: 1 } },
  'quantum-information': { s: { maths: 3, code: 2 }, g: { research: 3, tech: 2 }, b: { sci: 1, ece: 1 } },
  'robotics-and-automation': { s: { making: 3, code: 2, maths: 1 }, g: { core: 3, tech: 2, startup: 1 }, b: { ece: 1, mech: 1 } },
  'semiconductor-devices': { s: { making: 2, maths: 2, analysis: 1 }, g: { core: 3, tech: 2, research: 1 }, b: { ece: 1 } },
  'supply-chain-analytics': { s: { analysis: 3, maths: 2 }, g: { data: 2, core: 2, finance: 1 }, b: { mech: 1 } },
  'tissue-engineering': { s: { making: 2, analysis: 2 }, g: { research: 3, core: 2, startup: 1 }, b: { bio: 1 } },
  'water-and-sanitation': { s: { making: 1, analysis: 1, people: 1 }, g: { core: 2, policy: 2, research: 2 }, b: { bio: 1 } },
};
export const Q = {
  branch: [['cs', 'Computer Science'], ['ece', 'ECE, EEE or ENI'], ['mech', 'Mechanical, Manufacturing, Chemical or Civil'], ['bio', 'Biology, Pharmacy or Chemistry'], ['sci', 'M.Sc. Physics or Mathematics'], ['econ', 'M.Sc. Economics'], ['other', 'Something else']],
  year: [['1', '1st year'], ['2', '2nd year'], ['3', '3rd year or later']],
  interests: [['computing', 'Computing'], ['maths', 'Maths and data'], ['business', 'Business and economics'], ['engineering', 'Engineering'], ['science', 'Science'], ['humanities', 'Humanities and media']],
  strengths: [['code', 'Programming'], ['maths', 'Maths'], ['analysis', 'Working with data'], ['writing', 'Reading and writing'], ['making', 'Building things'], ['people', 'Leading people']],
  goal: [['tech', 'Software or AI'], ['data', 'Data and analytics'], ['finance', 'Finance or consulting'], ['core', 'Core engineering'], ['research', "Research or a master's"], ['startup', 'Your own company'], ['policy', 'Policy, government or NGOs'], ['creative', 'Media, writing or design']],
  load: [['light', 'As little as possible'], ['medium', 'Some is fine'], ['heavy', 'As much as it takes']],
  why: [['placements', 'Placements and jobs'], ['curiosity', 'Interest in the subject'], ['higher', 'Higher studies'], ['switch', 'Changing field later']],
  shape: [['flexible', 'Many to choose from'], ['guided', 'Mostly set courses'], ['either', 'Either']],
} as const;
const label = (k: keyof typeof Q, v: string) => (Q[k] as readonly (readonly [string, string])[]).find(([x]) => x === v)?.[1] ?? v;

type M = { id: string; name: string; areas: string[]; requirement: { courses: number }; core: unknown[]; electives: { options: unknown[] }[]; excludesCS?: boolean };
export function score(m: M, a: Answers) {
  const p = PROFILES[m.id];
  const why: string[] = [];
  const low = (t: string) => t[0].toLowerCase() + t.slice(1); // mid-sentence, but AI stays AI
  let s = 0, max = 0;
  const wInt = a.why === 'curiosity' ? 1.5 : 1, wGoal = a.why === 'placements' || a.why === 'switch' ? 1.5 : a.why === 'higher' ? 1.2 : 1;
  // interests vs the minor's areas
  const hits = a.interests.filter((i) => m.areas.includes(i));
  s += hits.length * 2 * wInt; max += Math.min(2, Math.max(1, a.interests.length)) * 2 * wInt;
  if (hits.length) why.push(`Fits your interest in ${hits.map((h) => low(label('interests', h))).join(', ')}`);
  // strengths
  const st = a.strengths.map((x) => [x, p.s[x] ?? 0] as const).filter(([, v]) => v);
  s += st.reduce((t, [, v]) => t + v, 0); max += Math.max(1, a.strengths.length) * 3;
  const top = st.filter(([, v]) => v >= 2).map(([x]) => low(label('strengths', x)));
  if (top.length) why.push(`Uses ${top.join(', ')}`);
  // goal
  const g = p.g[a.goal] ?? 0;
  s += g * 2 * wGoal; max += 6 * wGoal;
  if (g >= 2) why.push(`Leads towards ${low(label('goal', a.goal))}`);
  if (a.why === 'higher' && (p.g.research ?? 0) >= 2) { s += 2; why.push('Useful for higher studies'); }
  max += a.why === 'higher' ? 2 : 0;
  // branch affinity
  const b = p.b?.[a.branch] ?? 0;
  s += b * 2; max += 2;
  if (b) why.push('Close to your degree');
  // workload and shape
  const heavy = m.requirement.courses > 5;
  if (a.load === 'light') { if (heavy) { s -= 2; why.splice(2, 0, 'Needs 6 courses, not 5'); } else s += 1; }
  max += a.load === 'light' ? 1 : 0;
  const choice = m.electives.reduce((t, e) => t + e.options.length, 0) / Math.max(2, m.requirement.courses - m.core.length);
  if (a.shape === 'flexible') { max += 1; if (choice >= 4) { s += 1; why.push('Many electives to choose from'); } }
  if (a.shape === 'guided') { max += 1; if (m.core.length >= 3) { s += 1; why.push('Mostly set courses'); } }
  const blocked = !!m.excludesCS && a.branch === 'cs';
  return { pct: blocked ? 0 : Math.max(0, Math.min(99, Math.round((s / max) * 100))), why, blocked };
}

/** The score in words: a percentage would claim more than a few questions can tell. */
export const inWords = (pct: number) => (pct >= 60 ? 'Strong match' : pct >= 40 ? 'Good match' : pct >= 25 ? 'Partial match' : 'Weak match');
