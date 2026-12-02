// Visual ranking: CLIP image embeddings built by the daily job (data/vectors.*),
// text anchors for chips / form slider / quality (data/anchors.json),
// and a CLIP text model loaded in the browser on demand for free-text queries.

export const MODEL = 'Xenova/clip-vit-base-patch32';
const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';

/* ------------------------------------------------------------ vectors */
export async function loadVectors(library) {
  const [metaRes, binRes, ancRes] = await Promise.all([
    fetch('data/vectors.json', { cache: 'no-cache' }),
    fetch('data/vectors.bin', { cache: 'no-cache' }),
    fetch('data/anchors.json', { cache: 'no-cache' }),
  ]);
  if (!metaRes.ok || !binRes.ok || !ancRes.ok) throw new Error('No visual index yet');
  const meta = await metaRes.json();
  const buf = new Int8Array(await binRes.arrayBuffer());
  const anchors = await ancRes.json();
  const D = meta.dim;
  if (buf.length !== meta.ids.length * D) throw new Error('Visual index is incomplete');

  const rowOf = new Map(meta.ids.map((id, r) => [id, r]));
  const n = library.items.length;
  const rows = new Int32Array(n).fill(-1);
  library.items.forEach((it, i) => { const r = rowOf.get(it.id); if (r !== undefined) rows[i] = r; });
  const norms = new Float32Array(meta.ids.length);
  for (let r = 0; r < norms.length; r++) {
    let s = 0;
    for (let k = r * D, e = k + D; k < e; k++) s += buf[k] * buf[k];
    norms[r] = Math.sqrt(s) || 1;
  }

  const V = { D, buf, rows, norms, anchors, covered: rows.filter((r) => r >= 0).length, textCache: new Map() };
  V.sims = (q) => sims(V, q);

  // Pre-compute z-scored similarity to every anchor once.
  // Chips are scored relative to the average of all chips, so each one measures what is specific to
  // that look (e.g. "glossy") rather than generic "designed object / 3D render"-ness that all share.
  const rawChips = Object.entries(anchors.chips).map(([id, v]) => [id, zscore(V.sims(Float32Array.from(v)))]);
  const avg = new Float32Array(n);
  for (const [, z] of rawChips) for (let i = 0; i < n; i++) avg[i] += z[i] / rawChips.length;
  V.chip = Object.fromEntries(rawChips.map(([id, z]) => [id, zscore(z.map((x, i) => x - avg[i]))]));
  V.form = Object.fromEntries(Object.entries(anchors.form).map(([k, v]) => [k, zscore(V.sims(Float32Array.from(v)))]));
  const maxOf = (list) => {
    const out = new Float32Array(n).fill(-1);
    for (const v of list) { const s = V.sims(Float32Array.from(v)); for (let i = 0; i < n; i++) if (s[i] > out[i]) out[i] = s[i]; }
    return out;
  };
  const good = maxOf(anchors.good), junk = maxOf(anchors.junk);
  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) q[i] = rows[i] < 0 ? NaN : good[i] - junk[i];
  V.quality = zscore(q);
  library.visual = V;
  return V;
}

// Cosine similarity of a unit query vector to every library item (NaN where an item has no vector).
function sims(V, q) {
  const { D, buf, rows, norms } = V;
  const out = new Float32Array(rows.length);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r < 0) { out[i] = NaN; continue; }
    let s = 0;
    for (let k = 0, o = r * D; k < D; k++) s += q[k] * buf[o + k];
    out[i] = s / norms[r];
  }
  return out;
}

export function zscore(a) {
  let n = 0, m = 0, m2 = 0;
  for (const x of a) if (!Number.isNaN(x)) { n++; const d = x - m; m += d / n; m2 += d * (x - m); }
  const sd = Math.sqrt(m2 / Math.max(1, n - 1)) || 1;
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Number.isNaN(a[i]) ? NaN : (a[i] - m) / sd;
  return out;
}

export function itemVector(V, i) {
  const r = V.rows[i];
  if (r < 0) return null;
  const v = new Float32Array(V.D);
  const inv = 1 / V.norms[r];
  for (let k = 0; k < V.D; k++) v[k] = V.buf[r * V.D + k] * inv;
  return v;
}

/* --------------------------------------------------------- text model */
let modelPromise = null;
let progress = 0;
export const textModelState = () => ({ loading: !!modelPromise && progress < 100, progress });

export function loadTextModel(onProgress = () => {}) {
  if (window.__FRMFNDR_EMBED_TEXT) return Promise.resolve(window.__FRMFNDR_EMBED_TEXT); // test hook
  if (modelPromise) return modelPromise;
  const files = new Map();
  const report = (e) => {
    if (e.status === 'progress' && e.total) {
      files.set(e.file, [e.loaded, e.total]);
      let l = 0, t = 0;
      for (const [a, b] of files.values()) { l += a; t += b; }
      progress = Math.min(99, Math.round((l / t) * 100));
      onProgress(progress);
    }
  };
  modelPromise = (async () => {
    const T = await import(/* @vite-ignore */ TRANSFORMERS_URL);
    T.env.allowLocalModels = false;
    const tokenizer = await T.AutoTokenizer.from_pretrained(MODEL, { progress_callback: report });
    const model = await T.CLIPTextModelWithProjection.from_pretrained(MODEL, { dtype: 'q8', progress_callback: report });
    progress = 100;
    onProgress(100);
    return async (text) => {
      const t = tokenizer([text], { padding: true, truncation: true });
      const { text_embeds } = await model(t);
      const v = Float32Array.from(text_embeds.data);
      let s = 0; for (const x of v) s += x * x; s = Math.sqrt(s) || 1;
      return v.map((x) => x / s);
    };
  })();
  modelPromise.catch(() => { modelPromise = null; progress = 0; });
  return modelPromise;
}

// z-scored similarity of every item to a free-text query (cached per query)
export async function textScores(V, text, onProgress) {
  const key = text.trim().toLowerCase();
  if (V.textCache.has(key)) return V.textCache.get(key);
  const embed = await loadTextModel(onProgress);
  const prompt = (V.anchors.template || 'a photo of {q}').replace('{q}', key);
  const z = zscore(V.sims(await embed(prompt)));
  V.textCache.set(key, z);
  return z;
}
