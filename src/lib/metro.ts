// Hand-drawn schematic of all 16 minors. Interchange stations are courses that appear in more than one minor;
// they are checked against the data at build time, so the map can't drift from the course tables.
export type P = [number, number];
type Step = string | P | { code: string; at: P };
export type Dir = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

export const STATIONS: Record<string, { at: P; label: Dir }> = {
  'GS F244': { at: [3, 3], label: 'n' }, 'GS F322': { at: [5, 3], label: 'n' }, 'GS F242': { at: [7, 3], label: 'n' }, 'HSS F332': { at: [9, 3], label: 'n' },
  'GS F333': { at: [3, 8], label: 'n' }, 'HSS F322': { at: [5, 8], label: 'n' },
  'ECON F212': { at: [12, 7], label: 'e' }, 'BITS F326': { at: [12, 10], label: 'e' }, 'ECON F241': { at: [15, 5], label: 'e' },
  'MF F319': { at: [14, 12], label: 'sw' }, 'ME F443': { at: [16, 12], label: 's' },
  'CS F320': { at: [17, 3], label: 'se' }, 'BITS F464': { at: [19, 3], label: 'ne' }, 'MATH F424': { at: [21, 3], label: 's' },
  'CS F407': { at: [23, 5], label: 'e' }, 'CS F415': { at: [23, 7], label: 'e' },
  'MATH F353': { at: [18, 10], label: 'n' }, 'MATH F212': { at: [20, 10], label: 's' },
  'EEE F242': { at: [24, 11], label: 'ne' }, 'ME F452': { at: [26, 11], label: 'ne' },
};

/** First step is the labelled terminus. `label` is where the minor's name goes. */
export const LINES: Record<string, { lane: number; label: 'l' | 'r' | 'u'; route: Step[] }> = {
  'english-studies': { lane: -1, label: 'l', route: [[1, 1], 'GS F244', 'GS F322', 'GS F242', 'HSS F332', [11, 3]] },
  'film-and-media': { lane: 1, label: 'l', route: [[1, 5], 'GS F244', 'GS F322', 'GS F242', 'HSS F332', [10, 4], [10, 5]] },
  'public-policy': { lane: 1, label: 'l', route: [[1, 8], 'GS F333', 'HSS F322', [7, 8]] },
  pep: { lane: -1, label: 'l', route: [[2, 10], 'GS F333', 'HSS F322', [6, 9]] },
  'water-and-sanitation': { lane: 0, label: 'l', route: [[1, 12], { code: 'BIO F216', at: [3, 12] }, { code: 'BIO F217', at: [5, 12] }] },
  physics: { lane: 0, label: 'l', route: [[1, 14], { code: 'PHY F212', at: [3, 14] }, { code: 'PHY F242', at: [5, 14] }, { code: 'PHY F312', at: [7, 14] }] },
  entrepreneurship: { lane: -1, label: 'u', route: [[12, 5], 'ECON F212', 'BITS F326', [11, 11], [11, 12]] },
  finance: { lane: 1, label: 'l', route: [[10, 7], 'ECON F212', 'ECON F241', [17, 7]] },
  'computational-economics': { lane: -1, label: 'r', route: [[15, 8], 'ECON F241', 'CS F320', 'BITS F464', 'MATH F424', [22, 2]] },
  management: { lane: -1, label: 'l', route: [[10, 10], 'BITS F326', 'MF F319', 'ME F443', [17, 13]] },
  'supply-chain-analytics': { lane: 1, label: 'l', route: [[13, 14], 'MF F319', 'ME F443', 'MATH F353', 'MATH F212', [21, 11], [21, 12]] },
  'data-science': { lane: 0, label: 'l', route: [[16, 1], 'CS F320', 'BITS F464', 'MATH F424', [23, 3], 'CS F407', 'CS F415', 'MATH F212', 'MATH F353', [16, 10]] },
  'computing-and-intelligence': { lane: 1, label: 'r', route: [[19, 1], 'BITS F464', 'CS F407', 'CS F415', [24, 8], [24, 9]] },
  'robotics-and-automation': { lane: 0, label: 'r', route: [[24, 13], 'EEE F242', [19, 6], 'BITS F464'] },
  aeronautics: { lane: -1, label: 'l', route: [[22, 13], 'EEE F242', 'ME F452', [27, 11]] },
  'materials-science': { lane: 1, label: 'l', route: [[26, 14], 'ME F452', [26, 9], [27, 8]] },
};

export const UNIT = 40;
export const ORIGIN: P = [6, 1];
export const SIZE: P = [36, 16.2];
export const px = ([x, y]: P): P => [(x + ORIGIN[0]) * UNIT, (y + ORIGIN[1]) * UNIT];

const pos = (s: Step): P => (typeof s === 'string' ? STATIONS[s].at : Array.isArray(s) ? s : s.at);

/** Octilinear route between two grid points: diagonal first, then straight. */
function leg(a: P, b: P): P[] {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const d = Math.min(Math.abs(dx), Math.abs(dy));
  const mid: P = [a[0] + Math.sign(dx) * d, a[1] + Math.sign(dy) * d];
  return mid[0] === a[0] && mid[1] === a[1] || mid[0] === b[0] && mid[1] === b[1] ? [b] : [mid, b];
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

export const LANE = 7;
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
  const pts = offset(grid.map(px), line.lane * LANE);
  const stations = Object.fromEntries(Object.entries(stationIdx).map(([c, i]) => [c, pts[i]]));
  const own = line.route.filter((s): s is { code: string; at: P } => typeof s === 'object' && !Array.isArray(s));
  return { pts, stations, own, start: pts[0], next: pts[1], end: pts[pts.length - 1], label: line.label };
}

export function rounded(pts: P[], r = 14) {
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, b, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const l1 = Math.hypot(b[0] - a[0], b[1] - a[1]), l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const t = Math.min(r, l1 / 2, l2 / 2);
    const p1: P = [b[0] - ((b[0] - a[0]) / l1) * t, b[1] - ((b[1] - a[1]) / l1) * t];
    const p2: P = [b[0] + ((c[0] - b[0]) / l2) * t, b[1] + ((c[1] - b[1]) / l2) * t];
    d += ` L${p1[0].toFixed(1)} ${p1[1].toFixed(1)} Q${b[0].toFixed(1)} ${b[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  const e = pts[pts.length - 1];
  return d + ` L${e[0].toFixed(1)} ${e[1].toFixed(1)}`;
}
