// Museum catalog connectors for the FRMFNDR library.
// Each connector takes a search term and returns library items:
//   { id, s, b, g, via, img, full, w, h, t, x, tags[], u, d, n, m (maker), lic (licence) }
// Only three-dimensional design objects are kept (drawings, prints, photos, textiles are skipped).

const UA = 'frmfndr-index/1.0 (https://github.com/Blastpheem/frmfndr)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const uniq = (a) => [...new Set(a.filter(Boolean).map((x) => String(x).toLowerCase().trim()))];

// Flat-art and paper types we never want in a form library
const FLAT = /\b(drawing|drawings|designs? for|study for|studies|study|mural|plates?|illustrations?|sidewall|swatch|print|prints|etching|engraving|lithograph|photograph|photo|negative|poster|book|page|textile|wallpaper|wallcovering|sample book|sketch|watercolou?r|painting|manuscript|stamp|coin|medal|ephemera|card|advert|label|pattern book|fabric|embroidery|lace)\b/i;

async function getJSON(url, opts = {}, tries = 4) {
  // Tests only: CATALOG_MOCK=http://127.0.0.1:9900 sends requests to a local mock server.
  if (process.env.CATALOG_MOCK) { const u = new URL(url); url = `${process.env.CATALOG_MOCK}/mock/${u.host}${u.pathname}${u.search}`; }
  for (let i = 0; i < tries; i++) {
    const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, Accept: 'application/json', ...(opts.headers || {}) } });
    if (res.status === 429) { await sleep(2000 * (i + 1)); continue; }
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res.json();
  }
  throw new Error('rate limited');
}

/* ------------------------------------------------ Art Institute of Chicago */
const AIC_FIELDS = 'id,title,image_id,artist_display,date_display,department_title,artwork_type_title,classification_titles,material_titles,style_titles,is_public_domain,thumbnail';
const AIC_SKIP_TYPES = /painting|print|photograph|drawing|textile|book|coin|miniature|ephemera/i;

export const aic = {
  id: 'aic',
  version: 3,
  name: 'Art Institute of Chicago',
  async search(term, group, cap) {
    const url = `https://api.artic.edu/api/v1/artworks/search?q=${encodeURIComponent(term)}&limit=100&fields=${AIC_FIELDS}`;
    const data = await getJSON(url, { headers: { 'AIC-User-Agent': UA } });
    await sleep(1100); // 60 requests/minute anonymous limit
    const out = [];
    for (const r of data.data || []) {
      if (!r.image_id) continue;
      if (AIC_SKIP_TYPES.test(r.artwork_type_title || '')) continue;
      if (FLAT.test(`${r.title} ${(r.classification_titles || []).join(' ')}`)) continue;
      const maker = (r.artist_display || '').split('\n')[0];
      const tags = uniq([...(r.classification_titles || []), ...(r.material_titles || []), ...(r.style_titles || []), r.artwork_type_title, r.department_title]);
      out.push({
        id: 'aic:' + r.id, s: 'aic', b: this.name, g: group, via: 'catalog:aic',
        img: `https://www.artic.edu/iiif/2/${r.image_id}/full/600,/0/default.jpg`,
        full: `https://www.artic.edu/iiif/2/${r.image_id}/full/843,/0/default.jpg`,
        w: r.thumbnail?.width || 0, h: r.thumbnail?.height || 0,
        t: clip([r.title, maker && `— ${maker}`, r.date_display && `(${r.date_display})`].filter(Boolean).join(' '), 120),
        x: clip([r.thumbnail?.alt_text, (r.material_titles || []).join(', ')].filter(Boolean).join('. '), 260),
        tags, u: `https://www.artic.edu/artworks/${r.id}`, d: 0, n: 0, m: maker,
        lic: r.is_public_domain ? 'Public domain (CC0) — Art Institute of Chicago' : '© rights holder — image courtesy Art Institute of Chicago',
      });
      if (out.length >= cap) break;
    }
    return out;
  },
};

/* --------------------------------------------------------------------- V&A */
const flipName = (n = '') => (/^[^,]+, [^,]+$/.test(n) ? n.split(', ').reverse().join(' ').replace(/\s*\((sir|dame)\)/i, '') : n);

export const vam = {
  id: 'vam',
  version: 3,
  name: 'V&A',
  async search(term, group, cap) {
    const url = `https://api.vam.ac.uk/v2/objects/search?q=${encodeURIComponent(term)}&images_exist=1&page_size=100${this.minYear ? `&year_made_from=${this.minYear}` : ''}&response_format=json`;
    const data = await getJSON(url);
    await sleep(400);
    const out = [];
    for (const r of data.records || []) {
      const base = r._images?._iiif_image_base_url;
      if (!base) continue;
      if (FLAT.test(`${r.objectType} ${r._primaryTitle}`) || /^design$/i.test(r.objectType || '')) continue;
      const maker = flipName(r._primaryMaker?.name);
      const title = r._primaryTitle || r.objectType || 'Object';
      out.push({
        id: 'vam:' + r.systemNumber, s: 'vam', b: this.name, g: group, via: 'catalog:vam',
        img: `${base}full/!600,600/0/default.jpg`,
        full: `${base}full/!1200,1200/0/default.jpg`,
        w: 0, h: 0, // V&A search results carry no image size; the app measures on load
        t: clip([title, maker && `— ${maker}`, r._primaryDate && `(${r._primaryDate})`].filter(Boolean).join(' '), 120),
        x: clip([r.objectType, r._primaryPlace].filter(Boolean).join(', '), 260),
        tags: uniq([r.objectType, r._primaryPlace, term]),
        u: `https://collections.vam.ac.uk/item/${r.systemNumber}/`, d: 0, n: 0, m: maker,
        lic: '© Victoria and Albert Museum, London — non-commercial use',
      });
      if (out.length >= cap) break;
    }
    return out;
  },
};

/* ----------------------------------------------------------- Cooper Hewitt */
// GraphQL. Anonymous limit: 1 request/second, 30/minute.
const strings = (x) => {
  if (x == null) return [];
  if (typeof x === 'string' || typeof x === 'number') return [String(x)];
  if (Array.isArray(x)) return x.flatMap(strings);
  if (typeof x === 'object') return ['value', 'title', 'name', 'summary'].flatMap((k) => strings(x[k]));
  return [];
};

// Departments that hold flat work (drawings, prints, textiles, wallpaper) rather than objects
const CH_FLAT_DEPTS = /drawing|print|graphic|textile|wallcovering|library|archive/i;

export const cooperhewitt = {
  id: 'cooperhewitt',
  version: 3,
  name: 'Cooper Hewitt',
  async search(term, group, cap) {
    const query = `{ object(general: ${JSON.stringify(term)}, hasImages: true, size: 100, page: 1) { id identifier title summary date classification department maker { summary } multimedia } }`;
    const data = await getJSON('https://api.cooperhewitt.org/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) });
    await sleep(2200); // stay well under 30/minute
    if (data.errors?.length) throw new Error(data.errors.map((e) => e.message).join('; ').slice(0, 200));
    const out = [];
    for (const r of data.data?.object || []) {
      const media = (r.multimedia || []).find((m) => m.type === 'image' && (m.large?.url || m.preview?.url));
      if (!media) continue;
      const classes = strings(r.classification);
      const title = strings(r.title)[0] || strings(r.summary)[0] || 'Object';
      if (FLAT.test(`${title} ${classes.join(' ')}`)) continue;
      if (CH_FLAT_DEPTS.test(strings(r.department).join(' '))) continue;
      const dims = Object.fromEntries((media.large?.measurements?.dimensions || []).map((d) => [d.dimension, d.value]));
      const ids = Object.fromEntries((r.identifier || []).map((i) => [i.type, i.value]));
      const maker = strings((r.maker || []).map((m) => m.summary))[0] || '';
      const date = strings(r.date)[0] || '';
      out.push({
        id: 'ch:' + r.id, s: 'cooperhewitt', b: this.name, g: group, via: 'catalog:cooperhewitt',
        img: media.large?.url || media.preview.url,
        full: media.large?.url || media.preview.url,
        w: dims.width || 0, h: dims.height || 0,
        t: clip([title, maker && `— ${maker}`, date && `(${date})`].filter(Boolean).join(' '), 120),
        x: clip(classes.join(', '), 260),
        tags: uniq([...classes, term]),
        u: ids['legacy collections online id'] ? `https://collection.cooperhewitt.org/objects/${ids['legacy collections online id']}/` : `https://www.cooperhewitt.org/search-collections/?q=${encodeURIComponent(title)}`,
        d: 0, n: 0, m: maker,
        lic: media.cc0 ? 'Public domain (CC0) — Cooper Hewitt, Smithsonian Design Museum' : '© rights holder — image courtesy Cooper Hewitt, Smithsonian Design Museum',
      });
      if (out.length >= cap) break;
    }
    return out;
  },
};

export const CATALOGS = { aic, vam, cooperhewitt };

/** Latest year named in a date text ("ca. 1926–27", "1950s", "20th century"); null if none. */
export function latestYear(str = '') {
  let best = -Infinity;
  for (const m of str.matchAll(/\b(1[0-9]{3}|20[0-9]{2})(?:s|\b)/g)) best = Math.max(best, +m[1]);
  for (const m of str.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)[\s-]+century/gi)) best = Math.max(best, +m[1] * 100 - 1);
  return Number.isFinite(best) ? best : null;
}
/** Date text of a catalog item: the last bracketed part of its title, e.g. "Vase — Fulper (ca. 1915)". */
export const itemDate = (it) => (it.t.match(/\(([^()]*)\)\s*…?$/) || [])[1] || '';
/**
 * Keep modern design only. Museum objects need a date at or after minYear; Commons files are dropped
 * only when their title names an earlier year.
 */
export function modernEnough(it, minYear) {
  if (!minYear || !it.via?.startsWith('catalog:')) return true;
  if (it.s === 'commons') { const y = latestYear(it.t); return y === null || y >= minYear; }
  const y = latestYear(itemDate(it));
  return y !== null && y >= minYear;
}

/* ------------------------------------------------------------------ The Met */
// No key. Search returns object IDs; each object is fetched separately (80 requests/second allowed).
// Only public-domain objects carry images, so this leans historic.
const MET_DEPTS = /american wing|european sculpture and decorative arts|modern and contemporary|asian art|islamic art|arts of africa|the cloisters/i;

export const met = {
  id: 'met',
  name: 'The Met',
  version: 1,
  async search(term, group, cap) {
    const s = await getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(term)}`);
    const ids = (s.objectIDs || []).slice(0, cap * 3);
    const out = [];
    for (let k = 0; k < ids.length && out.length < cap; k += 8) {
      const batch = await Promise.all(ids.slice(k, k + 8).map((id) => getJSON(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`).catch(() => null)));
      await sleep(150);
      for (const o of batch) {
        if (!o?.primaryImageSmall || !MET_DEPTS.test(o.department || '')) continue;
        if (FLAT.test(`${o.objectName} ${o.classification} ${o.title}`)) continue;
        const maker = o.artistDisplayName || '';
        out.push({
          id: 'met:' + o.objectID, s: 'met', b: this.name, g: group, via: 'catalog:met',
          img: o.primaryImageSmall, full: o.primaryImage || o.primaryImageSmall, w: 0, h: 0,
          t: clip([o.title || o.objectName, maker && `— ${maker}`, o.objectDate && `(${o.objectDate})`].filter(Boolean).join(' '), 120),
          x: clip([o.objectName, o.medium, o.culture].filter(Boolean).join(', '), 260),
          tags: uniq([o.objectName, o.classification, ...(o.tags || []).map((t) => t.term), term]),
          u: o.objectURL, d: 0, n: 0, m: maker,
          lic: o.isPublicDomain ? 'Public domain (CC0) — The Met' : '© rights holder — The Met',
        });
        if (out.length >= cap) break;
      }
    }
    return out;
  },
};

/* -------------------------------------------------------- Wikimedia Commons */
// No key. Searches file pages; the group's context word keeps results on design.
const COMMONS_CONTEXT = { product: 'design', cmf: 'material', auto: 'car', interiors: 'interior', computational: 'architecture' };
const stripHtml = (h = '') => String(h).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

export const commons = {
  id: 'commons',
  name: 'Wikimedia Commons',
  version: 2,
  async search(term, group, cap) {
    const ctx = COMMONS_CONTEXT[group] || 'design';
    const q = term.toLowerCase().includes(ctx) ? term : `${term} ${ctx}`;
    const u = new URL('https://commons.wikimedia.org/w/api.php');
    Object.entries({
      action: 'query', format: 'json', generator: 'search', gsrnamespace: '6', gsrsearch: `${q} filetype:bitmap`,
      gsrlimit: String(Math.min(50, cap * 2)), prop: 'imageinfo', iiprop: 'url|size|extmetadata', iiurlwidth: '500', // Wikimedia only serves standard thumbnail widths
      iiextmetadatafilter: 'Artist|LicenseShortName|ImageDescription|Categories',
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    const d = await getJSON(u.toString(), { headers: { 'Api-User-Agent': UA } });
    await sleep(300);
    const out = [];
    for (const p of Object.values(d.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0))) {
      const ii = p.imageinfo?.[0];
      if (!ii?.thumburl || (ii.width && ii.width < 400)) continue;
      const title = p.title.replace(/^File:/, '').replace(/\.[a-z0-9]+$/i, '').replace(/[_]+/g, ' ');
      if (FLAT.test(title) || /\b(map|logo|icon|diagram|chart|coat of arms|flag|seal|screenshot)\b/i.test(title)) continue;
      const md = ii.extmetadata || {};
      const maker = clip(stripHtml(md.Artist?.value), 80);
      out.push({
        id: 'commons:' + p.pageid, s: 'commons', b: this.name, g: group, via: 'catalog:commons',
        img: ii.thumburl, full: ii.thumburl, w: ii.thumbwidth || 0, h: ii.thumbheight || 0,
        t: clip(title, 120), x: clip(stripHtml(md.ImageDescription?.value), 260),
        tags: uniq([...stripHtml(md.Categories?.value).split('|').slice(0, 8), term]),
        u: ii.descriptionurl, d: 0, n: 0, m: maker,
        lic: md.LicenseShortName?.value ? `${md.LicenseShortName.value} — Wikimedia Commons` : 'See Wikimedia Commons',
      });
      if (out.length >= cap) break;
    }
    return out;
  },
};

Object.assign(CATALOGS, { met, commons });
