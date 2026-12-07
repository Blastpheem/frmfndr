// Offline stand-in for CLIP used only when EMBED_FAKE=1 (tests). Produces deterministic 512-d vectors:
// images from their pixel statistics, texts from a hash of their words.
const DIM = 512;
const hash = (s) => [...s].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
function wordVec(words) {
  const v = new Float32Array(DIM);
  for (const w of words) { const h = hash(w); for (let k = 0; k < 8; k++) v[(h >>> (k * 4)) % DIM] += (k % 2 ? -1 : 1); }
  return v;
}
export function fakeModels() {
  const wrap = (data, n) => ({ data, dims: [n, DIM] });
  return {
    AutoTokenizer: { from_pretrained: async () => (texts) => ({ texts }) },
    CLIPTextModelWithProjection: { from_pretrained: async () => async ({ texts }) => {
      const out = new Float32Array(texts.length * DIM);
      texts.forEach((t, i) => out.set(wordVec(t.toLowerCase().split(/\W+/).filter(Boolean)), i * DIM));
      return { text_embeds: wrap(out, texts.length) };
    } },
    AutoProcessor: { from_pretrained: async () => async (imgs) => ({ imgs: Array.isArray(imgs) ? imgs : [imgs] }) },
    AutoModelForImageClassification: fakeClassifier(),
    CLIPVisionModelWithProjection: { from_pretrained: async () => async ({ imgs }) => {
      const out = new Float32Array(imgs.length * DIM);
      imgs.forEach((im, i) => { const v = new Float32Array(DIM); const d = im.data; for (let k = 0; k < d.length; k += 97) v[(k + d[k]) % DIM] += d[k] / 255; out.set(v, i * DIM); });
      return { image_embeds: wrap(out, imgs.length) };
    } },
  };
}
// Fake NSFW classifier for offline tests: "unsafe" when the image's first pixel is very dark.
export function fakeClassifier() {
  return {
    from_pretrained: async () => Object.assign(async ({ imgs }) => {
      const data = new Float32Array(imgs.length * 2);
      imgs.forEach((im, i) => { const dark = im.data[0] < 60; data[i * 2] = dark ? 3 : -3; data[i * 2 + 1] = dark ? -3 : 3; });
      return { logits: { data, dims: [imgs.length, 2] } };
    }, { config: { id2label: { 0: 'nsfw', 1: 'sfw' } } }),
  };
}
