import { dots, fill, n, random, range, ring, type Figure, type P } from './kit.ts';
// Chips cut from a wafer 300 mm across. A speck of dust spoils the chip it lands on, so with the same specks, bigger chips mean more
// of the wafer is thrown away.
const MM = 580 / 300, SPECKS = 36, r = random(23);
const specks: P[] = range(SPECKS).map(() => { const a = 2 * Math.PI * r(), d = 286 * Math.sqrt(r()); return [300 + d * Math.cos(a), 300 + d * Math.sin(a)]; });
export function cut(mm: number) {
  const s = mm * MM, k = Math.ceil(300 / s), whole = range(2 * k).flatMap((i) => range(2 * k).map((j): P => [300 + (i - k) * s, 300 + (j - k) * s])).filter(([x, y]) => [x, x + s].every((a) => [y, y + s].every((b) => Math.hypot(a - 300, b - 300) <= 287)));
  const hit = ([x, y]: P) => specks.some(([a, b]) => a > x && a < x + s && b > y && b < y + s);
  return { s, good: whole.filter((c) => !hit(c)), bad: whole.filter(hit) };
}
export default {
  says: 'Chips cut from one wafer of silicon. A speck of dust spoils the chip it lands on, so big chips waste more.',
  knob: { name: 'How wide a chip is', min: 14, max: 44, step: 2, at: 22, read: (v) => { const { good, bad } = cut(v); return `${v} mm, ${Math.round((100 * good.length) / (good.length + bad.length))}% good`; } },
  draw(v, { paper, deep, spot, cloth }) {
    const { s, good, bad } = cut(v), chip = ([x, y]: P) => `M${n(x + 1.6)} ${n(y + 1.6)}h${n(s - 3.2)}v${n(s - 3.2)}h${n(3.2 - s)}z`;
    // The notch at the bottom shows the machine which way round the wafer is.
    return fill(ring(300, 300, 296), deep) + fill('M286 597l14-20 14 20z', cloth) + fill(good.map(chip).join(''), paper) + fill(bad.map(chip).join(''), spot) + dots(specks, 5, deep);
  },
} satisfies Figure;
