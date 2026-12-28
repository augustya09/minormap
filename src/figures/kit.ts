// The few things every figure needs. A figure is drawn on a field of 600 by 600, in the inks of its book.
export type Inks = { /** the book's cloth */ cloth: string; /** the light foil its name is stamped in */ paper: string; /** a darker shade of the cloth */ deep: string; /** the one bright colour */ spot: string };
export type P = [x: number, y: number];
export type Figure = {
  /** What the picture shows. */
  says: string;
  /** The one thing in it that you can change. */
  knob: { name: string; min: number; max: number; step: number; at: number; read: (v: number) => string };
  /** What goes inside the svg element. */
  draw: (v: number, ink: Inks) => string;
};

export const n = (x: number) => String(Math.round(x * 10) / 10);
const at = ([x, y]: P) => `${n(x)} ${n(y)}`;
export const line = (ps: P[], closed = false) => `M${ps.map(at).join('L')}${closed ? 'Z' : ''}`;
/** The same path with every point left out that is less than "off" away from the line past it. */
export function thin(ps: P[], off: number): P[] {
  if (ps.length < 3) return ps;
  const [a, b] = [ps[0], ps[ps.length - 1]], long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0, i = 0;
  ps.forEach((p, k) => { const d = long ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / long : Math.hypot(p[0] - a[0], p[1] - a[1]); if (d > far) [far, i] = [d, k]; });
  return far > off ? [...thin(ps.slice(0, i + 1), off).slice(0, -1), ...thin(ps.slice(i), off)] : [a, b];
}
/** A smooth curve through the points. */
export function curve(ps: P[], closed = false) {
  const g = (i: number) => (closed ? ps[(i + ps.length) % ps.length] : ps[Math.max(0, Math.min(ps.length - 1, i))]);
  let d = `M${at(ps[0])}`;
  for (let i = 0; i < ps.length - (closed ? 0 : 1); i++) {
    const [a, b, c, e] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
    d += `C${at([b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6])} ${at([c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6])} ${at(c)}`;
  }
  return d + (closed ? 'Z' : '');
}
export const ring = (x: number, y: number, r: number) => `M${n(x - r)} ${n(y)}a${n(r)} ${n(r)} 0 1 0 ${n(2 * r)} 0a${n(r)} ${n(r)} 0 1 0 ${n(-2 * r)} 0`;
/** Round dots of one size, as one path: a line of no length with round ends. */
export const dots = (ps: P[], r: number, ink: string, more = '') => (ps.length ? `<path d="${ps.map((p) => `M${at(p)}h0`).join('')}" stroke="${ink}" stroke-width="${n(2 * r)}" stroke-linecap="round" fill="none"${more}/>` : '');
export const fill = (d: string, ink: string, more = '') => (d ? `<path d="${d}" fill="${ink}"${more}/>` : '');
export const stroke = (d: string, ink: string, w: number, more = '') => (d ? `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}"${more}/>` : '');
/** The same "random" numbers every time. */
export function random(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
export const range = (k: number) => Array.from({ length: k }, (_, i) => i);
