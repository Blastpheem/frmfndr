// The library "map": a compact summary of every item, loaded once and cached.
// Every search ranks all items in one pass; details and exact fingerprints are fetched
// per page from small chunk files (built by scripts/build-map.mjs).
import { tokens } from './library.js';
import { AESTHETICS, FORM_SETS, formWeights } from './vocab.js';
import { loadTextModel } from './visual.js';

const BASE = 'data/';

/* ------------------------------------------------------------------ load */
export async function loadMap() {
  const res = await fetch(`${BASE}map/meta.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`library ${res.status}`);
  const meta = await res.json();
  const v = encodeURIComponent(meta.version);
  const get = async (f, as) => {
    const r = await fetch(`${BASE}map/${f}?v=${v}`);
    if (!r.ok) throw new Error(`${f} ${r.status}`);
    return as === 'json' ? r.json() : as === 'text' ? r.text() : r.arrayBuffer();
  };
  const [idsTxt, items, vec, scores, proj, vocab, words] = await Promise.all([
    get('ids.txt', 'text'), get('items.bin'), get('vec.bin'), get('scores.bin'), get('proj.bin'), get('words.json', 'json'), get('words.bin'),
  ]);
  const chipsBuf = meta.chipIds ? await get('chips.bin').catch(() => null) : null;
  const dupList = meta.dupGroups !== undefined ? await get('dups.json', 'json').catch(() => []) : [];
  const N = meta.count, K = meta.K, D = meta.D;
  const ib = new Uint8Array(items);
  const M = {
    meta, v, N, K, D,
    ids: idsTxt ? idsTxt.split('\n') : [],
    group: new Uint8Array(N), src: new Uint16Array(N), notes: new Uint8Array(N), flags: new Uint8Array(N),
    vec: new Int8Array(vec),
    scores: new Int8Array(scores),
    S: meta.scores.length,
    col: Object.fromEntries(meta.scores.map((s, i) => [s, i])),
    mu: new Float32Array(proj, 0, D),
    P: new Float32Array(proj, D * 4, K * D),
    vocab, vocabIndex: new Map(vocab.map((t, i) => [t, i])),
    offsets: new Uint32Array(words, 0, vocab.length + 1),
    postingsBytes: new Uint8Array(words, (vocab.length + 1) * 4),
    postingsCache: new Map(),
    details: new Map(), fullVecs: new Map(), queryCache: new Map(),
    // One bit per chip: 32-bit words since there are more than 16 chips (older maps used 16-bit).
    chipBits: !chipsBuf ? null : chipsBuf.byteLength === meta.count * 4 ? new Uint32Array(chipsBuf) : chipsBuf.byteLength === meta.count * 2 ? new Uint16Array(chipsBuf) : null,
    chipBit: Object.fromEntries((meta.chipIds || []).map((id, k) => [id, 1 << k])),
  };
  for (let i = 0; i < N; i++) {
    M.group[i] = ib[i * 5];
    M.src[i] = ib[i * 5 + 1] | (ib[i * 5 + 2] << 8);
    M.notes[i] = ib[i * 5 + 3];
    M.flags[i] = ib[i * 5 + 4];
  }
  // Near-duplicate groups from the build: dupOf[i] = group number, or -1.
  M.dupOf = new Int32Array(N).fill(-1);
  dupList.forEach((g, k) => { for (const i of g) if (i < N) M.dupOf[i] = k; });
  M.groupIndex = new Map((meta.groups || []).map((g, i) => [g.id, i]));
  M.withVectors = meta.withVectors;
  pruneCaches(v);
  return M;
}

// Remove cached data files from older library versions.
async function pruneCaches(v) {
  try {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const u = new URL(req.url);
        if (u.pathname.includes('/data/') && u.searchParams.has('v') && u.searchParams.get('v') !== decodeURIComponent(v)) cache.delete(req);
      }
    }
  } catch { /* caches unavailable */ }
}

export const hasVec = (M, i) => (M.flags[i] & 1) === 1;
export const isMuseum = (M, i) => (M.flags[i] & 2) === 2;
export function indexOfId(M, id) {
  if (!M.idIndex) M.idIndex = new Map(M.ids.map((x, i) => [x, i]));
  return M.idIndex.get(id) ?? -1;
}
export function chunkOf(M, i) {
  const s = M.meta.chunkStarts;
  let lo = 0, hi = s.length - 2;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (s[m] <= i) lo = m; else hi = m - 1; }
  return lo;
}
const score = (M, i, name) => { const z = M.scores[i * M.S + M.col[name]]; return z === -128 ? NaN : z / 20; };

/* --------------------------------------------------------------- chunks */
function loadChunkDetails(M, c) {
  if (!M.details.has(c)) {
    const p = fetch(`${BASE}chunks/c${c}.json?v=${M.v}`).then((r) => { if (!r.ok) throw new Error(`chunk ${c}`); return r.json(); });
    p.catch(() => M.details.delete(c));
    M.details.set(c, p);
  }
  return M.details.get(c);
}
function loadChunkVecs(M, c) {
  if (!M.fullVecs.has(c)) {
    const p = fetch(`${BASE}chunks/c${c}.bin?v=${M.v}`).then((r) => { if (!r.ok) throw new Error(`chunk ${c}`); return r.arrayBuffer(); }).then((b) => new Int8Array(b));
    p.catch(() => M.fullVecs.delete(c));
    M.fullVecs.set(c, p);
  }
  return M.fullVecs.get(c);
}
/** Details for a list of map indexes (fetches only the chunks needed). */
export async function getDetails(M, list) {
  const chunks = [...new Set(list.map((i) => chunkOf(M, i)))];
  const loaded = new Map(await Promise.all(chunks.map(async (c) => [c, await loadChunkDetails(M, c)])));
  return list.map((i) => { const ch = loaded.get(chunkOf(M, i)); return ch.items[i - ch.start]; });
}
async function exactVectors(M, list) {
  const chunks = [...new Set(list.map((i) => chunkOf(M, i)))];
  const loaded = new Map(await Promise.all(chunks.map(async (c) => [c, await loadChunkVecs(M, c)])));
  const out = new Map();
  for (const i of list) {
    const c = chunkOf(M, i);
    const o = (i - M.meta.chunkStarts[c]) * M.D;
    const v = loaded.get(c).subarray(o, o + M.D);
    let n = 0; for (const x of v) n += x * x;
    if (n) out.set(i, { v, norm: Math.sqrt(n) });
  }
  return out;
}

/* ------------------------------------------------------------ word index */
function postings(M, tok) {
  if (M.postingsCache.has(tok)) return M.postingsCache.get(tok);
  const ti = M.vocabIndex.get(tok);
  let res = { idx: new Int32Array(0), tag: new Uint8Array(0) };
  if (ti !== undefined) {
    const b = M.postingsBytes, end = M.offsets[ti + 1];
    const idx = [], tag = [];
    let p = M.offsets[ti], prev = 0;
    while (p < end) {
      let v = 0, shift = 0, byte;
      do { byte = b[p++]; v += (byte & 127) * 2 ** shift; shift += 7; } while (byte & 128);
      prev += Math.floor(v / 2);
      idx.push(prev); tag.push(v % 2);
    }
    res = { idx: Int32Array.from(idx), tag: Uint8Array.from(tag) };
  }
  M.postingsCache.set(tok, res);
  return res;
}
const phraseKeys = (p) => { const t = tokens(p); return t.length > 1 ? [t.join(' '), t.join('')] : t; };
// level per item for any of the keys: 2 = in tags, 1 = in title/caption
function anyLevel(M, keys) {
  const lvl = new Uint8Array(M.N);
  for (const k of keys) { const { idx, tag } = postings(M, k); for (let j = 0; j < idx.length; j++) { const l = tag[j] ? 2 : 1; if (l > lvl[idx[j]]) lvl[idx[j]] = l; } }
  return lvl;
}

/* --------------------------------------------------------- query vectors */
// Query vector q (unit, 512-d) → approximate similarity for every item, z-scored.
function approxZ(M, q) {
  const { K, D, N, P, vec, mu } = M;
  const pq = new Float32Array(K);
  for (let j = 0; j < K; j++) { let s = 0; for (let k = 0; k < D; k++) s += P[j * D + k] * q[k]; pq[j] = s; }
  const a = new Float32Array(N).fill(NaN);
  let n = 0, m = 0, m2 = 0;
  for (let i = 0; i < N; i++) {
    if (!hasVec(M, i)) continue;
    let s = 0; const o = i * K;
    for (let j = 0; j < K; j++) s += pq[j] * vec[o + j];
    s /= M.meta.yScale;
    a[i] = s; n++; const d = s - m; m += d / n; m2 += d * (s - m);
  }
  const sd = Math.sqrt(m2 / Math.max(1, n - 1)) || 1;
  let dq = 0; for (let k = 0; k < D; k++) dq += q[k] * mu[k];
  const z = a.map((x) => (x - m) / sd);
  return { q, z, mean: m, sd, dq };
}
// Replace approximate z for the given items with exact values.
async function refine(M, Q, list) {
  const ex = await exactVectors(M, list);
  for (const [i, { v, norm }] of ex) {
    let s = 0; for (let k = 0; k < M.D; k++) s += Q.q[k] * v[k];
    Q.z[i] = (s / norm - Q.dq - Q.mean) / Q.sd;
  }
}

export async function textQuery(M, text, onProgress) {
  const key = text.trim().toLowerCase();
  if (M.queryCache.has(key)) return M.queryCache.get(key);
  const embed = await loadTextModel(onProgress);
  const q = await embed((M.meta.template || 'a photo of {q}').replace('{q}', key));
  const Q = approxZ(M, q);
  Q.exact = new Set();
  M.queryCache.set(key, Q);
  return Q;
}
/** A query from any unit 512-d vector (used for tests and image-to-image search). */
export function vectorQuery(M, q) { const Q = approxZ(M, q); Q.exact = new Set(); return Q; }
export const cachedTextQuery = (M, text) => M.queryCache.get(text.trim().toLowerCase()) || null;

/* ---------------------------------------------------------------- search */
const RECHECK = 150;

function prep(M, state) {
  const words = [...new Set(tokens(state.text))];
  const chips = AESTHETICS.filter((a) => state.aesthetics.includes(a.id));
  const fw = formWeights(state.form);
  const formOn = state.form !== null && state.form !== undefined;
  // keyword evidence
  const cover = new Uint8Array(M.N), kscore = new Float32Array(M.N), kchips = new Uint8Array(M.N);
  for (const w of words) { const { idx, tag } = postings(M, w); for (let j = 0; j < idx.length; j++) { const i = idx[j]; cover[i]++; kscore[i] += tag[j] ? 3 : 1.5; } }
  for (const c of chips) { const lvl = anyLevel(M, [...new Set(c.syn.flatMap(phraseKeys))]); for (let i = 0; i < M.N; i++) if (lvl[i]) { kchips[i]++; kscore[i] += lvl[i] === 2 ? 2.5 : 1.2; } }
  let kform = null;
  if (formOn) {
    kform = new Float32Array(M.N);
    for (const k of ['soft', 'primitive', 'angular']) if (fw[k] > 0.05) { const lvl = anyLevel(M, [...new Set(FORM_SETS[k].flatMap(phraseKeys))]); for (let i = 0; i < M.N; i++) if (lvl[i]) kform[i] += fw[k] * (lvl[i] === 2 ? 1.6 : 0.8); }
  }
  const g = state.group && state.group !== 'all' ? M.groupIndex.get(state.group) : -1;
  const chipMask = M.chipBits ? chips.reduce((m, c) => m | (M.chipBit[c.id] || 0), 0) : 0;
  return { words, chips, fw, formOn, cover, kscore, kchips, kform, g, chipMask };
}

// Visual score for one item (null = excluded). Mirrors the original searchVisual rules.
function visualScore(M, C, i, zText) {
  const has = hasVec(M, i);
  let s = 0, include = true;
  if (C.words.length) {
    const all = C.cover[i] === C.words.length;
    if (zText && has) {
      const zt = zText[i];
      include = zt > 1.1 || all || (C.cover[i] > 0 && zt > 0.3);
      s += 2 * zt + (C.cover[i] / C.words.length) * 0.9;
    } else {
      include = C.cover[i] > 0;
      s += C.kscore[i] * 0.5;
    }
  }
  if (C.chips.length && C.chipMask) {
    // Tagged in the build: an image must carry every selected chip.
    if ((M.chipBits[i] & C.chipMask) !== C.chipMask) return null;
    let sum = 0;
    for (const c of C.chips) sum += score(M, i, 'chip:' + c.id) || 0;
    s += (1.2 * sum) / C.chips.length;
  } else if (C.chips.length) {
    let min = Infinity, sum = 0;
    for (const c of C.chips) { const z = has ? score(M, i, 'chip:' + c.id) : -9; sum += z; min = Math.min(min, z); }
    const allKw = C.kchips[i] === C.chips.length;
    s += 1.5 * Math.max(min, -3) + (0.5 * sum) / C.chips.length + C.kchips[i] * 0.3;
    if (!C.words.length) include = (has && min > (C.chips.length === 1 ? 0.8 : 0.5)) || allKw;
    else include = include && (!has || min > -0.5 || allKw);
  }
  if (!include) return null;
  if (has) {
    if (C.formOn) {
      const zs = score(M, i, 'form:soft'), zp = score(M, i, 'form:primitive'), za = score(M, i, 'form:angular');
      const { fw } = C;
      if (fw.soft > 0.3 && za - zs > 0.6) return null;
      if (fw.angular > 0.3 && zs - za > 0.6) return null;
      if (fw.primitive > 0.7 && zp < -0.75) return null;
      s += 1.4 * (fw.soft * zs + fw.primitive * zp + fw.angular * za - 0.5 * (fw.soft * za + fw.angular * zs));
    }
    s += 0.6 * Math.min(0, score(M, i, 'quality'));
  } else s -= 1;
  return s + M.notes[i] / 40 * 0.05;
}

function keywordScore(M, C, i) {
  if (C.words.length && !C.cover[i]) return null;
  if (C.chipMask) { if ((M.chipBits[i] & C.chipMask) !== C.chipMask) return null; }
  else if (!C.words.length && C.chips.length && C.kchips[i] < C.chips.length) return null;
  // cover and chips dominate; then keyword score
  return C.cover[i] * 1000 + C.kchips[i] * 100 + C.kscore[i] + (C.kform ? C.kform[i] : 0) + M.notes[i] / 40 * 0.15;
}

/**
 * Rank the whole library. Returns { order: Int32Array of map indexes, mode, words }.
 * In visual mode with a text query (Q), the top results are re-checked with exact fingerprints.
 */
export async function rank(M, state, { visual, Q }) {
  const C = prep(M, state);
  const zText = visual && Q ? Q.z : null;
  const n = M.N;
  const ids = [], vals = [];
  for (let i = 0; i < n; i++) {
    if (C.g >= 0 && M.group[i] !== C.g) continue;
    const s = visual ? visualScore(M, C, i, zText) : keywordScore(M, C, i);
    if (s === null) continue;
    ids.push(i); vals.push(s);
  }
  let order = Int32Array.from(ids.keys()).sort((a, b) => vals[b] - vals[a]).map((k) => ids[k]);
  if (zText && order.length) {
    const top = Array.from(order.subarray(0, RECHECK)).filter((i) => hasVec(M, i) && !Q.exact.has(i));
    await refine(M, Q, top);
    top.forEach((i) => Q.exact.add(i));
    const head = Array.from(order.subarray(0, RECHECK)).map((i) => [i, visualScore(M, C, i, zText)]).filter(([, s]) => s !== null).sort((a, b) => b[1] - a[1]).map(([i]) => i);
    order = Int32Array.from([...head, ...order.subarray(RECHECK)]);
  }
  return { order, mode: C.words.length ? 'text' : C.chips.length ? 'chips' : 'browse', words: C.words };
}

/** Items that look like item `i` (exact fingerprint of the seed, exact re-check of the top). */
export async function lookAlike(M, i, group) {
  if (!hasVec(M, i)) return null;
  const seed = (await exactVectors(M, [i])).get(i);
  const q = Float32Array.from(seed.v, (x) => x / seed.norm);
  const Q = approxZ(M, q);
  const g = group && group !== 'all' ? M.groupIndex.get(group) : -1;
  const cand = [];
  for (let j = 0; j < M.N; j++) if (j !== i && !Number.isNaN(Q.z[j]) && (g < 0 || M.group[j] === g)) cand.push(j);
  cand.sort((a, b) => Q.z[b] - Q.z[a]);
  const top = cand.slice(0, RECHECK);
  await refine(M, Q, top);
  top.sort((a, b) => Q.z[b] - Q.z[a]);
  return Int32Array.from([...top, ...cand.slice(RECHECK, 400)]);
}
