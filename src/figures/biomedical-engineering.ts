import { line, n, range, stroke, type Figure, type P } from './kit.ts';
// Three leads of an ECG on its own paper, where a large square is a fifth of a second and there are 300 of them in a minute. So the
// large squares from one beat to the next are 300 divided by the heart rate. And by Einthoven's law, lead I and lead III add up to
// lead II.
const BIG = 50, ROWS = [118, 318, 512];
/** The bumps of one beat (P, Q, R, S, T): when, how wide, and how tall in lead I and in lead III. Seconds and pixels. */
const waves = (beat: number) => [[-0.16, 0.024, 9, 6], [-0.034, 0.009, -9, -3], [0, 0.0115, 84, 62], [0.033, 0.011, -13, -26], [0.27 * Math.sqrt(beat), 0.042, 20, 13]];
export default {
  says: 'Three leads of an ECG, on its own paper. The middle one is always the other two added together.',
  knob: { name: 'Heart rate', min: 50, max: 150, step: 5, at: 75, read: (v) => `${v} beats a minute` },
  draw(v, { paper, spot }) {
    const beat = 60 / v, wide = (300 / v) * BIG, bumps = waves(beat);
    const at = (x: number, lead: 2 | 3) => range(Math.ceil(600 / wide) + 3).reduce((y, b) => { const t = ((x - 88) / wide - b + 1) * beat; return y + bumps.reduce((s, w) => s + w[lead] * Math.exp(-((t - w[0]) ** 2) / (2 * w[1] ** 2)), 0); }, 0);
    const xs = range(301).map((i) => i * 2), trace = (y: number, f: (x: number) => number) => {
      const all = xs.map((x): P => [x, y - f(x)]);
      // Straight stretches need only their ends.
      return stroke(line(all.filter((p, i) => !i || i === all.length - 1 || Math.abs(all[i + 1][1] - 2 * p[1] + all[i - 1][1]) > 0.12 || i % 12 === 0)), paper, 6, ' stroke-linejoin="round"');
    };
    const grid = (gap: number) => range(Math.floor(600 / gap) + 1).map((i) => `M${i * gap} 0v600M0 ${i * gap}h600`).join('');
    const y = ROWS[1] - 163;
    return stroke(grid(10), paper, 1, ' opacity=".2"') + stroke(grid(BIG), paper, 1.6, ' opacity=".42"')
      + stroke(line([[88, y], [88 + wide, y]]) + `M88 ${y - 11}v22M${n(88 + wide)} ${y - 11}v22`, spot, 6)
      + trace(ROWS[0], (x) => at(x, 2)) + trace(ROWS[1], (x) => at(x, 2) + at(x, 3)) + trace(ROWS[2], (x) => at(x, 3));
  },
} satisfies Figure;
