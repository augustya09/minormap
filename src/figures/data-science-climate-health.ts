import { fill, type Figure } from './kit.ts';
// The simplest model of an outbreak: everyone is either not yet ill, ill or recovered. One bar is three days, and it splits the whole
// town into the three.
const BARS = 50, DAYS = 3, ILL = 10;
export function outbreak(each: number) {
  let s = 0.996, i = 0.004;
  const days = [{ s, i }];
  for (let k = 1; k < BARS * DAYS * 10; k++) { const caught = (each / ILL) * s * i * 0.1, better = (i / ILL) * 0.1; s -= caught; i += caught - better; if (k % (DAYS * 10) === 0) days.push({ s, i }); }
  return days;
}
export default {
  says: 'An outbreak, day by day from the left. The bright hill is everyone who is ill at the same time.',
  knob: { name: 'How many people each patient infects', min: 1.4, max: 5, step: 0.2, at: 3, read: (v) => v.toFixed(1) },
  draw(v, { paper, deep, spot }) {
    const days = outbreak(v), at = (k: number) => k * 12 + 1.5;
    const bars = (from: (d: (typeof days)[number]) => number, to: (d: (typeof days)[number]) => number) => days.map((d, k) => { const a = Math.round(from(d) * 600), b = Math.round(to(d) * 600); return b > a ? `M${at(k)} ${a}h9v${b - a}h-9z` : ''; }).join('');
    // From the top down: not yet ill, recovered, ill.
    return fill(bars(() => 0, (d) => d.s), paper) + fill(bars((d) => d.s, (d) => 1 - d.i), deep) + fill(bars((d) => 1 - d.i, () => 1), spot);
  },
} satisfies Figure;
