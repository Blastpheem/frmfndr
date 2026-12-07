// Live long-tail search: asks open catalogs at search time for things the library doesn't hold.
// Results are appended below the library results (never mixed into what's on screen).
// All sources here are free and need no key; each failure is silent.
// Live results can't be checked visually, so anything with a risky word in its title, caption,
// tags or Commons categories is dropped, and explicit queries skip live search altogether.
import { textRisk } from './safety.js';

const SAFE_SEARCH = '-nude -naked -nudity -erotic -sex -sexy -nsfw -lingerie -topless -porn';

const FLAT = /\b(drawing|drawings|designs? for|study|studies|mural|plates?|illustrations?|print|prints|etching|engraving|lithograph|photograph|negative|poster|book|page|textile|wallpaper|sketch|watercolou?r|painting|manuscript|stamp|coin|medal|map|diagram|chart|logo|icon|screenshot)\b/i;
const strip = (h = '') => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

async function json(url, signal, ms = 9000) {
  const t = new AbortController();
  const stop = () => t.abort();
  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, ms);
  try {
    const r = await fetch(url, { signal: t.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`${r.status}`);
    return await r.json();
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

const card = (o) => ({ live: true, sized: !!(o.w && o.h), w: o.w || 4, h: o.h || 5, tags: [], caption: '', licenseUrl: '', creatorUrl: '', ...o });

/* --------------------------------------------------------- Wikimedia Commons */
async function commons(q, signal) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({
    action: 'query', format: 'json', origin: '*', generator: 'search', gsrnamespace: '6',
    gsrsearch: `${q} filetype:bitmap ${SAFE_SEARCH}`, gsrlimit: '30', prop: 'imageinfo',
    iiprop: 'url|size|extmetadata', iiurlwidth: '500', iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription|Categories',
  }).forEach(([k, v]) => u.searchParams.set(k, v));
  const d = await json(u, signal);
  return Object.values(d.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0)).map((p) => {
    const ii = p.imageinfo?.[0];
    if (!ii?.thumburl) return null;
    const title = p.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ');
    if (FLAT.test(title)) return null;
    const md = ii.extmetadata || {};
    if (textRisk(title, strip(md.ImageDescription?.value), md.Categories?.value)) return null;
    return card({
      id: 'commons:' + p.pageid, thumb: ii.thumburl, full: ii.thumburl, w: ii.thumbwidth, h: ii.thumbheight,
      title: clip(title, 120), caption: clip(strip(md.ImageDescription?.value), 200), page: ii.descriptionurl,
      creator: clip(strip(md.Artist?.value) || 'Wikimedia Commons contributor', 80), source: 'Wikimedia Commons', sourceUrl: 'https://commons.wikimedia.org/',
      license: md.LicenseShortName?.value ? `${md.LicenseShortName.value} — Wikimedia Commons` : 'See Wikimedia Commons', liveSource: 'Wikimedia Commons',
    });
  }).filter(Boolean);
}

/* ------------------------------------------------------ Art Institute of Chicago */
async function aic(q, signal) {
  const fields = 'id,title,image_id,artist_display,date_display,artwork_type_title,classification_titles,thumbnail,is_public_domain';
  const d = await json(`https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(q)}&limit=30&fields=${fields}`, signal);
  return (d.data || []).filter((r) => r.image_id && !/painting|print|photograph|drawing|textile|book/i.test(r.artwork_type_title || '') && !FLAT.test(r.title)).map((r) => card({
    id: 'aic:' + r.id, thumb: `https://www.artic.edu/iiif/2/${r.image_id}/full/600,/0/default.jpg`, full: `https://www.artic.edu/iiif/2/${r.image_id}/full/843,/0/default.jpg`,
    w: r.thumbnail?.width, h: r.thumbnail?.height, museum: true,
    title: clip([r.title, r.date_display && `(${r.date_display})`].filter(Boolean).join(' '), 120), page: `https://www.artic.edu/artworks/${r.id}`,
    creator: (r.artist_display || '').split('\n')[0] || 'Art Institute of Chicago', source: 'Art Institute of Chicago', sourceUrl: 'https://www.artic.edu/collection',
    tags: r.classification_titles || [], license: r.is_public_domain ? 'Public domain (CC0) — Art Institute of Chicago' : '© rights holder — image courtesy Art Institute of Chicago', liveSource: 'Art Institute of Chicago',
  }));
}

/* ------------------------------------------------------------------- The Met */
async function met(q, signal) {
  const s = await json(`https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(q)}`, signal);
  const ids = (s.objectIDs || []).slice(0, 24);
  const out = [];
  for (let k = 0; k < ids.length; k += 6) {
    const batch = await Promise.all(ids.slice(k, k + 6).map((id) => json(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`, signal).catch(() => null)));
    for (const o of batch) {
      if (!o?.primaryImageSmall) continue;
      if (FLAT.test(`${o.objectName} ${o.classification} ${o.title}`)) continue;
      out.push(card({
        id: 'met:' + o.objectID, thumb: o.primaryImageSmall, full: o.primaryImage || o.primaryImageSmall, museum: true,
        title: clip([o.title || o.objectName, o.objectDate && `(${o.objectDate})`].filter(Boolean).join(' '), 120), page: o.objectURL,
        creator: o.artistDisplayName || o.culture || 'The Met', source: 'The Met', sourceUrl: 'https://www.metmuseum.org/art/collection',
        tags: [o.objectName, o.classification, o.medium].filter(Boolean).map((t) => t.toLowerCase()).slice(0, 6),
        license: o.isPublicDomain ? 'Public domain (CC0) — The Met' : '© rights holder — The Met', liveSource: 'The Met',
      }));
    }
  }
  return out;
}

/* ------------------------------------------------------- Openverse (optional) */
async function openverse(q, signal) {
  const d = await json(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&mature=false`, signal);
  return (d.results || []).map((r) => card({
    id: 'ov:' + r.id, thumb: r.thumbnail || r.url, full: r.url, w: r.width, h: r.height,
    title: clip(r.title || 'Untitled', 120), page: r.foreign_landing_url || r.url, creator: r.creator || 'Unknown',
    source: 'Openverse (open web)', license: r.license ? `CC ${String(r.license).toUpperCase()} ${r.license_version || ''}`.trim() : '', liveSource: 'the open web',
    tags: (r.tags || []).map((t) => t.name).slice(0, 8),
  }));
}

/**
 * Search the live sources in parallel. `known(id)` filters out things already in the library.
 * Returns interleaved cards (one from each source in turn) so no single source dominates.
 */
export async function liveSearch(q, { signal, openWeb = false, known = () => false, hidden = () => false } = {}) {
  if (textRisk(q)) return [];
  const sources = [commons, aic, met, ...(openWeb ? [openverse] : [])];
  const lists = await Promise.all(sources.map((f) => f(q, signal).catch(() => [])));
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
  const seen = new Set();
  const out = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) {
    for (const l of lists) {
      const c = l[i];
      if (!c || known(c.id) || hidden(c.id) || seen.has(c.thumb)) continue;
      if (textRisk(c.title, c.caption, c.tags, c.creator)) continue;
      seen.add(c.thumb);
      out.push(c);
    }
  }
  return out;
}
