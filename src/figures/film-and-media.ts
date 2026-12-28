import { fill, n, range, ring, stroke, type Figure, type P } from './kit.ts';
// The iris inside a lens. The f-number is how many times the opening fits into the focal length, so twice the number is half
// the width, and a quarter of the light.
const STOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16], BLADES = 9, X = 300, Y = 300, R = 276;
export default {
  says: 'The iris of a lens. Each step lets in half the light of the one before.',
  knob: { name: 'How far it closes', min: 0, max: 7, step: 1, at: 2, read: (v) => `f/${STOPS[v]}` },
  draw(v, { paper, deep, spot, cloth }) {
    const r = 262 / STOPS[v], turn = 0.35 + v * 0.11, step = (2 * Math.PI) / BLADES, q = r / Math.cos(step / 2);
    const corner = (i: number): P => [q * Math.cos(turn + (i + 0.5) * step), q * Math.sin(turn + (i + 0.5) * step)];
    // Each blade's edge runs along one side of the opening and on to the rim.
    const rim = (i: number): P => { const f = turn + i * step, c: P = [r * Math.cos(f), r * Math.sin(f)], d: P = [-Math.sin(f), Math.cos(f)], k = Math.sqrt(R * R - r * r); return [c[0] + d[0] * k, c[1] + d[1] * k]; };
    const p = ([x, y]: P) => `${n(X + x)} ${n(Y + y)}`;
    const blade = (i: number) => `M${p(corner(i))}L${p(rim(i))}A${R} ${R} 0 0 1 ${p(rim(i + 1))}Z`;
    return fill(ring(X, Y, R), spot)
      + range(BLADES).map((i) => fill(blade(i), i % 3 === 0 ? paper : i % 3 === 1 ? deep : cloth)).join('')
      + stroke(range(BLADES).map(blade).join(''), cloth, 5, ' stroke-linejoin="round"') + stroke(ring(X, Y, R + 11), paper, 7);
  },
} satisfies Figure;
