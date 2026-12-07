// Moderation helpers shared by embed.mjs (picks images for the NSFW classifier) and build-map.mjs
// (decides what is left out of the library).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { textRisk } from '../js/safety.js';

export const CLASSIFIER = 'AdamCodd/vit-base-nsfw-detector';

// Thresholds (z-scores are relative to the whole library; p is the classifier's NSFW probability)
export const RULES = {
  classifierBlock: 0.5,     // classifier says NSFW with p >= this → removed
  pairBlock: { p: 0.4, sexualZ: 2.5 }, // ...or a moderate classifier score that CLIP strongly agrees with
  strictSource: { ratio: 0.03, minFlagged: 10, p: 0.25 }, // sources with many flagged images: check all, lower cutoff
  checkAboveSexualZ: 1.5,   // CLIP "sexual" z above this → sent to the classifier
  pendingBlockSexualZ: 2.5, // not classified yet and CLIP z above this → kept out until checked
  graphicBlockZ: 3.5,       // CLIP "gore / violence / drugs" z above this → removed (no classifier for these)
};

const zscore = (a, mask) => {
  let n = 0, m = 0, m2 = 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) { n++; const d = a[i] - m; m += d / n; m2 += d * (a[i] - m); }
  const sd = Math.sqrt(m2 / Math.max(1, n - 1)) || 1;
  return Float32Array.from(a, (x, i) => (mask[i] ? (x - m) / sd : NaN));
};

/**
 * CLIP safety scores. `vec(i)` returns item i's unit 512-d vector (or null).
 * Score = best match to an unsafe prompt minus best match to a safe prompt, z-scored.
 */
export function clipSafety(n, vec, safety) {
  const has = new Uint8Array(n);
  const best = (list) => {
    const out = new Float32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const v = vec(i);
      if (!v) continue;
      has[i] = 1;
      for (const a of list) { let s = 0; for (let k = 0; k < 512; k++) s += a[k] * v[k]; if (s > out[i]) out[i] = s; }
    }
    return out;
  };
  const safe = best(safety.safe), sexual = best(safety.sexual), graphic = best(safety.graphic);
  return {
    sexual: zscore(Float32Array.from(sexual, (x, i) => x - safe[i]), has),
    graphic: zscore(Float32Array.from(graphic, (x, i) => x - safe[i]), has),
  };
}

/** Manual lists from the repo: data/moderation.json { block: [ids], allow: [ids], blockSources: [names] } */
export async function loadLists(root) {
  try {
    const d = JSON.parse(await readFile(join(root, 'data/moderation.json'), 'utf8'));
    return { block: new Set(d.block || []), allow: new Set(d.allow || []), blockSources: new Set((d.blockSources || []).map((s) => s.toLowerCase())) };
  } catch { return { block: new Set(), allow: new Set(), blockSources: new Set() }; }
}

/** Why an item is removed, or null if it stays. */
export function verdict(it, { sexualZ, graphicZ, p, lists, strict = false }) {
  if (lists.allow.has(it.id)) return null;
  if (lists.block.has(it.id)) return 'manual';
  if (lists.blockSources.has(String(it.b).toLowerCase()) || lists.blockSources.has(String(it.via).toLowerCase())) return 'source';
  const risk = textRisk(it.t, it.x, it.tags);
  if (risk === 'strong') return 'text';
  if (p !== undefined && p >= (strict ? RULES.strictSource.p : RULES.classifierBlock)) return 'classifier';
  if (p !== undefined && p >= RULES.pairBlock.p && sexualZ >= RULES.pairBlock.sexualZ) return 'classifier+clip';
  if (p === undefined && sexualZ > RULES.pendingBlockSexualZ) return 'unchecked';
  if (graphicZ > RULES.graphicBlockZ) return 'graphic';
  return null;
}

/** Does this item need the classifier? (strict = its source has many flagged images) */
export const needsCheck = (it, sexualZ, strict = false) => strict || sexualZ > RULES.checkAboveSexualZ || textRisk(it.t, it.x, it.tags) === 'soft';

/** Sources (blog / museum / tag feed) where a high share of checked images were flagged. */
export function strictSources(items, scores) {
  const tot = new Map(), bad = new Map();
  for (const it of items) {
    const k = sourceKey(it);
    tot.set(k, (tot.get(k) || 0) + 1);
    const s = scores[it.id];
    if (s && s[0] >= RULES.classifierBlock) bad.set(k, (bad.get(k) || 0) + 1);
  }
  const out = new Set();
  for (const [k, b] of bad) if (b >= RULES.strictSource.minFlagged && b / tot.get(k) >= RULES.strictSource.ratio) out.add(k);
  return out;
}
export const sourceKey = (it) => (it.via?.startsWith('tag:') || it.via?.startsWith('feed:') || it.via?.startsWith('catalog:') ? it.via : it.b);
