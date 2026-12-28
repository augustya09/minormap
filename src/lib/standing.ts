// Whether a minor can be finished with the courses that are running now and, if it can't, why not.
// Pure functions, shared by the home page, the minors' own pages, the comparison and the tests.
import { fit } from './fit';
import { RULES, type C, type MinorReq, type Slot } from './rules';

type Named = C & { title: string };
export type Standing = {
  /** How many core courses are running, and how many there are. A choice between two counts once. */
  core: { on: number; of: number };
  electives: { on: number; of: number; /** how many the minor needs */ need: number; /** the same for each group it asks for some from */ pools: { name: string; on: number; of: number; need: number }[] };
  ok: boolean;
  why?: string;
};

/** The electives left to take once every core course is done. */
export const electivesNeeded = (m: Pick<MinorReq, 'core' | 'requirement' | 'atLeast'>) => Math.max(RULES.electiveMin.courses, m.requirement.courses - m.core.length, Object.values(m.atLeast ?? {}).reduce((a, n) => a + n, 0));

export function standing(minor: Omit<MinorReq, 'core'> & { core: { options: Named[] }[] }, idle: (code: string) => boolean): Standing {
  const runs = (s: Slot) => s.options.some((c) => !idle(c.code));
  const live = (s: Slot) => ({ ...s, options: s.options.filter((c) => !idle(c.code)) });
  const off = minor.core.filter((s) => !runs(s)), of = minor.core.length;
  const electives = minor.electives.filter(runs), pool = minor.electives.length, need = electivesNeeded(minor);
  const pools = Object.entries(minor.atLeast ?? {}).map(([name, need]) => ({ name, need, on: electives.filter((s) => s.pool === name).length, of: minor.electives.filter((s) => s.pool === name).length }));
  const at = { core: { on: of - off.length, of }, electives: { on: electives.length, of: pool, need, pools } }, short = pools.find((p) => p.on < p.need);
  const few = (on: number, of: number, kind: string, need: number) => (on ? `Only ${on} of its ${of} ${kind} ${on === 1 ? 'is' : 'are'} running, and you need ${need}` : `None of its ${of} ${kind} is running, and you need ${need}`);

  let why: string | undefined;
  if (off.length === of) why = of === 2 ? 'Neither of its core courses is running' : `None of its ${of} core courses is running`;
  else if (off.length === 1) why = `One of its core courses, ${off[0].options.map((c) => c.title).join(' or ')}, isn't running`;
  else if (off.length) why = `${off.length} of its ${of} core courses aren't running`;
  else if (electives.length < need) why = few(electives.length, pool, 'electives', need);
  else if (short) why = few(short.on, short.of, `${short.name.toLowerCase()} electives`, short.need);
  // The numbers can look fine and still not add up, say with too few units or two project courses.
  else if (!fit({ minor: { ...minor, core: minor.core.map(live), electives: electives.map(live) }, overlap: new Set() }).feasible) why = `The courses running now don't add up to its ${minor.requirement.units} units`;
  return { ...at, ok: !why, why };
}
