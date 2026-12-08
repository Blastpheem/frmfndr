// Near-duplicate images: the same picture reposted by several blogs, re-cropped or re-compressed,
// or catalogued twice. Compared with exact fingerprints inside each visual cluster (k-means), where
// copies of one picture land together.
//
// findDups(X, D, clusters, items, { cos }) → { groups: [[i, j, ...]], bands, samples }
//   X: unit vectors (N×D), clusters: arrays of item indices.

export function findDups(X, D, clusters, items, { cos = 0.95, sample = 5 } = {}) {
  const groups = [];
  const bandEdges = [0.9, 0.93, 0.95, 0.97, 0.99];
  const bands = bandEdges.map(() => 0);
  const samples = bandEdges.map(() => []);
  const title = (i) => `${(items[i].b || items[i].s || '').slice(0, 16)}: ${(items[i].t || '').slice(0, 60)}`;
  for (const members of clusters) {
    const n = members.length;
    for (let a = 0; a < n; a++) {
      const i = members[a], oi = i * D;
      for (let b = a + 1; b < n; b++) {
        const j = members[b], oj = j * D;
        let s = 0;
        for (let k = 0; k < D; k++) s += X[oi + k] * X[oj + k];
        if (s < bandEdges[0]) continue;
        let band = 0; while (band + 1 < bandEdges.length && s >= bandEdges[band + 1]) band++;
        bands[band]++;
        // Reservoir-ish: keep a few examples per band for the build log.
        if (samples[band].length < sample || Math.random() < 0.02) {
          const row = `${s.toFixed(3)}  ${title(i)}  ⇄  ${title(j)}`;
          if (samples[band].length < sample) samples[band].push(row); else samples[band][Math.floor(Math.random() * sample)] = row;
        }
      }
    }
    // Groups: every copy must match the group's first picture (no chaining of merely similar images).
    const leaders = [];
    for (const i of members) {
      const oi = i * D;
      let home = null;
      for (const g of leaders) {
        const oj = g[0] * D;
        let s = 0;
        for (let k = 0; k < D; k++) s += X[oi + k] * X[oj + k];
        if (s >= cos) { home = g; break; }
      }
      if (home) home.push(i); else leaders.push([i]);
    }
    for (const g of leaders) if (g.length > 1) groups.push(g);
  }
  return { groups, bands: bandEdges.map((e, k) => [e, bands[k]]), samples: bandEdges.map((e, k) => [e, samples[k]]) };
}
