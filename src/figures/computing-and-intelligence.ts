import { dots, n, range, stroke, type Figure, type P } from './kit.ts';
// A tree of 255 choices, seven deep, with one answer at the edge. The search always opens the most promising branch next. With no hunch
// it goes level by level and opens nearly everything; the better its hunch, the straighter it goes.
const DEEP = 7, GOAL = 44, X = 300, Y = 300, STEP = 40;
type Node = { d: number; i: number };
const angle = ({ d, i }: Node) => ((i + 0.5) / 2 ** d) * 2 * Math.PI - Math.PI / 2;
const far = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
const spot_ = (d: number, a: number): P => [X + d * STEP * Math.cos(a), Y + d * STEP * Math.sin(a)];
const goal: Node = { d: DEEP, i: GOAL };
function search(hunch: number) {
  const seen: Node[] = []; let open: Node[] = [{ d: 0, i: 0 }];
  const worth = (x: Node) => x.d * (1 - hunch) + hunch * 3 * far(angle(x), angle(goal)) * (x.d ? 1 : 0) - hunch * 0.35 * x.d;
  while (open.length) {
    open.sort((a, b) => worth(a) - worth(b) || a.i - b.i);
    const x = open.shift()!; seen.push(x);
    if (x.d === DEEP && x.i === GOAL) break;
    if (x.d < DEEP) open.push({ d: x.d + 1, i: x.i * 2 }, { d: x.d + 1, i: x.i * 2 + 1 });
  }
  return seen;
}
/** Out along the parent's circle, then straight to the child. */
function twig(x: Node) {
  const up = angle({ d: x.d - 1, i: x.i >> 1 }), a = angle(x), r = (x.d - 1) * STEP, [p, q, e] = [spot_(x.d - 1, up), spot_(x.d - 1, a), spot_(x.d, a)];
  return x.d === 1 ? `M${n(p[0])} ${n(p[1])}L${n(e[0])} ${n(e[1])}` : `M${n(p[0])} ${n(p[1])}A${r} ${r} 0 0 ${a > up ? 1 : 0} ${n(q[0])} ${n(q[1])}L${n(e[0])} ${n(e[1])}`;
}
export default {
  says: 'A search for one answer among 128. The better the hunch, the fewer wrong turns it takes.',
  knob: { name: 'How good its hunches are', min: 0, max: 10, step: 1, at: 3, read: (v) => `${search(v / 10).length} of 255 tried` },
  draw(v, { paper, deep, spot }) {
    const seen = search(v / 10).filter((x) => x.d), key = (x: Node) => `${x.d}/${x.i}`, has = new Set(seen.map(key));
    const all = range(DEEP).flatMap((d) => range(2 ** (d + 1)).map((i) => ({ d: d + 1, i })));
    const way = range(DEEP).map((d) => ({ d: d + 1, i: GOAL >> (DEEP - d - 1) }));
    const g = spot_(DEEP, angle(goal));
    return stroke(all.filter((x) => !has.has(key(x))).map(twig).join(''), deep, 3)
      + stroke(seen.map(twig).join(''), paper, 3.4)
      + stroke(way.map(twig).join(''), spot, 9, ' stroke-linejoin="round"') + dots([g], 15, spot);
  },
} satisfies Figure;
