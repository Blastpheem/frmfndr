// Aesthetic chip tagging.
//
// For every chip, each image gets a score and a yes/no tag:
//   1. Labelled examples: items whose tags/title/caption contain one of the chip's precise `labels`.
//   2. A small linear classifier is trained on the CLIP fingerprints of those examples against a
//      random sample of everything else (positive-unlabelled learning). It learns what the look
//      *actually looks like* in this library, rather than what CLIP associates with the word.
//   3. A visual score from the chip's descriptions (`vis`) minus its contrasts (`neg`).
//   4. The two are blended (more weight on the classifier when there are many examples), and the
//      tag threshold is set so that ~60% of held-out labelled examples pass — clamped so a chip
//      never swells past a few percent of the library.
import { tokens } from '../js/library.js';
import { AESTHETICS } from '../js/vocab.js';

const D = 512;
const sourceOf = (it) => (/^(tag|feed|catalog):/.test(it.via || '') ? it.via : it.b);

// Keep any one source to at most `share` of a list (so one prolific blog can't define a look).
function capPerSource(list, items, share, minPer = 10, rank = null) {
  const max = Math.max(minPer, Math.floor(list.length * share));
  const ordered = rank ? [...list].sort((a, b) => rank[b] - rank[a]) : list;
  const n = new Map();
  return ordered.filter((i) => { const k = sourceOf(items[i]); const c = (n.get(k) || 0) + 1; n.set(k, c); return c <= max; });
}
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };

function zscore(a, mask) {
  let n = 0, m = 0, m2 = 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) { n++; const d = a[i] - m; m += d / n; m2 += d * (a[i] - m); }
  const sd = Math.sqrt(m2 / Math.max(1, n - 1)) || 1;
  return Float32Array.from(a, (x, i) => (mask[i] ? (x - m) / sd : NaN));
}
const dot = (a, X, o) => { let s = 0; for (let k = 0; k < D; k++) s += a[k] * X[o + k]; return s; };

// Phrase matcher over an item's text (tags weigh as much as title; captions count too)
function labelMatcher(labels) {
  const singles = new Set(), phrases = [];
  for (const l of labels) { const t = tokens(l); if (t.length === 1) singles.add(t[0]); else if (t.length > 1) phrases.push(t.join(' ')); }
  return (it) => {
    const parts = [...(it.tags || []), it.t || '', it.x || ''];
    for (const p of parts) {
      const t = tokens(p);
      if (t.some((w) => singles.has(w))) return true;
      if (phrases.length) { const j = ' ' + t.join(' ') + ' '; if (phrases.some((ph) => j.includes(` ${ph} `))) return true; }
    }
    return false;
  };
}

// Logistic regression with class balancing and L2, trained with Adam (full batch).
function train(X, pos, neg, { iters = 250, lr = 0.05, l2 = 1e-3 } = {}) {
  const w = new Float32Array(D); let b = 0;
  const m = new Float32Array(D + 1), v = new Float32Array(D + 1);
  const rows = [...pos.map((i) => [i, 1]), ...neg.map((i) => [i, 0])];
  const wPos = 0.5 / pos.length, wNeg = 0.5 / neg.length;
  const g = new Float32Array(D + 1);
  for (let t = 1; t <= iters; t++) {
    g.fill(0);
    for (const [i, y] of rows) {
      const o = i * D;
      const z = dot(w, X, o) + b;
      const p = 1 / (1 + Math.exp(-z));
      const e = (p - y) * (y ? wPos : wNeg);
      for (let k = 0; k < D; k++) g[k] += e * X[o + k];
      g[D] += e;
    }
    for (let k = 0; k < D; k++) g[k] += l2 * w[k];
    for (let k = 0; k <= D; k++) {
      m[k] = 0.9 * m[k] + 0.1 * g[k];
      v[k] = 0.999 * v[k] + 0.001 * g[k] * g[k];
      const step = (lr * (m[k] / (1 - 0.9 ** t))) / (Math.sqrt(v[k] / (1 - 0.999 ** t)) + 1e-8);
      if (k < D) w[k] -= step; else b -= step;
    }
  }
  return { w, b };
}

/**
 * @param items  library items
 * @param X      Float32Array(N*512) unit fingerprints (zeros where missing)
 * @param has    Uint8Array(N) 1 where the item has a fingerprint
 * @param vis    { [chipId]: { pos: number[][], neg: number[][] } } CLIP text fingerprints
 * @returns { ids, score: Float32Array[] (z, per chip), member: Uint32Array (bit per chip), stats[] }
 */
export function tagChips(items, X, has, vis, opts = {}) {
  const N = items.length;
  const maxShare = opts.maxShare ?? 0.03;   // a chip never tags more than 3% of the library…
  const minCount = opts.minCount ?? 120;    // …or fewer than this many images
  const recallTarget = opts.recall ?? 0.6;
  const idx = [...Array(N).keys()].filter((i) => has[i]);
  const member = new Uint32Array(N);
  const scores = [];
  const stats = [];

  AESTHETICS.forEach((chip, c) => {
    const share = chip.maxShare ?? maxShare;
    // visual score from descriptions
    const v = vis?.[chip.id];
    const zs = new Float32Array(N);
    if (v) {
      const P = v.pos.map((a) => Float32Array.from(a)), Q = (v.neg || []).map((a) => Float32Array.from(a));
      for (const i of idx) {
        let bp = -1, bn = -1;
        for (const a of P) bp = Math.max(bp, dot(a, X, i * D));
        for (const a of Q) bn = Math.max(bn, dot(a, X, i * D));
        zs[i] = bp - (Q.length ? 0.5 * bn : 0);
      }
    }
    const zVis = zscore(zs, has);

    // labelled examples
    const isLabel = labelMatcher(chip.labels);
    const labelledAll = idx.filter((i) => isLabel(items[i]));
    // examples from any one source capped at 15%, preferring those that look the part
    const labelled = capPerSource(labelledAll, items, 0.15, 10, zVis);
    const heldOut = labelled.filter((i) => hash(items[i].id + chip.id) % 5 === 0);
    const trainPos = labelled.filter((i) => hash(items[i].id + chip.id) % 5 !== 0);
    let zProbe = null;
    let a = 0;
    if (trainPos.length >= 20) {
      const lab = new Set(labelled);
      const pool = idx.filter((i) => !lab.has(i));
      const negs = pool.filter((i) => hash(items[i].id + 'n' + chip.id) % Math.max(1, Math.floor(pool.length / 6000)) === 0).slice(0, 6000);
      const { w, b } = train(X, trainPos, negs);
      const raw = new Float32Array(N);
      for (const i of idx) raw[i] = dot(w, X, i * D) + b;
      zProbe = zscore(raw, has);
      a = trainPos.length >= 150 ? 0.75 : trainPos.length >= 60 ? 0.6 : 0.4;
    }
    const z = new Float32Array(N).fill(NaN);
    for (const i of idx) z[i] = zProbe ? a * zProbe[i] + (1 - a) * zVis[i] : zVis[i];
    const zc = zscore(z, has);

    // threshold: recall target on held-out labelled examples, clamped by share
    const sorted = idx.map((i) => zc[i]).sort((p, q) => q - p);
    const lo = sorted[Math.min(sorted.length - 1, Math.floor(share * idx.length))];  // value at max share
    const hi = sorted[Math.min(sorted.length - 1, minCount - 1)];                       // value at min count
    let thr = hi;
    if (heldOut.length >= 8) {
      const ho = heldOut.map((i) => zc[i]).sort((p, q) => q - p);
      thr = ho[Math.floor(recallTarget * (ho.length - 1))];
    } else if (!zProbe) {
      thr = sorted[Math.floor(0.015 * idx.length)]; // no examples: top 1.5% by the visual score alone
    }
    thr = Math.min(Math.max(thr, lo), hi);

    // tag: above threshold, with any one source limited to 20% of the chip's images
    const above = idx.filter((i) => zc[i] >= thr);
    // Near-identical records (same object photographed for a catalog series) count once or twice, not twenty times.
    const seenTitle = new Map();
    const tagged = capPerSource(above, items, 0.2, 25, zc).filter((i) => {
      const t = String(items[i].t || items[i].title || '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
      if (t.length < 6) return true;
      const n = (seenTitle.get(t) || 0) + 1; seenTitle.set(t, n); return n <= 2;
    });
    let count = 0;
    for (const i of tagged) { member[i] |= 1 << c; count++; }
    const hoRecall = heldOut.length ? heldOut.filter((i) => zc[i] >= thr).length / heldOut.length : null;
    const labelledInTag = labelledAll.filter((i) => member[i] & (1 << c)).length;
    const top = new Map(); for (const i of tagged) top.set(sourceOf(items[i]), (top.get(sourceOf(items[i])) || 0) + 1);
    const biggest = [...top].sort((p, q) => q[1] - p[1])[0];
    stats.push({ id: chip.id, labelled: labelledAll.length, usedExamples: labelled.length, biggestSource: biggest ? `${biggest[0]} ${Math.round(biggest[1] / Math.max(1, count) * 100)}%` : '', heldOut: heldOut.length, weightOnExamples: a, threshold: +thr.toFixed(2), tagged: count, heldOutRecall: hoRecall, labelledShareOfTag: count ? labelledInTag / count : 0 });
    scores.push(zc);
  });

  return { score: scores, member, stats };
}
