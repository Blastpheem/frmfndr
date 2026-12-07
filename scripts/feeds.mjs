// Design publication feeds (RSS/Atom). No keys. Each run reads the latest items; the library keeps
// earlier ones, so a feed's archive grows day by day. Stores headline, image and a link back only.

const UA = 'frmfndr-index/1.0 (https://github.com/Blastpheem/frmfndr)';
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const decode = (s = '') => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&hellip;/g, '…').replace(/&[mn]dash;/g, '—');
const text = (h = '') => decode(h).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i')); return m ? m[1] : ''; };
const attr = (xml, name, a) => { const m = xml.match(new RegExp(`<${name}\\b[^>]*\\b${a}=["']([^"']+)["']`, 'i')); return m ? decode(m[1]) : ''; };
const hash = (s) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h.toString(36); };

function pickSrc(im) {
  const get = (a) => (im.match(new RegExp(`\\s${a}=["']([^"']+)["']`, 'i')) || [])[1];
  // Lazy-loading themes keep the real image in data-* attributes or srcset.
  let src = get('data-lazy-src') || get('data-src') || get('data-original') || get('src');
  const set = get('data-lazy-srcset') || get('data-srcset') || get('srcset');
  if (set) {
    const best = set.split(',').map((c) => c.trim().split(/\s+/)).map(([u, w]) => [u, parseInt(w, 10) || 0]).filter(([u]) => u)
      .sort((x, y) => Math.abs(x[1] - 800) - Math.abs(y[1] - 800))[0];
    if (best && (!src || /^data:/.test(src))) src = best[0];
  }
  return src && !/^data:/.test(src) ? src : '';
}

function firstImage(html) {
  const imgs = [...decode(html).matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  for (const im of imgs) {
    const src = pickSrc(im);
    if (!src || /\.(gif|svg)(\?|$)|pixel|tracking|feedburner|gravatar|emoji|1x1|avatar|logo/i.test(src)) continue;
    const w = +((im.match(/\swidth=["']?(\d+)/i) || [])[1] || 0);
    const h = +((im.match(/\sheight=["']?(\d+)/i) || [])[1] || 0);
    if (w && w < 200) continue;
    return { src, w, h };
  }
  return null;
}

const mockUrl = (u) => (process.env.CATALOG_MOCK ? `${process.env.CATALOG_MOCK}/mock/${new URL(u).host}${new URL(u).pathname}${new URL(u).search}` : u);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The article's own share image (og:image / twitter:image), for feeds that carry no picture. */
export async function pageImage(link) {
  const res = await fetch(mockUrl(link), { headers: { 'User-Agent': UA, Accept: 'text/html' }, redirect: 'follow' });
  if (!res.ok) return null;
  const html = (await res.text()).slice(0, 300_000);
  const meta = (k) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${k}["'][^>]*content=["']([^"']+)["']`, 'i'))
    || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${k}["']`, 'i')) || [])[1];
  const src = meta('og:image') || meta('og:image:url') || meta('twitter:image') || meta('twitter:image:src');
  if (!src || /logo|default|placeholder/i.test(src)) return null;
  return { src: decode(src), w: +meta('og:image:width') || 0, h: +meta('og:image:height') || 0 };
}

/** Feed URL for an archive page: WordPress takes ?paged=N on any feed. */
export const pageUrl = (url, page) => (page > 1 ? `${url}${url.includes('?') ? '&' : '?'}paged=${page}` : url);

/**
 * Read one page of a feed. Returns { items, entries }. Entries with no picture in the feed fall back to
 * the article's share image, for up to `pageLookups` articles.
 */
export async function readFeed(feed, group, { page = 1, known = new Set(), pageLookups = 25 } = {}) {
  const res = await fetch(mockUrl(pageUrl(feed.url, page)), { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const xml = await res.text();
  const entries = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  if (!entries.length) throw new Error('no items (not a feed?)');
  const slug = feed.id || hash(feed.url);
  const out = [];
  let lookups = 0, first = '';
  for (const e of entries) {
    const title = text(tag(e, 'title'));
    const link = decode(tag(e, 'link').trim()) || attr(e, 'link', 'href') || decode(tag(e, 'guid'));
    if (!title || !link) continue;
    first ||= link;
    const id = 'feed:' + hash(link);
    if (known.has(id)) continue;
    const media = attr(e, 'media:content', 'url') || attr(e, 'media:thumbnail', 'url') || attr(e, 'enclosure', 'url');
    const body = tag(e, 'content:encoded') || tag(e, 'content') || tag(e, 'description') || tag(e, 'summary');
    let img = media && !/\.(mp3|mp4|m4a|pdf)(\?|$)/i.test(media) ? { src: media, w: +attr(e, 'media:content', 'width') || 0, h: +attr(e, 'media:content', 'height') || 0 } : firstImage(body);
    if (!img && lookups < pageLookups) {
      lookups++;
      try { img = await pageImage(link); } catch { /* skip */ }
      await sleep(300);
    }
    if (!img) continue;
    const when = Date.parse(text(tag(e, 'pubDate')) || text(tag(e, 'published')) || text(tag(e, 'updated')) || text(tag(e, 'dc:date')));
    const cats = [...e.matchAll(/<category\b[^>]*?(?:term=["']([^"']+)["'][^>]*\/>|>([\s\S]*?)<\/category>)/gi)].map((m) => text(m[1] || m[2]).toLowerCase()).filter(Boolean);
    out.push({
      id, s: 'feed', b: feed.name, g: group, via: 'feed:' + slug, home: feed.home || new URL(feed.url).origin,
      img: img.src, full: img.src, w: img.w || 0, h: img.h || 0,
      t: clip(title, 120), x: clip(text(body), 260), tags: [...new Set(cats)].slice(0, 12),
      u: link, d: Number.isFinite(when) ? Math.floor(when / 1000) : Math.floor(Date.now() / 1000), n: 0,
    });
  }
  return { items: out, entries: entries.length, first, lookups };
}
