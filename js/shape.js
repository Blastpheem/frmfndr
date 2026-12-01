// Morphing outline for the form slider.
// v = 0   -> soft organic blob
// v = 50  -> primitive (circle)
// v = 100 -> angular shard
const N = 48;
const R = 46;

// Irregular polygon for the angular end (angle in radians, radius factor).
const SHARD = [
  [-1.75, 1.08], [-0.95, 0.62], [-0.35, 1.12], [0.55, 0.78],
  [1.25, 1.05], [2.1, 0.58], [2.75, 0.98], [3.75, 0.7],
].map(([a, r]) => ({ a, x: Math.cos(a) * r, y: Math.sin(a) * r }));

function rayPolygon(theta) {
  // Intersect a ray from the origin at angle theta with the shard polygon.
  const dx = Math.cos(theta), dy = Math.sin(theta);
  let best = 1;
  for (let i = 0; i < SHARD.length; i++) {
    const p = SHARD[i], q = SHARD[(i + 1) % SHARD.length];
    const ex = q.x - p.x, ey = q.y - p.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (p.x * ey - p.y * ex) / den;
    const u = (p.x * dy - p.y * dx) / den;
    if (t > 0 && u >= 0 && u <= 1) best = t;
  }
  return best;
}

function organic(theta) {
  return 1 + 0.17 * Math.sin(2 * theta + 0.6) + 0.09 * Math.sin(3 * theta + 1.9) + 0.05 * Math.sin(5 * theta + 0.3);
}

export function morphPath(v) {
  const t = (v - 50) / 50; // -1 .. 1
  const pts = [];
  // The shard's vertices must be sampled exactly so corners stay sharp at the angular end.
  const angles = [];
  for (let i = 0; i < N; i++) angles.push(-Math.PI + (i / N) * Math.PI * 2);
  if (t > 0) {
    SHARD.forEach((s) => {
      let a = Math.atan2(s.y, s.x);
      angles.push(a);
    });
    angles.sort((a, b) => a - b);
  }
  for (const a of angles) {
    let r;
    if (t < 0) r = 1 + (organic(a) - 1) * -t;
    else r = 1 + (rayPolygon(a) - 1) * t;
    pts.push([Math.cos(a) * r * R * 0.92, Math.sin(a) * r * R * 0.92]);
  }
  // Catmull-Rom -> cubic Bezier. Tension falls to 0 (straight lines) toward the angular end.
  const k = t > 0 ? (1 - t) ** 1.5 : 1;
  const n = pts.length;
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1x = p1[0] + ((p2[0] - p0[0]) / 6) * k, c1y = p1[1] + ((p2[1] - p0[1]) / 6) * k;
    const c2x = p2[0] - ((p3[0] - p1[0]) / 6) * k, c2y = p2[1] - ((p3[1] - p1[1]) / 6) * k;
    d += `C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d + 'Z';
}
