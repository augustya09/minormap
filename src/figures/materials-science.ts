import { dots, type Figure, type P } from './kit.ts';
// Atoms packed as tightly as they go, in two crystals that meet at an angle. Along the join they can't line up, and that
// line, the grain boundary, is where much of a metal's strength is decided.
const STEP = 41, X = 300, Y = 300;
const edge = (y: number) => 292 + (y - 300) * -0.34 + 26 * Math.sin(y / 95);
function crystal(turn: number): P[] {
  const c = Math.cos(turn), s = Math.sin(turn), ps: P[] = [];
  for (let j = -15; j <= 15; j++) for (let i = -15; i <= 15; i++) {
    const u = (i + (j % 2 ? 0.5 : 0)) * STEP, w = (j * STEP * Math.sqrt(3)) / 2, p: P = [X + u * c - w * s, Y + u * s + w * c];
    if (p[0] > -90 && p[0] < 690 && p[1] > -20 && p[1] < 620) ps.push(p);
  }
  return ps;
}
export default {
  says: 'Atoms in two crystals that meet at an angle. Along the join, they cannot line up.',
  knob: { name: 'Angle between the crystals', min: 0, max: 30, step: 1, at: 19, read: (v) => `${v}°` },
  draw(v, { paper, spot }) {
    const left = crystal(-0.12).filter(([x, y]) => x < edge(y));
    const right = crystal(-0.12 + (v * Math.PI) / 180).filter(([x, y]) => x >= edge(y) && left.every((q) => Math.hypot(q[0] - x, q[1] - y) > STEP * 0.8));
    return dots(left, 17, paper) + dots(right, 17, spot);
  },
} satisfies Figure;
