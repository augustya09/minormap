// Hand-drawn schematic of all 16 minors. Interchange stations are courses that appear in more than one minor;
// they are checked against the data at build time, so the map can't drift from the course tables.
//
// The drawing has three parts that share no courses. Side by side they fill a wide screen; on a narrow one the
// big network goes first and the other two move underneath (see ZONES), so its names stay readable on a phone.
export type P = [number, number];
type Step = string | P | { code: string; at: P };
/** Where a course code goes, from its station. 'on' stands on top of it and runs to the right. */
export type Dir = 'n' | 's' | 'e' | 'on' | 'ne' | 'nw' | 'se' | 'sw';
/** Where a minor's name goes, from its first stop: right, left, above, or below; the last three line up with one side. */
export type NameAt = 'r' | 'l' | 'up' | 'up-l' | 'up-r' | 'down-l' | 'down-r';
export type Zone = 'ring' | 'arts' | 'own';

export const STATIONS: Record<string, { zone: Zone; at: P; label: Dir }> = {
  'GS F244': { zone: 'arts', at: [2.6, 2.5], label: 'on' }, 'GS F322': { zone: 'arts', at: [4.6, 2.5], label: 'on' },
  'GS F242': { zone: 'arts', at: [6.6, 2.5], label: 'on' }, 'HSS F332': { zone: 'arts', at: [8.6, 2.5], label: 'on' },
  'GS F333': { zone: 'arts', at: [2.6, 7.6], label: 'on' }, 'HSS F322': { zone: 'arts', at: [5, 7.6], label: 'on' },
  'ECON F212': { zone: 'ring', at: [3, 6.5], label: 'se' }, 'BITS F326': { zone: 'ring', at: [3, 9], label: 'ne' }, 'ECON F241': { zone: 'ring', at: [5.6, 5.5], label: 'nw' },
  'MF F319': { zone: 'ring', at: [5, 11], label: 'sw' }, 'ME F443': { zone: 'ring', at: [7, 11], label: 'n' },
  'CS F320': { zone: 'ring', at: [7.1, 4], label: 'nw' }, 'BITS F464': { zone: 'ring', at: [9.6, 4], label: 'ne' }, 'MATH F424': { zone: 'ring', at: [12, 4], label: 's' },
  'CS F407': { zone: 'ring', at: [14, 6], label: 'e' }, 'CS F415': { zone: 'ring', at: [14, 8], label: 'e' },
  'MATH F353': { zone: 'ring', at: [9, 11], label: 's' }, 'MATH F212': { zone: 'ring', at: [11, 11], label: 's' },
  'EEE F242': { zone: 'ring', at: [14.7, 10.4], label: 'sw' }, 'ME F452': { zone: 'ring', at: [14.7, 13.3], label: 'nw' },
};

/** First step is the labelled terminus. A line that ends at a station stops there; an open end gets its code again. */
export const LINES: Record<string, { zone: Zone; lane: number; name: string[]; at: NameAt; route: Step[] }> = {
  'english-studies': { zone: 'arts', lane: -0.5, name: ['English Studies'], at: 'r', route: [[0.9, 0.8], 'GS F244', 'GS F322', 'GS F242', 'HSS F332', [10.2, 2.5]] },
  'film-and-media': { zone: 'arts', lane: 0.5, name: ['Film and Media'], at: 'r', route: [[0.9, 4.2], 'GS F244', 'GS F322', 'GS F242', 'HSS F332', [9.6, 3.5], [9.6, 4.4]] },
  'public-policy': { zone: 'arts', lane: -0.5, name: ['Public Policy'], at: 'r', route: [[0.9, 5.9], 'GS F333', 'HSS F322', [5.9, 7.6], [7.4, 6.1]] },
  pep: { zone: 'arts', lane: 0.5, name: ['Philosophy, Economics', 'and Politics'], at: 'r', route: [[0.9, 9.3], 'GS F333', 'HSS F322', [8.6, 7.6]] },
  'water-and-sanitation': { zone: 'own', lane: 0, name: ['Water and Sanitation'], at: 'up-l', route: [[0.9, 1.4], { code: 'BIO F216', at: [3.3, 1.4] }, { code: 'BIO F217', at: [5.6, 1.4] }] },
  physics: { zone: 'own', lane: 0, name: ['Physics'], at: 'up-l', route: [[0.9, 3.7], { code: 'PHY F212', at: [2.8, 3.7] }, { code: 'PHY F242', at: [4.6, 3.7] }, { code: 'PHY F312', at: [6.4, 3.7] }] },
  entrepreneurship: { zone: 'ring', lane: 0, name: ['Entrepreneurship'], at: 'up', route: [[3, 3.3], 'ECON F212', 'BITS F326'] },
  finance: { zone: 'ring', lane: 0, name: ['Finance'], at: 'up-l', route: [[0.9, 6.5], 'ECON F212', 'ECON F241', [7.8, 5.5]] },
  'computational-economics': { zone: 'ring', lane: -1, name: ['Computational', 'Economics'], at: 'r', route: [[5.6, 7.4], 'ECON F241', 'CS F320', 'BITS F464', 'MATH F424', [13.5, 2.5]] },
  management: { zone: 'ring', lane: 0, name: ['Management'], at: 'down-l', route: [[0.9, 9], 'BITS F326', 'MF F319', 'ME F443', [7, 13.2]] },
  'supply-chain-analytics': { zone: 'ring', lane: 1, name: ['Supply Chain', 'Analytics'], at: 'l', route: [[5, 13.6], 'MF F319', 'ME F443', 'MATH F353', 'MATH F212'] },
  'data-science': { zone: 'ring', lane: 0, name: ['Data Science'], at: 'l', route: [[7.1, 1], 'CS F320', 'BITS F464', 'MATH F424', [12.6, 4], 'CS F407', 'CS F415', 'MATH F212', 'MATH F353', [9, 9.2]] },
  'computing-and-intelligence': { zone: 'ring', lane: 1, name: ['Computing and', 'Intelligence'], at: 'r', route: [[9.6, 1], 'BITS F464', 'CS F407', 'CS F415'] },
  'robotics-and-automation': { zone: 'ring', lane: 0, name: ['Robotics and', 'Automation'], at: 'down-r', route: [[17.1, 10.4], 'EEE F242', [9.6, 5.3], 'BITS F464'] },
  aeronautics: { zone: 'ring', lane: 0, name: ['Aeronautics'], at: 'up-r', route: [[17.1, 8], 'EEE F242', 'ME F452'] },
  'materials-science': { zone: 'ring', lane: 0, name: ['Materials Science', 'and Engineering'], at: 'down-r', route: [[17.1, 13.3], 'ME F452', [12.5, 13.3]] },
};

export const UNIT = 40;
/** Where each part sits on a wide drawing, and on the tall one that phones get. Drawing order is reading order. */
export const ZONES: Record<Zone, { wide: P; tall: P }> = {
  ring: { wide: [12.9, 0], tall: [0, 0] },
  arts: { wide: [0, 0], tall: [0, 15.7] },
  own: { wide: [0, 10.6], tall: [11.1, 15.4] },
};
export const WIDE: P = [31, 15.4];
export const TALL: P = [18, 26.3];
export const px = ([x, y]: P): P => [x * UNIT, y * UNIT];

const pos = (s: Step): P => (typeof s === 'string' ? STATIONS[s].at : Array.isArray(s) ? s : s.at);

/** Octilinear route between two grid points: diagonal first, then straight. */
function leg(a: P, b: P): P[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const d = Math.min(Math.abs(dx), Math.abs(dy));
  const mid: P = [a[0] + Math.sign(dx) * d, a[1] + Math.sign(dy) * d];
  const same = (p: P, q: P) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1e-6;
  return same(mid, a) || same(mid, b) ? [b] : [mid, b];
}

/** Offsets a polyline sideways by `d` pixels (miter joins), so lines sharing a corridor run in parallel. */
function offset(pts: P[], d: number): P[] {
  if (!d) return pts;
  const n = (a: P, b: P): P => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; };
  return pts.map((p, i) => {
    const n1 = i > 0 ? n(pts[i - 1], p) : n(p, pts[i + 1]);
    const n2 = i < pts.length - 1 ? n(p, pts[i + 1]) : n1;
    const m: P = [n1[0] + n2[0], n1[1] + n2[1]];
    const ml = Math.hypot(...m) || 1;
    const k = d / Math.max(0.5, (m[0] / ml) * n1[0] + (m[1] / ml) * n1[1]);
    return [p[0] + (m[0] / ml) * k, p[1] + (m[1] / ml) * k];
  });
}

/** Lines are 10px wide, with 2px of daylight between neighbours. */
export const LANE = 12;
/** Pixel geometry for one line: path points, and where each of its stations sits after the lane offset. */
export function geometry(id: string) {
  const line = LINES[id];
  const grid: P[] = [pos(line.route[0])];
  const stationIdx: Record<string, number> = {};
  line.route.forEach((s, i) => {
    if (i > 0) grid.push(...leg(grid[grid.length - 1], pos(s)));
    if (typeof s === 'string') stationIdx[s] = grid.length - 1;
    else if (!Array.isArray(s)) stationIdx[s.code] = grid.length - 1;
  });
  const shift = line.lane * LANE;
  const pts = offset(grid.map(px), shift);
  const stations = Object.fromEntries(Object.entries(stationIdx).map(([c, i]) => [c, pts[i]]));
  const own = line.route.filter((s): s is { code: string; at: P } => typeof s === 'object' && !Array.isArray(s));
  return { pts, d: rounded(pts, shift), stations, own, start: pts[0], end: pts[pts.length - 1] };
}

/** Rounds the corners. Lines on the outside of a bend get a wider curve, so neighbours stay parallel all the way round. */
export function rounded(pts: P[], shift = 0, r = 26) {
  const f = (n: number) => String(Math.round(n * 10) / 10);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const turn = Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
    if (!turn) { d += `L${f(b[0])} ${f(b[1])}`; continue; }
    const t = Math.min(Math.max(8, r - shift * turn), l1 / 2, l2 / 2);
    const p1: P = [b[0] - ((b[0] - a[0]) / l1) * t, b[1] - ((b[1] - a[1]) / l1) * t];
    const p2: P = [b[0] + ((c[0] - b[0]) / l2) * t, b[1] + ((c[1] - b[1]) / l2) * t];
    d += `L${f(p1[0])} ${f(p1[1])}Q${f(b[0])} ${f(b[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  const e = pts[pts.length - 1];
  return `${d}L${f(e[0])} ${f(e[1])}`;
}
