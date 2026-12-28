import { fill, line, range, stroke, type Figure, type P } from './kit.ts';
// A plate with a hole, pulled from above and below, cut into pieces the way a computer does it. Each piece is coloured by the load it
// carries, from Kirsch's exact answer of 1898: beside the hole it's three times what the rest of the plate carries.
const HOLE = 104;
/** The load at a point, as a multiple of the pull: von Mises, from the three stresses there. */
export function load([x, y]: P) {
  const r = Math.max(HOLE, Math.hypot(x - 300, y - 300)), q = Math.atan2(x - 300, y - 300), k = (HOLE / r) ** 2, c = Math.cos(2 * q), s = Math.sin(2 * q);
  const out = (1 - k + (1 - 4 * k + 3 * k * k) * c) / 2, round = (1 + k - (1 + 3 * k * k) * c) / 2, twist = (-(1 + 2 * k - 3 * k * k) * s) / 2;
  return Math.sqrt(out * out - out * round + round * round + 3 * twist * twist);
}
export default {
  says: 'A plate with a hole, pulled from above and below. The metal beside the hole carries three times the load.',
  knob: { name: 'Pieces the computer cuts it into', min: 2, max: 9, step: 1, at: 6, read: (v) => `${8 * v * v} pieces` },
  draw(v, { paper, deep, spot }) {
    const round = 8 * v, out = v;
    const at = (i: number, j: number): P => {
      const a = (2 * Math.PI * i) / round, [s, c] = [Math.sin(a), Math.cos(a)], edge = 300 / Math.max(Math.abs(s), Math.abs(c)), r = HOLE + (edge - HOLE) * (j / out) ** 1.55;
      return [300 + r * s, 300 + r * c];
    };
    const tones = [{ to: 0.55, ink: deep, more: '' }, { to: 0.85, ink: deep, more: ' opacity=".5"' }, { to: 1.12, ink: '', more: '' }, { to: 1.4, ink: paper, more: ' opacity=".34"' }, { to: 1.95, ink: paper, more: ' opacity=".82"' }, { to: 9, ink: spot, more: '' }].map((t) => ({ ...t, d: '' }));
    const whole = ([x, y]: P): P => [Math.round(x), Math.round(y)];
    for (const j of range(out)) {
      const tone = range(round).map((i) => { const [a, b] = [at(i + 0.5, j), at(i + 0.5, j + 1)], q = load([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); return tones.findIndex((t) => q < t.to); });
      // Neighbours of one colour are drawn as one shape. Start where the colour changes, so none is cut in two.
      const first = Math.max(0, tone.findIndex((t, i) => t !== tone[(i + round - 1) % round]));
      for (let k = 0; k < round; ) {
        const i = first + k; let len = 1;
        while (k + len < round && tone[(i + len) % round] === tone[i % round]) len++;
        const side = range(len + 1);
        tones[tone[i % round]].d += line([...side.map((s) => whole(at(i + s, j))), ...side.reverse().map((s) => whole(at(i + s, j + 1)))], true);
        k += len;
      }
    }
    const rings = range(out).map((j) => line(range(round).map((i) => whole(at(i, j))), true)), spokes = range(round).map((i) => line([at(i, 0), at(i, out)].map(whole)));
    return tones.map((t) => (t.ink ? fill(t.d, t.ink, t.more) : '')).join('') + stroke(rings.join('') + spokes.join(''), paper, 2.2);
  },
} satisfies Figure;
