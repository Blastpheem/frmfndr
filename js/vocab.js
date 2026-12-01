// Vocabulary: how chips and the slider turn into search terms.
// `q` is what we send to keyword engines (Openverse). Keep it short — they match every word.
// `long` is a richer phrase for natural-language engines (Unsplash, Pexels).

export const AESTHETICS = [
  { id: 'solarpunk', label: 'Solarpunk', q: 'solarpunk', long: 'solarpunk green futuristic architecture plants' },
  { id: 'midcentury', label: 'Mid-Century', q: 'mid-century modern', long: 'mid-century modern design' },
  { id: 'parametric', label: 'Parametric', q: 'parametric', long: 'parametric design architecture' },
  { id: 'generative', label: 'Generative', q: 'generative', long: 'generative art form' },
  { id: 'glossy', label: 'Glossy', q: 'glossy', long: 'glossy reflective surface' },
  { id: 'techy', label: 'Techy', q: 'futuristic', long: 'futuristic tech product' },
  { id: 'soft', label: 'Soft', q: 'soft', long: 'soft rounded minimal' },
  { id: 'angular', label: 'Angular', q: 'angular', long: 'angular sharp geometric' },
  { id: 'emotive', label: 'Emotive', q: 'sculptural', long: 'emotive sculptural moody' },
  { id: 'juxtaposed', label: 'Juxtaposed', q: 'contrast', long: 'juxtaposed contrasting materials' },
  { id: 'brutalist', label: 'Brutalist', q: 'brutalist', long: 'brutalist concrete' },
  { id: 'bauhaus', label: 'Bauhaus', q: 'bauhaus', long: 'bauhaus design' },
  { id: 'biomorphic', label: 'Biomorphic', q: 'biomorphic', long: 'biomorphic organic form' },
  { id: 'translucent', label: 'Translucent', q: 'translucent', long: 'translucent frosted material' },
  { id: 'chrome', label: 'Chrome', q: 'chrome', long: 'chrome metallic liquid' },
  { id: 'minimal', label: 'Minimal', q: 'minimalist', long: 'minimalist object' },
];

export const CONTEXTS = [
  { id: 'any', label: 'Any', q: '' },
  { id: 'product', label: 'Product', q: 'product design' },
  { id: 'furniture', label: 'Furniture', q: 'furniture' },
  { id: 'architecture', label: 'Architecture', q: 'architecture' },
  { id: 'sculpture', label: 'Sculpture', q: 'sculpture' },
  { id: 'lighting', label: 'Lighting', q: 'lamp' },
  { id: 'vehicle', label: 'Vehicle', q: 'concept car' },
];

// Slider zones (0..100)
const FORM_ZONES = [
  { max: 15, q: 'organic', long: 'organic flowing curves', name: 'organic' },
  { max: 38, q: 'curved', long: 'soft curved rounded', name: 'soft curved' },
  { max: 62, q: 'geometric', long: 'simple geometric primitive shapes', name: 'geometric primitive' },
  { max: 85, q: 'faceted', long: 'faceted geometric', name: 'faceted' },
  { max: 101, q: 'angular', long: 'angular sharp edges', name: 'angular' },
];
export const formZone = (v) => FORM_ZONES.find((z) => v < z.max);

/**
 * Build an ordered list of query attempts, most specific first.
 * Each later attempt drops the weakest modifier so we can broaden when results are thin.
 */
export function buildQueries({ text, aesthetics, context, form }) {
  const t = text.trim();
  const ae = AESTHETICS.filter((a) => aesthetics.includes(a.id));
  const ctx = CONTEXTS.find((c) => c.id === context);
  const zone = formZone(form);

  const parts = {
    text: t,
    aes: ae.map((a) => a.q),
    ctx: ctx && ctx.q ? ctx.q : '',
    form: zone.q,
  };
  const longParts = [t, ...ae.map((a) => a.long), ctx?.q, zone.long].filter(Boolean);

  const join = (arr) => arr.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  const attempts = [];
  const push = (q, dropped) => {
    if (q && !attempts.some((a) => a.q === q)) attempts.push({ q, dropped });
  };
  push(join([parts.text, ...parts.aes, parts.ctx, parts.form]), []);
  push(join([parts.text, ...parts.aes, parts.ctx]), ['form']);
  push(join([parts.text, ...parts.aes.slice(0, 1), parts.ctx]), ['form', 'extra aesthetics']);
  push(join([parts.text, ...parts.aes.slice(0, 1)]), ['form', 'context']);
  push(join([parts.text || parts.aes[0] || parts.ctx, parts.form]), ['aesthetics']);
  push(join([parts.text || parts.aes[0] || parts.ctx || parts.form]), ['most filters']);

  return { attempts, long: join(longParts), zone };
}
