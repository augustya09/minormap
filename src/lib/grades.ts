// BITS letter grades and their points, as in the Academic Regulations. Shown with a "check the current
// regulations" note wherever they're used.
export const GRADES: [string, number][] = [['A', 10], ['A-', 9], ['B', 8], ['B-', 7], ['C', 6], ['C-', 5], ['D', 4], ['E', 2]];
export const POINTS = Object.fromEntries(GRADES);
export function gpa(rows: { u: number; g: string }[]) {
  const graded = rows.filter((r) => r.g in POINTS && r.u > 0);
  const units = graded.reduce((a, r) => a + r.u, 0);
  return { units, gpa: units ? graded.reduce((a, r) => a + r.u * POINTS[r.g], 0) / units : null };
}
/** Average grade point needed over `left` more units to reach `target`, given what's done. */
export function needed(done: { units: number; gpa: number | null }, left: number, target: number) {
  if (left <= 0) return null;
  const have = (done.gpa ?? 0) * done.units;
  return (target * (done.units + left) - have) / left;
}
export const letterFor = (p: number) => (p <= 0 ? 'anything' : GRADES.slice().reverse().find(([, v]) => v >= p)?.[0] ?? null);
