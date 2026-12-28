import { curve, fill, line, range, stroke, type Figure, type P } from './kit.ts';
// A new firm's money, month by month: it spends the same every month, while what it earns grows by the same step each month.
// The curve dips, turns, and is back to where it began after twice as long as it took to turn.
const EARN = 0.1;
const back = (spend: number) => (2 * spend) / EARN;
export default {
  says: "A new firm's money, month by month: down first, then back up if the sales come.",
  knob: { name: 'What it spends each month', min: 4, max: 11, step: 1, at: 7, read: (v) => `Back to zero in month ${Math.round(back(v / 10))}` },
  draw(v, { paper, deep, spot }) {
    const b = v / 10, X = (t: number) => t * 25, Y = 300, y = (t: number) => Y - (-b * t + (EARN * t * t) / 2) * 62, z = back(b);
    const at = (from: number, to: number, k: number) => range(k + 1).map((i): P => { const t = from + ((to - from) * i) / k; return [X(t), y(t)]; });
    const end = Math.max(z + 12, 28);
    return fill(`${curve(at(0, z, 24))}Z`, deep) + fill(`${curve(at(z, end, 20))}L${X(end)} ${Y}Z`, spot)
      + stroke(range(28).map((m) => line([[X(m), Y - (m % 6 ? 7 : 15)], [X(m), Y + (m % 6 ? 7 : 15)]])).join('') + line([[-90, Y], [690, Y]]), paper, 3)
      + stroke(curve(at(-0.4, end, 48)), paper, 13);
  },
} satisfies Figure;
