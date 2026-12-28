import { dots, fill, n, range, ring, type Figure, type P } from './kit.ts';
// Grover's search: one item among 64 is the right one. Every step moves likelihood from all the others to it, and after six steps
// it's all but certain. A circle's area is how likely its item is, so its radius is what physicists call the amplitude.
const SIDE = 8, ALL = SIDE * SIDE, RIGHT = 2 * SIDE + 5, turn = Math.asin(1 / Math.sqrt(ALL)), FULL = 236;
export const sure = (steps: number) => Math.sin((2 * steps + 1) * turn) ** 2;
const at = (i: number): P => [37.5 + (i % SIDE) * 75, 37.5 + Math.floor(i / SIDE) * 75];
export default {
  says: 'A quantum search for one item among 64. The bigger a circle, the likelier that item is what you find.',
  knob: { name: 'Steps taken', min: 0, max: 6, step: 1, at: 2, read: (k) => `${k}, and ${(sure(k) * 100).toFixed(k === 6 ? 1 : 0)}% sure` },
  draw(k, { paper, spot, deep }) {
    const big = FULL * Math.sqrt(sure(k)), rest = FULL * Math.sqrt((1 - sure(k)) / (ALL - 1)), [x, y] = at(RIGHT);
    const others = range(ALL).filter((i) => i !== RIGHT).map(at);
    return fill(ring(x, y, big), spot) + dots(others, 3.2, deep) + dots(others, Math.max(0.8, rest), paper) + `<path d="M${n(x)} ${n(y)}h0" stroke="${deep}" stroke-width="7" stroke-linecap="round"/>`;
  },
} satisfies Figure;
