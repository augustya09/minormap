import { fill, n, range, ring, type Figure, type P } from './kit.ts';
// Three subjects and what they share. The arcs are worked out from where the circles cross.
const R = 172;
export default {
  says: 'Three ways of looking at one question, and what they share.',
  knob: { name: 'How much they overlap', min: 0, max: 10, step: 1, at: 5, read: (v) => (v < 1 ? 'Side by side' : v > 9 ? 'Nearly the same' : 'Some') },
  draw(v, { paper, deep, spot, cloth }) {
    const d = 196 - v * 17, at = range(3).map((i): P => [300 + d * Math.sin((i * 2 * Math.PI) / 3 + Math.PI), 316 - d * Math.cos((i * 2 * Math.PI) / 3 + Math.PI)]);
    const cross = (a: P, b: P): [P, P] | null => { const w = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2; if (w >= R) return null; const h = Math.sqrt(R * R - w * w), m: P = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], u: P = [(b[1] - a[1]) / (2 * w), (a[0] - b[0]) / (2 * w)]; return [[m[0] + u[0] * h, m[1] + u[1] * h], [m[0] - u[0] * h, m[1] - u[1] * h]]; };
    const p = (q: P) => `${n(q[0])} ${n(q[1])}`, arc = (q: P) => `A${R} ${R} 0 0 1 ${p(q)}`;
    const pairs = range(3).map((i) => cross(at[i], at[(i + 1) % 3]));
    const lens = pairs.map((c) => (c ? `M${p(c[0])}${arc(c[1])}${arc(c[0])}` : ''));
    // The corners of the middle are the crossings that lie inside the third circle.
    const inner = pairs.map((c, i) => c?.find((q) => Math.hypot(q[0] - at[(i + 2) % 3][0], q[1] - at[(i + 2) % 3][1]) < R));
    const middle = inner.every(Boolean) ? `M${p(inner[0]!)}${arc(inner[1]!)}${arc(inner[2]!)}${arc(inner[0]!)}` : '';
    return at.map((c, i) => fill(ring(c[0], c[1], R), [paper, spot, deep][i])).join('') + lens.map((l, i) => fill(l, `color-mix(in oklch, ${[paper, spot, deep][i]}, ${[spot, deep, paper][i]})`)).join('') + fill(middle, cloth);
  },
} satisfies Figure;
