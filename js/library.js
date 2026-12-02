// The curated library: loads data/index.json (built daily from Tumblr/Instagram sources)
// and ranks items locally, so searches are instant and predictable.
import { AESTHETICS, FORM_SETS, formWeights } from './vocab.js';
import { itemVector } from './visual.js';

const STOP = new Set(['a', 'an', 'the', 'and', 'or', 'of', 'for', 'with', 'in', 'on', 'to', 'by', 'from', 'that', 'this', 'is', 'it', 'its', 'my', 'like', 'some', 'form', 'forms', 'design', 'designs']);

// lowercase, fold accents, light singular stemming
export function norm(word) {
  let w = word.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) w = w.slice(0, -1);
  return w;
}
export function tokens(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9À-ɏ]+/i)
    .filter((t) => t && !STOP.has(t))
    .map(norm);
}
// A phrase ("mid century", "low poly") matches as consecutive tokens; we also accept the joined form ("midcentury").
function phraseKeys(phrase) {
  const t = tokens(phrase);
  return t.length > 1 ? [t.join(' '), t.join('')] : t;
}

let lib = null;

export async function loadLibrary() {
  if (lib) return lib;
  const res = await fetch('data/index.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Library ${res.status}`);
  const data = await res.json();
  const items = (data.items || []).map(prepare);
  lib = { built: data.built, groups: data.groups || [], items, sources: new Set(items.map((i) => (i.via?.startsWith('tag:') ? i.via : i.b))).size };
  return lib;
}

function prepare(it) {
  const tagTok = new Set();
  for (const tag of it.tags || []) {
    const tt = tokens(tag);
    tt.forEach((x) => tagTok.add(x));
    if (tt.length > 1) { tagTok.add(tt.join(' ')); tagTok.add(tt.join('')); }
  }
  const txt = tokens(`${it.t} ${it.x}`);
  const txtTok = new Set(txt);
  for (let i = 0; i < txt.length - 1; i++) { txtTok.add(txt[i] + ' ' + txt[i + 1]); txtTok.add(txt[i] + txt[i + 1]); }
  return { ...it, _tag: tagTok, _txt: txtTok };
}

const hit = (it, key) => (it._tag.has(key) ? 2 : it._txt.has(key) ? 1 : 0);
const anyHit = (it, keys) => { let best = 0; for (const k of keys) { const h = hit(it, k); if (h > best) best = h; if (best === 2) break; } return best; };

function prepQuery({ text, aesthetics, form }) {
  const words = [...new Set(tokens(text))];
  const chips = AESTHETICS.filter((a) => aesthetics.includes(a.id));
  const chipKeys = chips.map((a) => [...new Set(a.syn.flatMap(phraseKeys))]);
  const fw = formWeights(form);
  const formKeys = Object.fromEntries(Object.entries(FORM_SETS).map(([k, v]) => [k, [...new Set(v.flatMap(phraseKeys))]]));
  return { words, chips, chipKeys, fw, formKeys };
}

// Keyword evidence for one item
function keyword(it, Q) {
  let cover = 0, score = 0;
  for (const w of Q.words) { const h = hit(it, w); if (h) { cover++; score += h === 2 ? 3 : 1.5; } }
  let chips = 0;
  for (const keys of Q.chipKeys) { const h = anyHit(it, keys); if (h) { chips++; score += h === 2 ? 2.5 : 1.2; } }
  let shape = 0;
  for (const k of ['soft', 'primitive', 'angular']) {
    if (Q.fw[k] > 0.05) { const h = anyHit(it, Q.formKeys[k]); if (h) shape += Q.fw[k] * (h === 2 ? 1.6 : 0.8); }
  }
  score += shape + Math.log10((it.n || 0) + 1) * 0.15;
  return { cover, chips, score };
}

const modeOf = (Q) => (Q.words.length ? 'text' : Q.chipKeys.length ? 'chips' : 'browse');
const inGroup = (group) => (it) => !group || group === 'all' || it.g === group;

/** Keyword ranking (tags + captions). */
export function search(library, state) {
  const Q = prepQuery(state);
  const ok = inGroup(state.group);
  const scored = [];
  library.items.forEach((it) => {
    if (!ok(it)) return;
    const k = keyword(it, Q);
    if (Q.words.length && !k.cover) return;
    if (!Q.words.length && Q.chipKeys.length && k.chips < Q.chipKeys.length) return;
    scored.push({ it, ...k, d: it.d || 0 });
  });
  scored.sort((a, b) => b.cover - a.cover || b.chips - a.chips || b.score - a.score || b.d - a.d);
  return { results: scored.map((s) => s.it), mode: modeOf(Q), words: Q.words, ranking: 'keyword' };
}

/**
 * Visual ranking. zText: z-scored image similarity to the typed query (null if not available yet —
 * typed words then fall back to keyword matching, while chips and the slider still rank visually).
 */
export function searchVisual(library, state, zText) {
  const V = library.visual;
  const Q = prepQuery(state);
  const ok = inGroup(state.group);
  const { fw } = Q;
  const formOn = state.form !== null && state.form !== undefined;
  const scored = [];
  library.items.forEach((it, i) => {
    if (!ok(it)) return;
    const k = keyword(it, Q);
    const hasVec = V.rows[i] >= 0;
    let s = 0;
    let include = true;

    if (Q.words.length) {
      const allWords = k.cover === Q.words.length;
      if (zText && hasVec) {
        const zt = zText[i];
        include = zt > 1.1 || allWords || (k.cover > 0 && zt > 0.3);
        s += 2 * zt + (k.cover / Q.words.length) * 0.9;
      } else {
        include = k.cover > 0;
        s += k.score * 0.5;
      }
    }
    if (Q.chips.length) {
      // All selected looks must be present: rank by the weakest one, so "glossy + soft" means both.
      let min = Infinity, sum = 0;
      for (const c of Q.chips) { const z = hasVec ? V.chip[c.id][i] : -9; sum += z; min = Math.min(min, z); }
      const allKw = k.chips === Q.chips.length;
      s += 1.5 * Math.max(min, -3) + (0.5 * sum) / Q.chips.length + k.chips * 0.3;
      if (!Q.words.length) include = (hasVec && min > (Q.chips.length === 1 ? 0.8 : 0.5)) || allKw;
      else include = include && (!hasVec || min > -0.5 || allKw);
    }
    if (!include) return;

    if (hasVec) {
      if (formOn) {
        const zs = V.form.soft[i], zp = V.form.primitive[i], za = V.form.angular[i];
        // Narrow: drop images that read clearly as the opposite shape.
        if (fw.soft > 0.3 && za - zs > 0.6) return;
        if (fw.angular > 0.3 && zs - za > 0.6) return;
        if (fw.primitive > 0.7 && zp < -0.75) return;
        const f = fw.soft * zs + fw.primitive * zp + fw.angular * za - 0.5 * (fw.soft * za + fw.angular * zs);
        s += 1.4 * f;
      }
      s += 0.6 * Math.min(0, V.quality[i]);
    } else {
      s -= 1; // no vector yet: keep but rank lower
    }
    s += Math.log10((it.n || 0) + 1) * 0.05;
    scored.push({ it, s, d: it.d || 0 });
  });
  scored.sort((a, b) => b.s - a.s || b.d - a.d);
  return { results: scored.map((x) => x.it), mode: modeOf(Q), words: Q.words, ranking: 'visual' };
}

/** Items that look like the given item (visual), or share its tags (keyword fallback). */
export function similar(library, id, group) {
  const idx = library.items.findIndex((x) => x.id === id);
  if (idx < 0) return { results: [], source: null };
  const source = library.items[idx];
  const ok = inGroup(group);
  const V = library.visual;
  const vec = V && V.rows[idx] >= 0 ? itemVector(V, idx) : null;
  if (vec) {
    const sim = V.sims(vec);
    const order = library.items.map((it, i) => [it, sim[i], i]).filter(([it, s, i]) => i !== idx && !Number.isNaN(s) && ok(it));
    order.sort((a, b) => b[1] - a[1]);
    return { results: order.slice(0, 400).map(([it]) => it), source, ranking: 'visual' };
  }
  const tags = new Set(source.tags || []);
  const order = library.items.filter((it) => it.id !== id && ok(it)).map((it) => [it, (it.tags || []).filter((t) => tags.has(t)).length]).filter(([, n]) => n > 0);
  order.sort((a, b) => b[1] - a[1]);
  return { results: order.map(([it]) => it), source, ranking: 'keyword' };
}
