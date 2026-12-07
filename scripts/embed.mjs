#!/usr/bin/env node
// Adds visual embeddings to the FRMFNDR library.
//
//   node scripts/embed.mjs            (after build-index.mjs)
//
// Writes:
//   data/vectors.bin   int8, one 512-d CLIP image embedding per library item (row order = vectors.json ids)
//   data/vectors.json  { model, dim, built, ids[] }
//   data/anchors.json  text embeddings for aesthetic chips, the form slider and the quality filter
//
// Incremental: rows for items already embedded are reused; only new images are processed.
// Vectors are unit-normalised then scaled per row to the int8 range. Cosine similarity only needs
// the direction, so the scale is not stored (the app divides by each row's norm).

import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as HF from '@huggingface/transformers';
import { fakeModels } from './fake-clip.mjs';
const { RawImage, env } = HF;
// EMBED_FAKE=1 swaps CLIP for a tiny deterministic stand-in so the pipeline can be tested offline.
const { AutoProcessor, AutoTokenizer, CLIPVisionModelWithProjection, CLIPTextModelWithProjection, AutoModelForImageClassification } = process.env.EMBED_FAKE ? fakeModels(HF) : HF;
import { AESTHETICS, FORM_VIS, QUALITY_VIS } from '../js/vocab.js';
import { SAFETY_VIS } from '../js/safety.js';
import { CLASSIFIER, clipSafety, needsCheck, strictSources, sourceKey } from './moderation.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = (f) => join(process.env.FRMFNDR_STATE ? join(process.cwd(), process.env.FRMFNDR_STATE) : join(ROOT, 'data'), f);
export const MODEL = 'Xenova/clip-vit-base-patch32';
const DIM = 512;
const BATCH = 16;
const CONCURRENCY = 12;
const MAX_NEW = +(process.env.EMBED_MAX_NEW || 12000); // safety cap per run
const TIME_BUDGET_MS = +(process.env.EMBED_TIME_BUDGET_MIN || 40) * 60_000;

env.cacheDir = process.env.MODEL_CACHE || join(ROOT, '.model-cache');
env.allowLocalModels = false;

const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);

function normalize(v) {
  let n = 0;
  for (let i = 0; i < v.length; i++) n += v[i] * v[i];
  n = Math.sqrt(n) || 1;
  return Float32Array.from(v, (x) => x / n);
}
function toInt8(v) {
  let m = 0;
  for (const x of v) m = Math.max(m, Math.abs(x));
  const s = m ? 127 / m : 0;
  return Int8Array.from(v, (x) => Math.round(x * s));
}
const mean = (vs) => normalize(vs[0].map((_, i) => vs.reduce((a, v) => a + v[i], 0) / vs.length));
const round = (v) => Array.from(v, (x) => Math.round(x * 1e4) / 1e4);

// Hosts that rate-limit bulk downloads get a small, polite lane: few requests at a time, retries on 429.
const SLOW = [{ test: /wikimedia\.org/, max: 3, gap: 120 }];
const lanes = new Map();
async function inLane(url, fn) {
  const rule = SLOW.find((r) => r.test.test(url));
  if (!rule) return fn();
  let lane = lanes.get(rule);
  if (!lane) lanes.set(rule, (lane = { active: 0, queue: [], last: 0 }));
  while (lane.active >= rule.max) await new Promise((r) => lane.queue.push(r));
  lane.active++;
  const wait = lane.last + rule.gap - Date.now();
  if (wait > 0) await sleep(wait);
  lane.last = Date.now();
  try { return await fn(); } finally { lane.active--; lane.queue.shift()?.(); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function loadImage(url) {
  for (let attempt = 0; ; attempt++) {
    try { return await inLane(url, () => fetchImage(url)); }
    catch (e) {
      if (!/HTTP 429/.test(e.message) || attempt >= 3) throw e;
      await sleep((e.retryAfter || 4) * 1000 * (attempt + 1));
    }
  }
}

async function fetchImage(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const headers = { 'User-Agent': 'frmfndr-embed/1.0 (https://github.com/Blastpheem/frmfndr)' };
    if (/artic\.edu/.test(url)) headers['AIC-User-Agent'] = 'frmfndr (https://github.com/Blastpheem/frmfndr)';
    const res = await fetch(url, { signal: ctrl.signal, headers });
    if (!res.ok) { const err = new Error(`HTTP ${res.status}`); err.retryAfter = +res.headers.get('retry-after') || 0; throw err; }
    const blob = await res.blob();
    return await RawImage.fromBlob(blob);
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

async function main() {
  const index = JSON.parse(await readFile(DATA('index.json'), 'utf8'));
  const items = index.items || [];

  // Existing vectors
  let prevIds = [], prevBuf = new Int8Array(0), prevFailed = {};
  try {
    const meta = JSON.parse(await readFile(DATA('vectors.json'), 'utf8'));
    if (meta.model === MODEL && meta.dim === DIM) {
      prevIds = meta.ids;
      const raw = await readFile(DATA('vectors.bin'));
      prevBuf = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength).slice();
      // Refused images are retried after a week (entries are "message|ISO date").
      const now = Date.now();
      // ...or straight away if the item's image address has changed since.
      const imgOf = new Map(items.map((it) => [it.id, it.img]));
      prevFailed = Object.fromEntries(Object.entries(meta.failed || {}).filter(([id, v]) => {
        const [msg, when, img] = String(v).split('|');
        if (!/HTTP (40[34]|410)/.test(msg)) return false; // temporary refusals (e.g. 429) are retried
        const at = Date.parse(when || '');
        return at && now - at < 7 * 864e5 && img === imgOf.get(id); // entries without an address are retried
      }));
    }
  } catch { /* first run */ }
  const prevRow = new Map(prevIds.map((id, r) => [id, r]));

  // Text anchors (cheap, always recomputed)
  log('Loading text model…');
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL);
  const textModel = await CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: 'q8' });
  async function embedTexts(texts) {
    const t = tokenizer(texts, { padding: true, truncation: true });
    const { text_embeds } = await textModel(t);
    return texts.map((_, i) => normalize(text_embeds.data.slice(i * DIM, (i + 1) * DIM)));
  }
  const anchors = { model: MODEL, dtype: 'q8', template: 'a photo of {q}', chips: {}, form: {}, good: [], junk: [] };
  anchors.chipVis = {};
  for (const a of AESTHETICS) {
    const pos = await embedTexts(a.vis);
    anchors.chips[a.id] = round(mean(pos));
    anchors.chipVis[a.id] = { pos: pos.map(round), neg: a.neg?.length ? (await embedTexts(a.neg)).map(round) : [] };
  }
  for (const [k, prompts] of Object.entries(FORM_VIS)) anchors.form[k] = round(mean(await embedTexts(prompts)));
  anchors.good = (await embedTexts(QUALITY_VIS.good)).map(round);
  anchors.junk = (await embedTexts(QUALITY_VIS.junk)).map(round);
  anchors.safety = {
    sexual: (await embedTexts(SAFETY_VIS.sexual)).map(round),
    graphic: (await embedTexts(SAFETY_VIS.graphic)).map(round),
    safe: (await embedTexts(SAFETY_VIS.safe)).map(round),
  };
  await writeFile(DATA('anchors.json'), JSON.stringify(anchors));
  log(`Anchors: ${AESTHETICS.length} chips, 3 form, ${anchors.good.length} good, ${anchors.junk.length} junk.`);

  // Image vectors
  const todo = items.filter((it) => !prevRow.has(it.id) && !prevFailed[it.id]).slice(0, MAX_NEW);
  log(`${items.length} items, ${items.length - todo.length} already embedded, ${todo.length} to embed.`);
  const fresh = new Map();
  const failed = { ...prevFailed };
  let transient = 0;
  const why = {}, example = {};

  if (todo.length) {
    log('Loading vision model…');
    const processor = await AutoProcessor.from_pretrained(MODEL);
    const vision = await CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: 'fp32' });
    for (let b = 0; b < todo.length; b += BATCH * 4) {
      if (Date.now() - t0 > TIME_BUDGET_MS) { log('Time budget reached — the rest will be embedded next run.'); break; }
      const chunk = todo.slice(b, b + BATCH * 4);
      const imgs = await mapLimit(chunk, CONCURRENCY, async (it) => {
        try { return await loadImage(it.img); }
        catch (e) { try { return await loadImage(it.full); } catch { if (/HTTP (40[34]|410)/.test(e.message)) { failed[it.id] = `${e.message}|${new Date().toISOString()}|${it.img}`; why[`${it.id.split(':')[0]} ${e.message}`] = (why[`${it.id.split(':')[0]} ${e.message}`] || 0) + 1; example[it.id.split(':')[0]] ??= it.img; } else transient++; return null; } }
      });
      const ok = chunk.map((it, i) => [it, imgs[i]]).filter(([, im]) => im);
      for (let s = 0; s < ok.length; s += BATCH) {
        const part = ok.slice(s, s + BATCH);
        try {
          const inputs = await processor(part.map(([, im]) => im));
          const { image_embeds } = await vision(inputs);
          part.forEach(([it], i) => fresh.set(it.id, toInt8(normalize(image_embeds.data.slice(i * DIM, (i + 1) * DIM)))));
        } catch (e) {
          // Fall back to one at a time so a single bad image doesn't sink the batch
          for (const [it, im] of part) {
            try {
              const { image_embeds } = await vision(await processor(im));
              fresh.set(it.id, toInt8(normalize(image_embeds.data.slice(0, DIM))));
            } catch (e2) { failed[it.id] = String(e2.message || e2).slice(0, 60); }
          }
        }
      }
      log(`  ${Math.min(b + chunk.length, todo.length)}/${todo.length} processed (${fresh.size} ok, ${Object.keys(failed).length - Object.keys(prevFailed).length} gone, ${transient} retry later)`);
    }
  }

  // Assemble in library order; drop rows for items no longer in the library
  const live = new Set(items.map((it) => it.id));
  const ids = [];
  const rows = [];
  for (const it of items) {
    const r = prevRow.get(it.id);
    if (r !== undefined) { ids.push(it.id); rows.push(prevBuf.subarray(r * DIM, (r + 1) * DIM)); }
    else if (fresh.has(it.id)) { ids.push(it.id); rows.push(fresh.get(it.id)); }
  }
  for (const id of Object.keys(failed)) if (!live.has(id)) delete failed[id];
  const buf = new Int8Array(ids.length * DIM);
  rows.forEach((r, i) => buf.set(r, i * DIM));
  await writeFile(DATA('vectors.bin'), Buffer.from(buf.buffer));
  await writeFile(DATA('vectors.json'), JSON.stringify({ model: MODEL, dim: DIM, built: new Date().toISOString(), count: ids.length, ids, failed }));
  if (Object.keys(why).length) log('Images refused, by source:', JSON.stringify(why), 'e.g.', JSON.stringify(example));
  log(`Done: ${ids.length}/${items.length} items have vectors (${fresh.size} new, ${Object.keys(failed).length} images could not be loaded).`);

  await moderate(items, ids, buf, anchors);
}

/* ------------------------------------------------------------- moderation */
// CLIP picks out images that look like they could be unsafe; the NSFW classifier checks those.
// Verdicts are kept in moderation.json (state) so each image is checked once.
const MOD_MAX = +(process.env.MOD_MAX || 4000);
const MOD_BUDGET_MS = +(process.env.MOD_TIME_BUDGET_MIN || 25) * 60_000;

async function moderate(items, ids, buf, anchors) {
  const t1 = Date.now();
  let state = { model: CLASSIFIER, scores: {} };
  try { const s = JSON.parse(await readFile(DATA('moderation.json'), 'utf8')); if (s.model === CLASSIFIER) state = s; } catch { /* first run */ }
  const row = new Map(ids.map((id, r) => [id, r]));
  const vecs = items.map((it) => {
    const r = row.get(it.id);
    if (r === undefined) return null;
    const v = buf.subarray(r * DIM, (r + 1) * DIM);
    let n = 0; for (const x of v) n += x * x; n = Math.sqrt(n) || 1;
    return Float32Array.from(v, (x) => x / n);
  });
  const toF = (l) => l.map((a) => Float32Array.from(a));
  const z = clipSafety(items.length, (i) => vecs[i], { sexual: toF(anchors.safety.sexual), graphic: toF(anchors.safety.graphic), safe: toF(anchors.safety.safe) });
  const strict = strictSources(items, state.scores);
  if (strict.size) log(`Moderation: checking every image from ${[...strict].join(', ')} (many flagged before).`);
  const todo = items.map((it, i) => [it, i]).filter(([it, i]) => vecs[i] && state.scores[it.id] === undefined && needsCheck(it, z.sexual[i], strict.has(sourceKey(it))))
    .sort((a, b) => z.sexual[b[1]] - z.sexual[a[1]]).slice(0, MOD_MAX);
  log(`Moderation: ${todo.length} images to check with the NSFW classifier (${Object.keys(state.scores).length} checked before).`);
  if (todo.length) {
    const processor = await AutoProcessor.from_pretrained(CLASSIFIER);
    const model = await AutoModelForImageClassification.from_pretrained(CLASSIFIER, { dtype: 'fp32' });
    const labels = model.config?.id2label || { 0: 'nsfw', 1: 'sfw' };
    const nsfwIdx = +Object.keys(labels).find((k) => /nsfw/i.test(labels[k]));
    let done = 0, flagged = 0;
    for (let b = 0; b < todo.length; b += 32) {
      if (Date.now() - t1 > MOD_BUDGET_MS) { log('Moderation time budget reached — the rest are checked next run (kept out until then if CLIP finds them suspicious).'); break; }
      const chunk = todo.slice(b, b + 32);
      const imgs = await mapLimit(chunk, CONCURRENCY, async ([it]) => { try { return await loadImage(it.img); } catch { return null; } });
      for (let k = 0; k < chunk.length; k += 8) {
        const part = chunk.slice(k, k + 8).map((c, j) => [c, imgs[k + j]]).filter(([, im]) => im);
        if (!part.length) continue;
        try {
          const { logits } = await model(await processor(part.map(([, im]) => im)));
          const C = logits.dims[1];
          part.forEach(([[it]], j) => {
            const row = Array.from(logits.data.slice(j * C, (j + 1) * C));
            const mx = Math.max(...row); const ex = row.map((x) => Math.exp(x - mx)); const sum = ex.reduce((a, c) => a + c, 0);
            const p = ex[nsfwIdx] / sum;
            state.scores[it.id] = [Math.round(p * 1000) / 1000, new Date().toISOString().slice(0, 10)];
            done++; if (p >= 0.5) flagged++;
          });
        } catch (e) { log('  classifier batch failed:', e.message); }
      }
      if ((b / 32) % 10 === 0) log(`  ${Math.min(b + 32, todo.length)}/${todo.length} checked (${flagged} flagged so far)`);
    }
    log(`Moderation: checked ${done}, flagged ${flagged} as NSFW.`);
  }
  const live = new Set(items.map((it) => it.id));
  for (const id of Object.keys(state.scores)) if (!live.has(id)) delete state.scores[id];
  await writeFile(DATA('moderation.json'), JSON.stringify(state));
}

main().catch((e) => { console.error(e); process.exit(1); });
