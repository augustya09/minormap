import { dots, line, range, stroke, type Figure, type P } from './kit.ts';
// The Lok Sabha has 543 elected seats, so 272 are needed for a majority. Every seat is here, in curved rows.
export const SEATS = 543, HALF = 272;
const ROWS = 13, X = 300, Y = 560, IN = 104, STEP = 14.8;
const seats: { p: P; a: number }[] = (() => {
  const radius = range(ROWS).map((i) => IN + i * STEP), sum = radius.reduce((a, b) => a + b, 0);
  const each = radius.map((r) => Math.round((SEATS * r) / sum)); each[ROWS - 1] += SEATS - each.reduce((a, b) => a + b, 0);
  return radius.flatMap((r, i) => range(each[i]).map((k) => { const a = Math.PI - (Math.PI * k) / (each[i] - 1); return { p: [X + r * Math.cos(a), Y - r * Math.sin(a)] as P, a }; })).sort((a, b) => b.a - a.a);
})();
export default {
  says: 'The 543 seats of the Lok Sabha. With every member there, a majority is 272.',
  knob: { name: 'Seats in favour', min: 0, max: SEATS, step: 1, at: 298, read: (v) => (v >= HALF ? `${v}: a majority` : `${v}: ${HALF - v} short`) },
  draw(v, { paper, deep, spot }) {
    const p = seats.map((s) => s.p), out = IN + ROWS * STEP + 14;
    return dots(p.slice(v), 5.4, deep) + dots(p.slice(0, v), 5.4, v >= HALF ? spot : paper) + stroke(line([[X, Y - IN + 22], [X, Y - out]]), paper, 4);
  },
} satisfies Figure;
