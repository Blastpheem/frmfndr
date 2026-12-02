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
  version: 2,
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
  version: 2,
  name: 'V&A',
  async search(term, group, cap) {
    const url = `https://api.vam.ac.uk/v2/objects/search?q=${encodeURIComponent(term)}&images_exist=1&page_size=100&response_format=json`;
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
  version: 2,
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
