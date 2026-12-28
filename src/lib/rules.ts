// BITS's rules for every minor, as numbers: its bulletin (IV-129) and its regulations (pages 7, 28 and 44). Pure data, used by the tools.
export const RULES = {
  coreMax: { courses: 4, units: 12 },
  electiveMin: { courses: 2, units: 6 },
  overlapMax: { courses: 2, units: 6 },
  projectMax: 1,
  minGpa: 4.5,
  /** Electives a student can take on top of the ones the degree needs. */
  extraElectives: 4,
  /** Higher-degree courses, the ones with a G in the code, that a first-degree student can normally take in a semester. */
  higherMax: 1,
} as const;

export type C = { code: string; u: number; kind?: 'project' };
export type Slot = { options: C[]; pool?: string };
export type MinorReq = {
  id: string;
  name: string;
  requirement: { courses: number; units: number };
  core: Slot[];
  electives: Slot[];
  /** How many electives have to come from each pool, where BITS says. */
  atLeast?: Record<string, number>;
  excludesCS?: boolean;
};
