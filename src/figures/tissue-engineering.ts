import { dots, fill, line, range, thin, type Figure, type P } from './kit.ts';
// A scaffold that cells are grown on, in the shape called a gyroid: sin x cos y + sin y cos z + sin z cos x. It has to be open enough
// for cells and their food to get in, and solid enough to hold. This is one slice of it.
const TURN = 224, CUT = 0.09, GAP = 12, { sin, cos } = Math;
/** How far a point is from the middle of the wall. */
const shape = (x: number, y: number, z: number) => Math.abs(sin(x) * cos(y) + sin(y) * cos(z) + sin(z) * cos(x));
/** That distance all through one block, the largest first, so that "60% open" is exactly the wall that leaves 60% of it empty. */
const all = range(22 ** 3).map((k) => shape(...([k % 22, Math.floor(k / 22) % 22, Math.floor(k / 484)].map((q) => (2 * Math.PI * q) / 22) as [number, number, number]))).sort((a, b) => b - a);
const W = 53, value = (i: number, j: number, t: number) => (i && j && i < W - 1 && j < W - 1 ? t - shape(((i - 1) * GAP * 2 * Math.PI) / TURN + 0.5, ((j - 1) * GAP * 2 * Math.PI) / TURN + 0.9, CUT * 2 * Math.PI) : -0.4);
/** Marching squares: the outline of the wall, as closed loops. */
export function outline(t: number) {
  const next = new Map<string, string>(), at = new Map<string, P>();
  const cross = (i: number, j: number, x: number, y: number) => {
    const key = `${i},${j},${x},${y}`, a = value(i, j, t), b = value(i + x, j + y, t), f = a / (a - b);
    if (!at.has(key)) at.set(key, [(i - 1 + x * f) * GAP, (j - 1 + y * f) * GAP]);
    return key;
  };
  for (const i of range(W - 1)) for (const j of range(W - 1)) {
    const [a, b, c, d] = [value(i, j, t) > 0, value(i + 1, j, t) > 0, value(i + 1, j + 1, t) > 0, value(i, j + 1, t) > 0];
    const top = () => cross(i, j, 1, 0), right = () => cross(i + 1, j, 0, 1), low = () => cross(i, j + 1, 1, 0), left = () => cross(i, j, 0, 1);
    // Going round each cell, the outline leaves through a side that ends the inside and comes back where the inside begins.
    const outs = [a && !b && top, b && !c && right, c && !d && low, d && !a && left], ins = [!a && b && top, !b && c && right, !c && d && low, !d && a && left];
    for (const k of range(4)) if (outs[k]) for (const h of range(4)) { const g = ins[(k + 4 - h) % 4]; if (g) { next.set((outs[k] as () => string)(), g()); break; } }
  }
  const loops: P[][] = [];
  while (next.size) { const loop: P[] = []; let k: string | undefined = next.keys().next().value; while (k && next.has(k)) { loop.push(at.get(k)!); const to: string = next.get(k)!; next.delete(k); k = to; } loops.push(loop); }
  return loops.filter((l) => l.length > 3);
}
export default {
  says: 'A slice through a scaffold for growing tissue. Cells settle on its walls, so it needs room for them to get in.',
  knob: { name: 'How open it is', min: 45, max: 85, step: 5, at: 65, read: (v) => `${v}% empty space` },
  draw(v, { paper, spot }) {
    const loops = outline(all[Math.round((v / 100) * all.length)]);
    const cells = loops.flat().filter(([x, y], i) => i % 5 === 0 && x > 4 && x < 596 && y > 4 && y < 596);
    return fill(loops.map((l) => line(thin([...l, l[0]], 0.8), true)).join(''), paper, ' fill-rule="evenodd"') + dots(cells, 8.5, spot);
  },
} satisfies Figure;
