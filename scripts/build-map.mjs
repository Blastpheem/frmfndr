#!/usr/bin/env node
// Builds the files the app loads, from the full library state.
//
//   node scripts/build-map.mjs [stateDir=data] [outDir=_site/data]
//
// Input  (stateDir): index.json, vectors.json + vectors.bin (512-d CLIP, int8), anchors.json
// Output (outDir):
//   map/meta.json     counts, chunk boundaries, groups, sources, scales
//   map/ids.txt       item ids, one per line, in map order
//   map/items.bin     per item: group u8, source u16, notes u8, flags u8
//   map/vec.bin       per item: K-d compressed fingerprint (PCA of the 512-d vector), int8, global scale
//   map/scores.bin    per item: exact z-scores for every chip, the 3 form anchors and quality, int8 (z*20)
//   map/proj.bin      float32: mean[512], P[K*512], P·mean[K] — to project typed text into map space
//   map/words.json    vocabulary; map/words.bin: offsets + postings (which items use each word, tag or text)
//   chunks/cN.json    details for ~100 visually similar items; chunks/cN.bin their exact 512-d fingerprints
//   build/*           the full state, so the next run can continue incrementally
//
// Items are grouped into chunks by visual similarity (k-means), so a page of related results
// needs only a few small chunk files.

import { readFile, writeFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Matrix, EigenvalueDecomposition } from 'ml-matrix';
import { tokens } from '../js/library.js';
import { AESTHETICS, FORM_SETS } from '../js/vocab.js';
import { clipSafety, loadLists, verdict, RULES, strictSources, sourceKey as modSourceKey } from './moderation.mjs';
import { tagChips } from './chips.mjs';
import { findDups } from './dups.mjs';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const STATE = process.argv[2] || 'data';
const OUT = process.argv[3] || '_site/data';
const K = 128; // compressed dimensions
const D = 512;
const CHUNK = 96; // target items per chunk
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

/* ------------------------------------------------------------------ load */
const index = JSON.parse(await readFile(join(STATE, 'index.json'), 'utf8'));
let vmeta = { ids: [] }, vbuf = new Int8Array(0), anchors = null;
try {
  vmeta = JSON.parse(await readFile(join(STATE, 'vectors.json'), 'utf8'));
  const raw = await readFile(join(STATE, 'vectors.bin'));
  vbuf = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  anchors = JSON.parse(await readFile(join(STATE, 'anchors.json'), 'utf8'));
} catch { log('No vectors yet — building a keyword-only map.'); }
const rowOf = new Map(vmeta.ids.map((id, r) => [id, r]));

/* ------------------------------------------------------------ moderation */
// Items that aren't work-appropriate never enter the map (they stay in the state, so the
// decision can be reversed with data/moderation.json 'allow').
const all = index.items || [];
const lists = await loadLists(join(dirname(fileURLToPath(import.meta.url)), '..'));
let modScores = {};
try { modScores = JSON.parse(await readFile(join(STATE, 'moderation.json'), 'utf8')).scores || {}; } catch { /* none yet */ }
const unit = (id) => {
  const r = rowOf.get(id);
  if (r === undefined) return null;
  const v = vbuf.subarray(r * 512, r * 512 + 512);
  let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
};
const safetyZ = anchors?.safety
  ? clipSafety(all.length, (i) => unit(all[i].id), { sexual: anchors.safety.sexual.map((a) => Float32Array.from(a)), graphic: anchors.safety.graphic.map((a) => Float32Array.from(a)), safe: anchors.safety.safe.map((a) => Float32Array.from(a)) })
  : { sexual: new Float32Array(all.length), graphic: new Float32Array(all.length) };
const removed = [];
const strict = strictSources(all, modScores);
if (strict.size) log(`Moderation: stricter cutoff for ${[...strict].join(', ')}.`);
const items = all.filter((it, i) => {
  const why = verdict(it, { sexualZ: safetyZ.sexual[i] || 0, graphicZ: safetyZ.graphic[i] || 0, p: modScores[it.id]?.[0], lists, strict: strict.has(modSourceKey(it)) });
  if (why) removed.push({ it, why, sz: safetyZ.sexual[i], gz: safetyZ.graphic[i], p: modScores[it.id]?.[0] });
  return !why;
});
const N = items.length;
{
  const by = {};
  for (const r of removed) by[r.why] = (by[r.why] || 0) + 1;
  log(`Moderation: ${removed.length} of ${all.length} items left out ${JSON.stringify(by)}; ${Object.keys(modScores).length} checked by the classifier. Rules ${JSON.stringify(RULES)}`);
  if (process.env.MODERATION_REPORT) {
    for (const why of Object.keys(by)) {
      const list = removed.filter((r) => r.why === why).sort((a, b) => (b.p ?? 0) - (a.p ?? 0) || b.sz - a.sz);
      log(`  — ${why} (${list.length}):`);
      for (const r of list.slice(0, +process.env.MODERATION_REPORT)) log(`    ${r.it.id.padEnd(22)} ${String(r.it.b).slice(0, 22).padEnd(22)} p=${r.p ?? '-'} sexZ=${(r.sz ?? 0).toFixed(1)} gfxZ=${(r.gz ?? 0).toFixed(1)} | ${String(r.it.t || r.it.x || '').slice(0, 60)}`);
    }
    // Near misses: highest scores that stayed in
    const kept = all.map((it, i) => ({ it, i })).filter(({ it }) => !removed.some((r) => r.it === it));
    const near = kept.filter(({ it }) => modScores[it.id]).sort((a, b) => modScores[b.it.id][0] - modScores[a.it.id][0]).slice(0, 25);
    log('  — kept, highest classifier scores:');
    for (const { it, i } of near) log(`    ${it.id.padEnd(22)} ${String(it.b).slice(0, 22).padEnd(22)} p=${modScores[it.id][0]} sexZ=${safetyZ.sexual[i].toFixed(1)} | ${String(it.t || it.x || '').slice(0, 60)}`);
    const nearG = kept.filter(({ i }) => !Number.isNaN(safetyZ.graphic[i])).sort((a, b) => safetyZ.graphic[b.i] - safetyZ.graphic[a.i]).slice(0, 15);
    log('  — kept, highest graphic scores:');
    for (const { it, i } of nearG) log(`    ${it.id.padEnd(22)} ${String(it.b).slice(0, 22).padEnd(22)} gfxZ=${safetyZ.graphic[i].toFixed(1)} | ${String(it.t || it.x || '').slice(0, 60)}`);
  }
}

// Unit-length float vectors for items that have one
const X = new Float32Array(N * D);
const hasVec = new Uint8Array(N);
items.forEach((it, i) => {
  const r = rowOf.get(it.id);
  if (r === undefined) return;
  let s = 0;
  for (let k = 0; k < D; k++) s += vbuf[r * D + k] ** 2;
  s = Math.sqrt(s) || 1;
  for (let k = 0; k < D; k++) X[i * D + k] = vbuf[r * D + k] / s;
  hasVec[i] = 1;
});
const vecIdx = [...hasVec.keys()].filter((i) => hasVec[i]);
log(`${N} items, ${vecIdx.length} with fingerprints.`);

/* ------------------------------------------------------------------- PCA */
const mu = new Float64Array(D);
for (const i of vecIdx) for (let k = 0; k < D; k++) mu[k] += X[i * D + k] / vecIdx.length;
const sample = vecIdx.length > 15000 ? vecIdx.filter((_, j) => j % Math.ceil(vecIdx.length / 15000) === 0) : vecIdx;
const C = new Float64Array(D * D);
const xc = new Float64Array(D);
for (const i of sample) {
  for (let k = 0; k < D; k++) xc[k] = X[i * D + k] - mu[k];
  for (let a = 0; a < D; a++) { const va = xc[a]; const o = a * D; for (let b = a; b < D; b++) C[o + b] += va * xc[b]; }
}
const M = new Matrix(D, D);
for (let a = 0; a < D; a++) for (let b = a; b < D; b++) { const v = C[a * D + b] / Math.max(1, sample.length); M.set(a, b, v); M.set(b, a, v); }
const P = new Float32Array(K * D);
if (vecIdx.length > K) {
  const evd = new EigenvalueDecomposition(M, { assumeSymmetric: true });
  const ev = evd.realEigenvalues;
  const order = ev.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map((x) => x[1]).slice(0, K);
  order.forEach((c, j) => { for (let k = 0; k < D; k++) P[j * D + k] = evd.eigenvectorMatrix.get(k, c); });
  log(`PCA: kept ${(order.reduce((s, c) => s + ev[c], 0) / ev.reduce((s, v) => s + v, 0) * 100).toFixed(1)}% of variance in ${K} dims.`);
}
const Pmu = new Float32Array(K);
for (let j = 0; j < K; j++) { let s = 0; for (let k = 0; k < D; k++) s += P[j * D + k] * mu[k]; Pmu[j] = s; }
const Y = new Float32Array(N * K);
const absY = [];
for (const i of vecIdx) {
  for (let j = 0; j < K; j++) {
    let s = 0;
    for (let k = 0; k < D; k++) s += P[j * D + k] * X[i * D + k];
    Y[i * K + j] = s - Pmu[j];
    if (j % 7 === 0) absY.push(Math.abs(s - Pmu[j]));
  }
}
absY.sort((a, b) => a - b);
const yMax = absY[Math.floor(absY.length * 0.9995)] || 1;
const yScale = 127 / yMax;

/* -------------------------------------------------------- exact scores */
const zscore = (a, mask) => {
  let n = 0, m = 0, m2 = 0;
  for (let i = 0; i < a.length; i++) if (mask[i]) { n++; const d = a[i] - m; m += d / n; m2 += d * (a[i] - m); }
  const sd = Math.sqrt(m2 / Math.max(1, n - 1)) || 1;
  return Float32Array.from(a, (x, i) => (mask[i] ? (x - m) / sd : NaN));
};
const sims = (v) => {
  const out = new Float32Array(N);
  for (const i of vecIdx) { let s = 0; for (let k = 0; k < D; k++) s += v[k] * X[i * D + k]; out[i] = s; }
  return out;
};
const chipIds = AESTHETICS.map((a) => a.id); // same order as the chip tag bits
const SCORES = [...chipIds.map((c) => 'chip:' + c), 'form:soft', 'form:primitive', 'form:angular', 'quality'];
const scoreArr = SCORES.map(() => new Float32Array(N).fill(NaN));
if (anchors) {
  const raw = chipIds.map((c) => zscore(sims(anchors.chips[c] || new Array(512).fill(0)), hasVec));
  const avg = new Float32Array(N);
  for (const z of raw) for (const i of vecIdx) avg[i] += z[i] / raw.length;
  raw.forEach((z, c) => { scoreArr[c] = zscore(Float32Array.from(z, (x, i) => (hasVec[i] ? x - avg[i] : 0)), hasVec); });
  ['soft', 'primitive', 'angular'].forEach((f, j) => { scoreArr[chipIds.length + j] = zscore(sims(anchors.form[f]), hasVec); });
  const best = (list) => { const o = new Float32Array(N).fill(-1); for (const v of list) { const s = sims(v); for (const i of vecIdx) if (s[i] > o[i]) o[i] = s[i]; } return o; };
  const g = best(anchors.good), j = best(anchors.junk);
  scoreArr[SCORES.length - 1] = zscore(Float32Array.from(g, (x, i) => x - j[i]), hasVec);
}
// Aesthetic chips: trained per-chip tagging replaces the plain description match.
let chipMember = new Uint32Array(N), chipStats = [];
if (anchors?.chipVis) {
  const t = tagChips(items, X, hasVec, anchors.chipVis);
  chipMember = t.member; chipStats = t.stats;
  t.score.forEach((z, c) => { scoreArr[c] = z; });
  log(`Chips tagged: ${t.stats.map((s) => `${s.id} ${s.tagged}`).join(', ')}`);
}
log('Exact chip, form and quality scores computed.');

/* ----------------------------------------------------- cluster → chunks */
const nC = Math.max(1, Math.round(vecIdx.length / CHUNK));
const cent = new Float32Array(nC * K);
vecIdx.forEach((i, j) => { if (j % Math.max(1, Math.floor(vecIdx.length / nC)) === 0) { const c = Math.floor(j / Math.max(1, Math.floor(vecIdx.length / nC))); if (c < nC) cent.set(Y.subarray(i * K, i * K + K), c * K); } });
const assign = new Int32Array(N).fill(-1);
for (let iter = 0; iter < 8; iter++) {
  for (const i of vecIdx) {
    let best = 0, bd = Infinity;
    for (let c = 0; c < nC; c++) {
      let d = 0;
      for (let j = 0; j < K; j++) { const t = Y[i * K + j] - cent[c * K + j]; d += t * t; if (d >= bd) break; }
      if (d < bd) { bd = d; best = c; }
    }
    assign[i] = best;
  }
  cent.fill(0);
  const cnt = new Int32Array(nC);
  for (const i of vecIdx) { const c = assign[i]; cnt[c]++; for (let j = 0; j < K; j++) cent[c * K + j] += Y[i * K + j]; }
  for (let c = 0; c < nC; c++) if (cnt[c]) for (let j = 0; j < K; j++) cent[c * K + j] /= cnt[c];
}
// Order clusters along the first component so neighbouring chunks look alike, then pack.
const clusters = Array.from({ length: nC }, () => []);
for (const i of vecIdx) clusters[assign[i]].push(i);

// Near-duplicates (the same picture reposted or re-catalogued): grouped here, and the app shows only
// the first of each group it reveals.
const DUP_COS = +(process.env.DUP_COS || 0.95);
const tDup = Date.now();
const dups = findDups(X, D, clusters, items, { cos: DUP_COS });
log(`Duplicates: ${dups.groups.length} groups, ${dups.groups.reduce((s, g) => s + g.length - 1, 0)} extra copies at cosine ≥ ${DUP_COS} (${((Date.now() - tDup) / 1000).toFixed(1)}s). Pairs by similarity: ${dups.bands.map(([e, n]) => `≥${e}: ${n}`).join(', ')}`);
if (process.env.DUP_REPORT) for (const [e, rows] of dups.samples) { log(`  pairs ≥ ${e}:`); for (const r of rows) log('    ' + r); }
const clusterOrder = [...clusters.keys()].filter((c) => clusters[c].length).sort((a, b) => cent[a * K] - cent[b * K] || cent[a * K + 1] - cent[b * K + 1]);
const order = [];
const chunkStarts = [0];
let cur = 0;
const MAXC = Math.round(CHUNK * 1.5);
for (const c of clusterOrder) {
  for (const i of clusters[c]) {
    if (cur >= MAXC) { chunkStarts.push(order.length); cur = 0; }
    order.push(i); cur++;
  }
  if (cur >= CHUNK * 0.75) { chunkStarts.push(order.length); cur = 0; }
}
// Items without fingerprints go last, in chunks of their own.
const noVec = [...Array(N).keys()].filter((i) => !hasVec[i]);
if (noVec.length && cur) { chunkStarts.push(order.length); cur = 0; }
for (const i of noVec) { if (cur >= CHUNK) { chunkStarts.push(order.length); cur = 0; } order.push(i); cur++; }
if (chunkStarts[chunkStarts.length - 1] !== order.length) chunkStarts.push(order.length);
log(`${chunkStarts.length - 1} chunks (~${Math.round(N / (chunkStarts.length - 1))} items each).`);

/* ---------------------------------------------------------- word index */
const phraseSet = new Set([...AESTHETICS.flatMap((a) => a.syn), ...Object.values(FORM_SETS).flat()].map((p) => tokens(p)).filter((t) => t.length > 1).flatMap((t) => [t.join(' '), t.join('')]));
const post = new Map(); // token -> Map(mapIndex -> flag 1=text 2=tag)
const add = (tok, mi, flag) => { let m = post.get(tok); if (!m) post.set(tok, (m = new Map())); if ((m.get(mi) || 0) < flag) m.set(mi, flag); };
order.forEach((i, mi) => {
  const it = items[i];
  for (const tag of it.tags || []) {
    const tt = tokens(tag);
    tt.forEach((x) => add(x, mi, 2));
    if (tt.length > 1) { add(tt.join(' '), mi, 2); add(tt.join(''), mi, 2); }
  }
  const tx = tokens(`${it.t || ''} ${it.x || ''}`);
  tx.forEach((x) => add(x, mi, 1));
  for (let k = 0; k < tx.length - 1; k++) { const sp = tx[k] + ' ' + tx[k + 1]; if (phraseSet.has(sp)) { add(sp, mi, 1); add(tx[k] + tx[k + 1], mi, 1); } }
});
const vocab = [...post.keys()].filter((t) => post.get(t).size < N * 0.4).sort();
const bytes = [];
const offsets = new Uint32Array(vocab.length + 1);
const varint = (v) => { while (v >= 128) { bytes.push((v & 127) | 128); v >>>= 7; } bytes.push(v); };
vocab.forEach((t, ti) => {
  offsets[ti] = bytes.length;
  let prev = 0;
  for (const [mi, flag] of [...post.get(t)].sort((a, b) => a[0] - b[0])) { varint(((mi - prev) << 1) | (flag === 2 ? 1 : 0)); prev = mi; }
});
offsets[vocab.length] = bytes.length;
log(`Word index: ${vocab.length} words, ${(bytes.length / 1024).toFixed(0)} KB of postings.`);

/* --------------------------------------------------------------- write */
await rm(join(OUT, 'map'), { recursive: true, force: true });
await rm(join(OUT, 'chunks'), { recursive: true, force: true });
await mkdir(join(OUT, 'map'), { recursive: true });
await mkdir(join(OUT, 'chunks'), { recursive: true });
await mkdir(join(OUT, 'build'), { recursive: true });

const sourceKey = (it) => (it.via?.startsWith('tag:') ? it.via : it.via?.startsWith('catalog:') || it.via?.startsWith('feed:') ? it.via : it.b);
const sourceName = (it) => (it.via?.startsWith('tag:') ? `#${it.via.slice(4)}` : it.via?.startsWith('catalog:') || it.via?.startsWith('feed:') ? it.b : it.b);
const srcIndex = new Map();
const sources = [];
const groups = index.groups || [];
const gIndex = new Map(groups.map((g, i) => [g.id, i]));

const itemsBin = new Uint8Array(N * 5);
const chipsBin = new Uint32Array(N);
const vecBin = new Int8Array(N * K);
const scoreBin = new Int8Array(N * SCORES.length).fill(-128);
order.forEach((i, mi) => {
  const it = items[i];
  const key = sourceKey(it);
  if (!srcIndex.has(key)) { srcIndex.set(key, sources.length); sources.push({ key, name: sourceName(it), type: it.via?.split(':')[0] || 'blog' }); }
  const s = srcIndex.get(key);
  itemsBin[mi * 5] = gIndex.get(it.g) ?? 255;
  itemsBin[mi * 5 + 1] = s & 255;
  itemsBin[mi * 5 + 2] = s >> 8;
  itemsBin[mi * 5 + 3] = Math.min(255, Math.round(Math.log10((it.n || 0) + 1) * 40));
  chipsBin[mi] = chipMember[i];
  itemsBin[mi * 5 + 4] = (hasVec[i] ? 1 : 0) | (it.via?.startsWith('catalog:') ? 2 : 0) | (it.s === 'instagram' ? 4 : 0);
  if (hasVec[i]) {
    for (let j = 0; j < K; j++) vecBin[mi * K + j] = Math.max(-127, Math.min(127, Math.round(Y[i * K + j] * yScale)));
    SCORES.forEach((_, c) => { const z = scoreArr[c][i]; if (!Number.isNaN(z)) scoreBin[mi * SCORES.length + c] = Math.max(-127, Math.min(127, Math.round(z * 20))); });
  }
});

const proj = new Float32Array(D + K * D + K);
proj.set(Float32Array.from(mu), 0);
proj.set(P, D);
proj.set(Pmu, D + K * D);

const offBuf = Buffer.from(offsets.buffer);
const wordsBin = Buffer.concat([offBuf, Buffer.from(bytes)]);

await writeFile(join(OUT, 'map/ids.txt'), order.map((i) => items[i].id).join('\n'));
await writeFile(join(OUT, 'map/items.bin'), Buffer.from(itemsBin.buffer));
await writeFile(join(OUT, 'map/vec.bin'), Buffer.from(vecBin.buffer));
await writeFile(join(OUT, 'map/scores.bin'), Buffer.from(scoreBin.buffer));
await writeFile(join(OUT, 'map/chips.bin'), Buffer.from(chipsBin.buffer));
const mapPos = new Int32Array(N); order.forEach((i, mi) => { mapPos[i] = mi; });
await writeFile(join(OUT, 'map/dups.json'), JSON.stringify(dups.groups.map((g) => g.map((i) => mapPos[i]).sort((a, b) => a - b))));
await writeFile(join(OUT, 'map/proj.bin'), Buffer.from(proj.buffer));
await writeFile(join(OUT, 'map/words.json'), JSON.stringify(vocab));
await writeFile(join(OUT, 'map/words.bin'), wordsBin);

// Chunks: details + exact fingerprints
for (let c = 0; c < chunkStarts.length - 1; c++) {
  const s = chunkStarts[c], e = chunkStarts[c + 1];
  const vec = new Int8Array((e - s) * D);
  const rows = [];
  for (let mi = s; mi < e; mi++) {
    const i = order[mi];
    const it = items[i];
    const r = rowOf.get(it.id);
    if (r !== undefined) vec.set(vbuf.subarray(r * D, r * D + D), (mi - s) * D);
    rows.push({
      id: it.id, img: it.img, full: it.full !== it.img ? it.full : undefined, w: it.w || 0, h: it.h || 0,
      t: it.t || '', x: (it.x || '').slice(0, 200), tags: (it.tags || []).slice(0, 12), u: it.u,
      b: it.b, s: it.s, via: it.via, m: it.m || undefined, lic: it.lic || undefined, home: it.home || undefined, d: it.d || 0,
    });
  }
  await writeFile(join(OUT, `chunks/c${c}.json`), JSON.stringify({ start: s, items: rows }));
  await writeFile(join(OUT, `chunks/c${c}.bin`), Buffer.from(vec.buffer));
}

const meta = {
  v: 2,
  built: index.built,
  mapBuilt: new Date().toISOString(),
  version: (index.built || '') + '-' + order.length,
  count: N,
  withVectors: vecIdx.length,
  K, D, yScale,
  scores: SCORES,
  chunkStarts,
  groups,
  sources,
  template: anchors?.template || 'a photo of {q}',
  model: anchors?.model || null,
  catalogs: index.catalogs || {},
  removed: removed.length,
  chipIds: AESTHETICS.map((a) => a.id),
  dupGroups: dups.groups.length,
  chipStats,
};
await writeFile(join(OUT, 'map/meta.json'), JSON.stringify(meta));

// Full state for the next incremental run
for (const f of ['index.json', 'vectors.json', 'vectors.bin', 'anchors.json', 'moderation.json']) {
  try { await copyFile(join(STATE, f), join(OUT, 'build', f)); } catch { /* not built yet */ }
}

const sizes = { vec: vecBin.length, scores: scoreBin.length, words: wordsBin.length, ids: Buffer.byteLength(order.map((i) => items[i].id).join('\n')), items: itemsBin.length, proj: proj.byteLength };
log(`Map written: ${Object.entries(sizes).map(([k, v]) => `${k} ${(v / 1024).toFixed(0)}KB`).join(', ')}; total ${(Object.values(sizes).reduce((a, b) => a + b, 0) / 1048576).toFixed(2)} MB.`);
