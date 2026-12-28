import { curve, fill, line, range, stroke, thin, type Figure, type P } from './kit.ts';
// Air round a Joukowski wing section: the exact flow round a circle, bent into a wing. The circulation is the one that
// lets the air leave the sharp edge smoothly (the Kutta condition), which is what holds an aeroplane up.
type C = [re: number, im: number];
const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]], sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const div = (a: C, b: C): C => { const d = b[0] ** 2 + b[1] ** 2; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; };
const root = (a: C): C => { const r = Math.hypot(...a), s = Math.sqrt((r + a[0]) / 2), t = Math.sqrt((r - a[0]) / 2); return [s, a[1] < 0 ? -t : t]; };
const abs = (a: C) => Math.hypot(...a);
const mid: C = [-0.1, 0.13], R = abs(sub([1, 0], mid));
const S = 128, X = 292, Y = 318; // the size of the wing, and where it sits

/** The speed of the air at a point, or nothing inside the wing. */
function wind(z: C, a: number): C | null {
  const q = root(sub(mul(z, z), [4, 0]));
  const [p, m]: C[] = [div(add(z, q), [2, 0]), div(sub(z, q), [2, 0])];
  const s = abs(sub(p, mid)) > abs(sub(m, mid)) ? p : m, k = sub(s, mid);
  if (abs(k) < R * 1.0005) return null;
  const turn = 2 * R * Math.sin(a + Math.asin(mid[1] / R)); // circulation over 2 pi
  const w = add(sub([Math.cos(a), -Math.sin(a)], div(mul([Math.cos(a), Math.sin(a)], [R * R, 0]), mul(k, k))), div([0, turn], k));
  const [u, v] = div(w, sub([1, 0], div([1, 0], mul(s, s))));
  return [u, -v];
}

export default {
  says: 'Air flowing round a wing. Where the lines crowd together, the air is moving faster.',
  knob: { name: 'Tilt of the wing', min: 0, max: 14, step: 1, at: 8, read: (v) => `${v}°` },
  draw(deg, { paper, spot }) {
    const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
    // Worked out with the wing level and the wind tilted, then turned so that the wind is level.
    const put = ([x, y]: C): P => [X + S * (x * c + y * s), Y - S * (y * c - x * s)];
    const back = (x: number, y: number): C => { const u = (x - X) / S, v = (Y - y) / S; return [u * c - v * s, u * s + v * c]; };
    const wing = range(72).map((i) => { const t = (i / 72) * 2 * Math.PI, k: C = [mid[0] + R * Math.cos(t), mid[1] + R * Math.sin(t)]; return put(add(k, div([1, 0], k))); });
    const flow = range(25).map((i) => {
      let z = back(-90, 24 + i * 27.4 + deg * 1.6); const ps: P[] = [];
      for (let k = 0; k < 900; k++) {
        const p = put(z); if (k % 6 === 0) ps.push(p); if (p[0] > 720) break;
        const w = wind(z, a); if (!w) break; const h = 0.012 / Math.max(0.35, abs(w)) ** 0.4, m = wind([z[0] + (w[0] * h) / 2, z[1] + (w[1] * h) / 2], a); if (!m) break;
        z = [z[0] + m[0] * h, z[1] + m[1] * h];
      }
      return ps.length > 2 ? line(thin(ps, 0.4)) : '';
    });
    return stroke(flow.join(''), paper, 2.6, ' stroke-linejoin="round"') + fill(curve(wing.slice(1, 72)) + 'Z', spot);
  },
} satisfies Figure;
