import { curve, fill, line, range, stroke, type Figure, type P } from './kit.ts';
// Water in the ground round a pumped well. The harder the pump works, the deeper the level dips. The shape is the
// Dupuit-Thiem equation for a well in open ground.
const BASE = 612, FULL = 420, REACH = 330, PIPE = 13;
const level = (x: number, pull: number) => Math.sqrt(FULL ** 2 - pull * 4450 * Math.log(REACH / Math.min(REACH, Math.max(PIPE, Math.abs(x - 300)))));
export default {
  says: 'Water in the ground round a well. The harder it is pumped, the deeper the level dips.',
  knob: { name: 'How hard it is pumped', min: 0, max: 10, step: 1, at: 7, read: (v) => (v ? `The level drops ${Math.round((1 - level(300, v) / FULL) * 100)}%` : 'Not at all') },
  draw(v, { paper, deep, spot }) {
    const xs = [-90, -50, -10, 60, 120, 170, 210, 240, 262, 276, 285, 300 - PIPE, 300 + PIPE, 315, 324, 338, 360, 390, 430, 480, 540, 610, 650, 690], at = (k: number) => xs.map((x): P => [x, BASE - level(x, v) * k]), top = at(1);
    return fill(line([[-90, 96], [690, 96], ...[...top].reverse()], true), deep)
      + stroke(range(15).map((i) => curve(at(1 - i / 15))).join(''), paper, 5)
      + stroke(line([[-90, 96], [690, 96]]), paper, 5)
      + fill(`M${300 - PIPE} 40h${2 * PIPE}v560h${-2 * PIPE}z`, spot) + fill('M262 22h76v24h-76z', spot);
  },
} satisfies Figure;
