import { dots, fill, line, random, range, stroke, type Figure, type P } from './kit.ts';
// The binomial tree behind option prices: each month the price goes up or down by one step, and the step is set by how much the share
// swings in a year. Every crossing is a price it could reach.
const MONTHS = 16, r = random(5);
const luck = range(MONTHS).map(() => (r() < 0.6 ? 1 : 0));
export default {
  says: 'Every price a share could reach, month by month. One of the paths it could take is marked.',
  knob: { name: 'How much it swings in a year', min: 10, max: 60, step: 5, at: 35, read: (v) => `${v}%` },
  draw(v, { paper, deep, spot }) {
    const step = v / 100 / Math.sqrt(12);
    const at = (j: number, up: number): P => [14 + j * 43, 452 - (Math.exp((2 * up - j) * step) - 1) * 142];
    const cells = range(MONTHS - 1).flatMap((j) => range(j + 1).filter((i) => (i + j) % 2 === 0).map((i) => line([at(j, i), at(j + 1, i + 1), at(j + 2, i + 1), at(j + 1, i)], true)));
    const twigs = range(MONTHS).flatMap((j) => range(j + 1).map((i) => line([at(j + 1, i + 1), at(j, i), at(j + 1, i)])));
    let up = 0; const way = [at(0, 0), ...luck.map((u, j) => at(j + 1, (up += u)))];
    return fill(cells.join(''), deep) + stroke(twigs.join(''), paper, 2.6) + stroke(line(way), spot, 9, ' stroke-linejoin="round"') + dots([way[way.length - 1]], 14, spot);
  },
} satisfies Figure;
