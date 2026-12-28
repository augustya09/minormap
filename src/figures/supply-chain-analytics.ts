import { n, range, type Figure } from './kit.ts';
// Three plants send goods through depots to eleven shops. Each band is as wide as what it carries, and each shop is served by the
// nearest depot that is open. Fewer depots mean fewer, heavier flows and longer ways round.
const PLANTS = [{ x: 118, makes: 0.42 }, { x: 330, makes: 0.33 }, { x: 512, makes: 0.25 }];
const NEEDS = [5, 8, 4, 7, 9, 5, 6, 8, 4, 7, 6], DEPOTS = [[300], [170, 430], [110, 300, 490], [84, 228, 372, 516]];
const WIDE = 5.4;
const band = (x: number, y: number, X: number, Y: number, w: number) => { const m = (y + Y) / 2; return `M${n(x)} ${y}C${n(x)} ${m} ${n(X)} ${m} ${n(X)} ${Y}H${n(X + w)}C${n(X + w)} ${m} ${n(x + w)} ${m} ${n(x + w)} ${y}Z`; };
export default {
  says: 'Goods from three plants, through depots, to eleven shops. Each band is as wide as what it carries.',
  knob: { name: 'Depots open', min: 1, max: 4, step: 1, at: 3, read: (v) => String(v) },
  draw(v, { paper, deep, spot, cloth }) {
    const depots = DEPOTS[v - 1], inks = [paper, spot, deep, `color-mix(in oklch, ${spot}, ${cloth} 45%)`], shop = (i: number) => 40 + i * 52;
    const from = NEEDS.map((_, i) => depots.reduce((a, d, j) => (Math.abs(d - shop(i)) < Math.abs(depots[a] - shop(i)) ? j : a), 0));
    const load = depots.map((_, j) => NEEDS.filter((_, i) => from[i] === j).reduce((a, b) => a + b, 0));
    const total = NEEDS.reduce((a, b) => a + b, 0);
    const sent = PLANTS.map((p) => p.x - (p.makes * total * WIDE) / 2), got = depots.map((d, j) => d - (load[j] * WIDE) / 2), left = [...got];
    let up = '', down = '';
    PLANTS.forEach((p, i) => depots.forEach((_, j) => { const w = p.makes * load[j] * WIDE; up += `<path d="${band(sent[i], -8, got[j], 262, w)}" fill="${inks[j]}"/>`; sent[i] += w; got[j] += w; }));
    NEEDS.forEach((q, i) => { const j = from[i], w = q * WIDE; down += `<path d="${band(left[j], 300, shop(i) - w / 2, 610, w)}" fill="${inks[j]}"/>`; left[j] += w; });
    return `<g stroke="${cloth}" stroke-width="2.5">${up}${down}</g>` + depots.map((d, j) => `<path d="M${n(d - (load[j] * WIDE) / 2 - 9)} 258h${n(load[j] * WIDE + 18)}v46h${n(-load[j] * WIDE - 18)}z" fill="${inks[j]}" stroke="${cloth}" stroke-width="5"/>`).join('');
  },
} satisfies Figure;
