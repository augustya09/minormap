// A deterministic "track" pattern per minor, seeded from its course codes: octilinear lines with stations,
// like a fragment of a metro map. Same minor, same pattern, on every page, card and share image.
function rng(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => ((h = Math.imul(h ^ (h >>> 15), 2246822507), h = Math.imul(h ^ (h >>> 13), 3266489909), (h ^= h >>> 16) >>> 0) / 4294967296);
}

export function trackPaths(seed: string, w = 480, h = 240, tracks = 4) {
  const r = rng(seed);
  const step = 40;
  const out: { d: string; stations: [number, number][]; o: number }[] = [];
  for (let t = 0; t < tracks; t++) {
    let x = -step, y = Math.round((h * (t + 1)) / (tracks + 1) / step) * step + (t % 2) * (step / 2);
    const pts: [number, number][] = [[x, y]];
    const stations: [number, number][] = [];
    while (x < w + step) {
      const len = (1 + Math.floor(r() * 3)) * step;
      const dir = r();
      const dy = dir < 0.3 && y > step ? -len : dir > 0.7 && y < h - step ? len : 0;
      x += len; y += dy;
      pts.push([x, y]);
      if (r() > 0.45 && x > 0 && x < w) stations.push([x, y]);
    }
    out.push({ d: 'M' + pts.map((p) => p.join(' ')).join(' L'), stations, o: 0.25 + 0.75 * ((t + 1) / tracks) });
  }
  return out;
}

export function patternSVG(seed: string, color: string, w = 480, h = 240) {
  const tracks = trackPaths(seed, w, h);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${tracks
    .map((t) => `<path d="${t.d}" fill="none" stroke="${color}" stroke-opacity="${t.o.toFixed(2)}" stroke-width="14" stroke-linejoin="round" stroke-linecap="round"/>${t.stations
      .map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="var(--bg,#fff)" stroke="${color}" stroke-width="5"/>`).join('')}`).join('')}</svg>`;
}
