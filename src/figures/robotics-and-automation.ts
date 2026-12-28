import { curve, dots, line, range, ring, stroke, type Figure, type P } from './kit.ts';
// An arm with two joints following a drawn path. For each place the hand should be, the angles of both joints are worked out
// backwards from it (inverse kinematics). The thin lines are where the arm has been.
const BASE: P = [300, 566], A = 268, B = 236, STEPS = 60;
const path = (t: number): P => { const a = t * 2 * Math.PI - Math.PI / 2; return [300 + 218 * Math.cos(a) * (1 + 0.1 * Math.cos(2 * a)), 246 + 150 * Math.sin(a)]; };
function elbow([x, y]: P): P {
  const dx = x - BASE[0], dy = BASE[1] - y, d = Math.min(Math.hypot(dx, dy), A + B - 0.01);
  const a = Math.atan2(dy, dx) + Math.acos((A * A + d * d - B * B) / (2 * A * d));
  return [BASE[0] + A * Math.cos(a), BASE[1] - A * Math.sin(a)];
}
export default {
  says: 'An arm with two joints following a path. The thin lines are the places it passes through.',
  knob: { name: 'How far along the path', min: 0, max: 59, step: 1, at: 11, read: (v) => `${Math.round((v / STEPS) * 100)}%` },
  draw(v, { paper, deep, spot, cloth }) {
    const at = (i: number) => { const h = path(i / STEPS); return [BASE, elbow(h), h] as P[]; }, now = at(v);
    return stroke(range(STEPS).map((i) => line(at(i))).join(''), deep, 2.6)
      + stroke(curve(range(STEPS).map((i) => path(i / STEPS)), true), spot, 8)
      + stroke(line(now), paper, 26, ' stroke-linejoin="round"') + dots([now[0], now[1]], 25, paper) + stroke(ring(...now[0], 9) + ring(...now[1], 9), cloth, 6) + dots([now[2]], 20, spot);
  },
} satisfies Figure;
