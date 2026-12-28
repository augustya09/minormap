import { dots, line, normal, random, range, stroke, type Figure, type P } from './kit.ts';
// k-means: say how many groups you want, and it finds them. Each point goes to the nearest centre, each centre moves to the
// middle of its points, and again until nothing changes.
const r = random(11);
const points: P[] = ([[150, 170, 46, 62], [425, 130, 62, 40], [468, 352, 44, 58], [270, 470, 74, 44], [118, 402, 40, 46], [306, 288, 40, 36]] as const)
  .flatMap(([x, y, sx, sy], g) => range([44, 46, 42, 48, 30, 24][g]).map((): P => [x + normal(r) * sx, y + normal(r) * sy]))
  .filter(([x, y]) => x > 14 && x < 586 && y > 14 && y < 586);
const d2 = (a: P, b: P) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;
export function groups(k: number) {
  // Start from points that are far apart, so that it comes out the same every time.
  const centres: P[] = [points[0]];
  while (centres.length < k) centres.push(points.reduce((a, b) => (Math.min(...centres.map((c) => d2(b, c))) > Math.min(...centres.map((c) => d2(a, c))) ? b : a)));
  let of: number[] = [];
  for (let i = 0; i < 40; i++) {
    of = points.map((p) => centres.reduce((a, c, j) => (d2(p, c) < d2(p, centres[a]) ? j : a), 0));
    centres.forEach((_, j) => { const mine = points.filter((_, q) => of[q] === j); if (mine.length) centres[j] = [mine.reduce((s, p) => s + p[0], 0) / mine.length, mine.reduce((s, p) => s + p[1], 0) / mine.length]; });
  }
  return { centres, of };
}
export default {
  says: 'Finding the groups in scattered points. Every point is joined to the centre it is nearest to.',
  knob: { name: 'How many groups to look for', min: 2, max: 9, step: 1, at: 6, read: (v) => `${v} groups` },
  draw(k, { paper, spot, deep }) {
    const { centres, of } = groups(k), inks = [paper, spot, deep];
    return centres.map((c, j) => {
      const mine = points.filter((_, i) => of[i] === j), ink = inks[j % 3];
      return stroke(mine.map((p) => line([c, p])).join(''), ink, 2) + dots(mine, 5.5, ink) + dots([c], 15, ink);
    }).join('');
  },
} satisfies Figure;
