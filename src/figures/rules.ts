import { fill, n, range, stroke, type Figure } from './kit.ts';
import { RULES } from '../lib/rules.ts';
// Five places on a shelf, for the five courses of most minors. The bright books are ones your degree makes you take anyway:
// two of them can stand on the shelf, and any more lie beside it. The outlines are the courses still to take.
const PLACES = 5, W = 78, GAP = 14, X = (600 - PLACES * W - (PLACES - 1) * GAP) / 2, FLOOR = 520;
const tall = [330, 296, 318, 284, 308];
const box = (x: number, y: number, w: number, h: number) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`;

export default {
  says: 'A minor takes five courses or more. At most two of the ones your degree makes you take can be among them.',
  knob: { name: 'Compulsory courses you share with it', min: 0, max: 5, step: 1, at: 3, read: (v) => `${v}, so ${PLACES - Math.min(v, RULES.overlapMax.courses)} more to take` },
  draw(v, { paper, deep, spot, cloth }) {
    const in_ = Math.min(v, RULES.overlapMax.courses), x = (i: number) => X + i * (W + GAP);
    const standing = range(in_).map((i) => box(x(i), FLOOR - tall[i], W, tall[i]));
    const bands = range(in_).map((i) => `M${x(i)} ${FLOOR - tall[i] + 26}h${W}m0 ${tall[i] - 52}h${-W}`);
    const open = range(PLACES - in_).map((i) => i + in_).map((i) => box(x(i) + 2, FLOOR - tall[i] + 2, W - 4, tall[i] - 2));
    // The ones over the limit, in a pile in front of the shelf.
    const pile = range(v - in_).map((i) => box(X + 120 + (i % 2) * 16, 584 - i * 26 - 24, 250, 24));
    return fill(box(-600, FLOOR, 1800, 80), deep) + fill(standing.join(''), spot) + stroke(bands.join(''), cloth, 3) + stroke(open.join(''), paper, 3, ' stroke-dasharray="9 8"') + fill(pile.join(''), spot) + stroke(range(v - in_).map((i) => `M${X + 138 + (i % 2) * 16} ${584 - i * 26 - 24}v24m214 0v-24`).join(''), cloth, 3);
  },
} satisfies Figure;
