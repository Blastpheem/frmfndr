// The curated library: loads data/index.json (built daily from Tumblr/Instagram sources)
// and ranks items locally, so searches are instant and predictable.
import { AESTHETICS, FORM_SETS, formWeights } from './vocab.js';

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

/**
 * Rank the library for the current state.
 * Returns { results, mode } where mode tells the UI how matches were made.
 */
export function search(library, { text, aesthetics, group, form }) {
  const words = [...new Set(tokens(text))];
  const chipKeys = AESTHETICS.filter((a) => aesthetics.includes(a.id)).map((a) => [...new Set(a.syn.flatMap(phraseKeys))]);
  const fw = formWeights(form);
  const formKeys = Object.fromEntries(Object.entries(FORM_SETS).map(([k, v]) => [k, [...new Set(v.flatMap(phraseKeys))]]));

  const pool = group && group !== 'all' ? library.items.filter((i) => i.g === group) : library.items;
  const scored = [];
  for (const it of pool) {
    let cover = 0, score = 0;
    for (const w of words) { const h = hit(it, w); if (h) { cover++; score += h === 2 ? 3 : 1.5; } }
    if (words.length && !cover) continue;

    let chips = 0;
    for (const keys of chipKeys) { const h = anyHit(it, keys); if (h) { chips++; score += h === 2 ? 2.5 : 1.2; } }
    if (!words.length && chipKeys.length && !chips) continue;

    let shape = 0;
    for (const k of ['soft', 'primitive', 'angular']) {
      if (fw[k] > 0.05) { const h = anyHit(it, formKeys[k]); if (h) shape += fw[k] * (h === 2 ? 1.6 : 0.8); }
    }
    score += shape;
    score += Math.log10((it.n || 0) + 1) * 0.15; // engagement as a tie-breaker
    scored.push({ it, cover, chips, score, d: it.d || 0 });
  }

  scored.sort((a, b) => b.cover - a.cover || b.chips - a.chips || b.score - a.score || b.d - a.d);
  const mode = words.length ? 'text' : chipKeys.length ? 'chips' : 'browse';
  return { results: scored.map((s) => s.it), mode, words };
}
