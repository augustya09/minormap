// Institute-wide minor rules from the handbook (p.4-5). Pure data, used by fit, planner and tracker.
export const RULES = {
  coreMax: { courses: 4, units: 12 },
  electiveMin: { courses: 2, units: 6 },
  overlapMax: { courses: 2, units: 6 },
  projectMax: 1,
  minGpa: 4.5,
  source: 'Minors handbook (Dec 2022), p.4-5',
} as const;

export type C = { code: string; u: number; kind?: 'project' };
export type Slot = { options: C[]; pool?: string };
export type MinorReq = {
  id: string;
  name: string;
  requirement: { courses: number; units: number };
  core: Slot[];
  electives: Slot[];
  excludesCS?: boolean;
};
