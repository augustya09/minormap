import { n, range, stroke, type Figure } from './kit.ts';
// Waves from two slits. Where both crests arrive together they add up; where a crest meets a trough they cancel. The bars at the
// bottom are the brightness on a screen there, worked out from how much further one wave has to go.
const WAVE = 34, TOP = 30, WALL = 522;
export default {
  says: 'Waves from two slits. Where they arrive together they add up, and the wall shows bright bands.',
  knob: { name: 'Distance between the slits', min: 1, max: 6, step: 0.5, at: 3, read: (v) => `${v} ${v === 1 ? 'wavelength' : 'wavelengths'}` },
  draw(v, { paper, spot, cloth }) {
    const s = (v * WAVE) / 2, rings = (x: number) => range(17).map((i) => { const r = (i + 1) * WAVE; return `M${n(x - r)} ${TOP}a${r} ${r} 0 0 0 ${2 * r} 0`; }).join('');
    const bars = range(60).map((i) => { const x = i * 10 + 5, a = Math.hypot(x - 300 + s, WALL - TOP), b = Math.hypot(x - 300 - s, WALL - TOP); return { x: i * 10, light: Math.cos((Math.PI * (a - b)) / WAVE) ** 2 }; });
    return stroke(rings(300 - s) + rings(300 + s), paper, WAVE / 2.2, ' opacity=".46"')
      + `<path d="M0 0h600v${TOP}H0z" fill="${cloth}"/><path d="M0 ${TOP}H${n(300 - s - 9)}M${n(300 - s + 9)} ${TOP}H${n(300 + s - 9)}M${n(300 + s + 9)} ${TOP}H600" stroke="${paper}" stroke-width="9"/>`
      + `<path d="M0 ${WALL}h600v78H0z" fill="${cloth}"/>` + bars.map(({ x, light }) => (light > 0.02 ? `<path d="M${x} ${WALL + 12}h10.4v66h-10.4z" fill="${spot}" opacity="${light.toFixed(2)}"/>` : '')).join('');
  },
} satisfies Figure;
