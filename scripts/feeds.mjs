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

function firstImage(html) {
  const imgs = [...decode(html).matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  for (const im of imgs) {
    const src = (im.match(/\ssrc=["']([^"']+)["']/i) || [])[1];
    if (!src || /\.(gif|svg)(\?|$)|pixel|tracking|feedburner|gravatar|emoji|1x1/i.test(src)) continue;
    const w = +((im.match(/\swidth=["']?(\d+)/i) || [])[1] || 0);
    const h = +((im.match(/\sheight=["']?(\d+)/i) || [])[1] || 0);
    if (w && w < 200) continue;
    return { src, w, h };
  }
  return null;
}

/** Read one feed. Returns library items for `group`. */
export async function readFeed(feed, group) {
  // Tests only: CATALOG_MOCK sends requests to a local mock server.
  const url = process.env.CATALOG_MOCK ? `${process.env.CATALOG_MOCK}/mock/${new URL(feed.url).host}${new URL(feed.url).pathname}` : feed.url;
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' } });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  const xml = await res.text();
  const entries = [...xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi)].map((m) => m[0]);
  if (!entries.length) throw new Error('no items (not a feed?)');
  const slug = feed.id || hash(feed.url);
  const out = [];
  for (const e of entries) {
    const title = text(tag(e, 'title'));
    const link = decode(tag(e, 'link').trim()) || attr(e, 'link', 'href') || decode(tag(e, 'guid'));
    if (!title || !link) continue;
    const media = attr(e, 'media:content', 'url') || attr(e, 'media:thumbnail', 'url') || attr(e, 'enclosure', 'url');
    const body = tag(e, 'content:encoded') || tag(e, 'content') || tag(e, 'description') || tag(e, 'summary');
    const img = media && !/\.(mp3|mp4|m4a|pdf)(\?|$)/i.test(media) ? { src: media, w: +attr(e, 'media:content', 'width') || 0, h: +attr(e, 'media:content', 'height') || 0 } : firstImage(body);
    if (!img) continue;
    const when = Date.parse(text(tag(e, 'pubDate')) || text(tag(e, 'published')) || text(tag(e, 'updated')) || text(tag(e, 'dc:date')));
    const cats = [...e.matchAll(/<category\b[^>]*?(?:term=["']([^"']+)["'][^>]*\/>|>([\s\S]*?)<\/category>)/gi)].map((m) => text(m[1] || m[2]).toLowerCase()).filter(Boolean);
    out.push({
      id: 'feed:' + hash(link), s: 'feed', b: feed.name, g: group, via: 'feed:' + slug, home: feed.home || new URL(feed.url).origin,
      img: img.src, full: img.src, w: img.w || 0, h: img.h || 0,
      t: clip(title, 120), x: clip(text(body), 260), tags: [...new Set(cats)].slice(0, 12),
      u: link, d: Number.isFinite(when) ? Math.floor(when / 1000) : Math.floor(Date.now() / 1000), n: 0,
    });
  }
  if (!out.length) throw new Error(`${entries.length} entries but none with a usable image`);
  return out;
}
