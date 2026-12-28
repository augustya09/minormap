import { dots, line, range, stroke, type Figure, type P } from './kit.ts';
// A carbon nanotube: one sheet of carbon atoms, rolled up. Which way it's rolled, written as two numbers, settles how thick it is and
// whether it conducts: like a metal when the two differ by a multiple of three, and otherwise as a semiconductor.
const N = 8, A = 0.246, SCALE = 372, TILT = -0.42;
export const metal = (m: number) => (N - m) % 3 === 0;
export default {
  says: 'A carbon nanotube, one sheet of atoms rolled up. Which way it is rolled decides whether it conducts.',
  knob: { name: 'Which way the sheet is rolled', min: 0, max: N, step: 1, at: 4, read: (m) => `(${N}, ${m}), ${metal(m) ? 'conducts like a metal' : 'a semiconductor'}` },
  draw(m, { paper, deep, spot }) {
    // The sheet, with the way round the tube along u and the way along it on v.
    const a1: P = [(A * Math.sqrt(3)) / 2, A / 2], a2: P = [(A * Math.sqrt(3)) / 2, -A / 2], c: P = [N * a1[0] + m * a2[0], N * a1[1] + m * a2[1]], round = Math.hypot(...c), u: P = [c[0] / round, c[1] / round], R = round / (2 * Math.PI);
    const roll = ([x, y]: P) => { const q = ((x * u[0] + y * u[1]) / round) * 2 * Math.PI, v = y * u[0] - x * u[1]; const [px, py] = [R * Math.sin(q) * SCALE, v * SCALE]; return { p: [300 + px * Math.cos(TILT) - py * Math.sin(TILT), 300 + px * Math.sin(TILT) + py * Math.cos(TILT)] as P, z: Math.cos(q) }; };
    const seen = ([x, y]: P) => x > -26 && x < 626 && y > -26 && y < 626, bond = A / Math.sqrt(3), front: string[] = [], back: string[] = [], atoms: P[] = [], marked: P[] = [];
    for (const i of range(41).map((k) => k - 20)) for (const j of range(41).map((k) => k - 20)) {
      const at: P = [i * a1[0] + j * a2[0], i * a1[1] + j * a2[1]], along = (at[0] * u[0] + at[1] * u[1]) / round;
      if (along < -1e-6 || along >= 1 - 1e-6) continue; // once round the tube is enough
      const from = roll(at);
      for (const k of range(3)) {
        const to = roll([at[0] + bond * Math.cos((2 * Math.PI * k) / 3), at[1] + bond * Math.sin((2 * Math.PI * k) / 3)]);
        if (seen(from.p) || seen(to.p)) (from.z + to.z > 0 ? front : back).push(line([from.p, to.p]));
        if (!k) for (const x of [from, to]) if (x.z > -0.05 && seen(x.p)) (j === 0 || (m > 0 && j === -m && i === 0) ? marked : atoms).push(x.p);
      }
    }
    return stroke(back.join(''), deep, 6, ' stroke-linecap="round"') + stroke(front.join(''), paper, 5) + dots(atoms, 9.5, paper) + dots(marked, 13, spot);
  },
} satisfies Figure;
