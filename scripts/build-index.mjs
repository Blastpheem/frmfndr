#!/usr/bin/env node
// Builds data/index.json — the FRMFNDR library — from the curated sources in data/sources.json.
//
//   TUMBLR_API_KEY=xxx node scripts/build-index.mjs
//
// Optional Instagram (Meta Business Discovery API):
//   IG_USER_ID=<your IG business account id> IG_ACCESS_TOKEN=<long-lived token>
//
// Runs incrementally: posts already in the index are kept, only newer posts are fetched.
// Uses only Node 18+ built-ins.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { CATALOGS, modernEnough } from './catalogs.mjs';
import { readFeed } from './feeds.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = join(ROOT, 'data/sources.json');
// Library state lives outside the repo (FRMFNDR_STATE, default data/); sources.json stays in the repo.
const STATE = process.env.FRMFNDR_STATE ? join(process.cwd(), process.env.FRMFNDR_STATE) : join(ROOT, 'data');
const INDEX = join(STATE, 'index.json');

const TUMBLR_KEY = process.env.TUMBLR_API_KEY || '';
const TUMBLR_API = process.env.TUMBLR_API_BASE || 'https://api.tumblr.com/v2';
const IG_USER = process.env.IG_USER_ID || '';
const IG_TOKEN = process.env.IG_ACCESS_TOKEN || '';
const IG_API = process.env.IG_API_BASE || 'https://graph.facebook.com/v21.0';
const FULL = process.argv.includes('--full'); // ignore existing index and re-crawl

const NSFW = /\b(nsfw|18\+|porn|nude|nudity|lewd|sexy|onlyfans|hentai)\b/i;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let calls = 0;
const TUMBLR_BUDGET = +(process.env.TUMBLR_BUDGET || 850); // stay under Tumblr's 1,000 calls/hour

async function getJSON(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    calls++;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'frmfndr-index/1.0' } });
      if (res.status === 429) { await sleep(5000 * (i + 1)); continue; }
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = body?.meta?.msg || body?.error?.message || res.statusText;
        const err = new Error(`${res.status} ${msg}`);
        err.status = res.status;
        throw err;
      }
      return body;
    } catch (e) {
      if (e.status && e.status < 500) throw e;
      if (i === tries - 1) throw e;
      await sleep(1500 * (i + 1));
    }
  }
}

/* ------------------------------------------------------------- helpers */
const decode = (s) => s
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"')
  .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const stripHtml = (h = '') => decode(String(h).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const normTag = (t) => String(t).toLowerCase().replace(/^#/, '').trim();

function bestSize(sizes, target = 500) {
  if (!sizes?.length) return null;
  const sorted = [...sizes].sort((a, b) => a.width - b.width);
  return sorted.find((s) => s.width >= target) || sorted[sorted.length - 1];
}

// Images inside HTML (text posts, NPF-converted photo posts, reblog trails)
function imagesFromHtml(html = '') {
  const out = [];
  for (const m of String(html).matchAll(/<img\b[^>]*>/gi)) {
    const tag = m[0];
    const src = (tag.match(/\ssrc="([^"]+)"/) || [])[1];
    if (!src || !/media\.tumblr\.com|\.(jpe?g|png|webp|gif)/i.test(src)) continue;
    const w = +(tag.match(/data-orig-width="(\d+)"/) || [])[1] || +(tag.match(/\swidth="(\d+)"/) || [])[1] || 0;
    const h = +(tag.match(/data-orig-height="(\d+)"/) || [])[1] || +(tag.match(/\sheight="(\d+)"/) || [])[1] || 0;
    // Prefer a ~640px variant from srcset when present
    const srcset = (tag.match(/srcset="([^"]+)"/) || [])[1] || '';
    const variants = srcset.split(',').map((s) => s.trim().split(/\s+/)).filter((p) => p[0]).map(([u, d]) => ({ u, w: parseInt(d, 10) || 0 }));
    const mid = variants.sort((a, b) => a.w - b.w).find((v) => v.w >= 500);
    const big = variants[variants.length - 1];
    out.push({ thumb: mid?.u || src, full: big?.u || src, w, h });
  }
  return out;
}

function isClean(p) {
  if (p.is_nsfw) return false;
  if (p.classification && p.classification !== 'clean') return false;
  if (p.has_community_label || (p.community_labels && p.community_labels.length)) return false;
  const tags = (p.tags || []).join(' ');
  return !NSFW.test(tags) && !NSFW.test(p.summary || '');
}

/* -------------------------------------------------------------- tumblr */
function tumblrItem(p, group, via) {
  if (!isClean(p)) return null;
  let img = null;
  if (p.photos?.length) {
    const ph = p.photos[0];
    const t = bestSize(ph.alt_sizes, 500) || ph.original_size;
    img = { thumb: t.url, full: ph.original_size?.url || t.url, w: ph.original_size?.width || t.width, h: ph.original_size?.height || t.height };
  } else {
    const html = [p.body, p.caption, ...(p.trail || []).map((t) => t.content_raw || t.content)].join(' ');
    img = imagesFromHtml(html)[0] || null;
  }
  if (!img || !img.thumb) return null;
  const text = stripHtml(p.caption || p.body || (p.trail || []).map((t) => t.content_raw || t.content).join(' ') || '');
  const title = stripHtml(p.summary || '') || clip(text, 90) || '';
  return {
    id: 't:' + (p.id_string || p.id),
    s: 'tumblr',
    b: p.blog_name,
    g: group,
    via,
    img: img.thumb,
    full: img.full,
    w: img.w || 0,
    h: img.h || 0,
    t: clip(title, 120),
    x: clip(text, 260),
    tags: [...new Set((p.tags || []).map(normTag))].slice(0, 20),
    u: p.post_url || p.short_url,
    d: p.timestamp,
    n: p.note_count || 0,
  };
}

// New posts first; then, if the blog has fewer than `depth` posts in the library, keep going
// deeper into its archive (backfill) — a little more each day, within the call budget.
async function crawlBlog(blog, group, depth, known, have = 0) {
  const items = [];
  let offset = 0;
  let total = Infinity;
  let backfilled = false;
  while (offset < Math.min(Math.ceil(depth * 1.25), total) && calls < TUMBLR_BUDGET) {
    const url = `${TUMBLR_API}/blog/${encodeURIComponent(blog)}.tumblr.com/posts?api_key=${TUMBLR_KEY}&limit=20&offset=${offset}&reblog_info=false`;
    const data = await getJSON(url);
    const posts = data.response?.posts || [];
    total = data.response?.total_posts ?? total;
    if (!posts.length) break;
    let hitKnown = false;
    for (const p of posts) {
      if (known.has('t:' + (p.id_string || p.id))) { hitKnown = true; continue; }
      const it = tumblrItem(p, group, 'blog');
      if (it) items.push(it);
    }
    offset += posts.length;
    if (items.length + have >= depth) break;
    if (hitKnown && !backfilled) {
      // Caught up with new posts. Keep going into the archive only if the blog is under depth;
      // from here on, known posts are simply skipped rather than ending the crawl.
      if (have >= depth) break;
      backfilled = true;
      offset = Math.max(offset, have);
    }
    await sleep(250);
  }
  return items;
}

// Newest posts first; if the tag holds fewer than `depth` posts in the library, continue from the
// oldest one we have, a little further back each run (within the call budget).
async function crawlTag(tag, group, depth, known, have = 0, oldest = 0) {
  const items = [];
  let before = 0, backfill = false;
  for (let page = 0; page < Math.ceil(depth / 20) + 2 && items.length + have < depth && calls < TUMBLR_BUDGET; page++) {
    const url = `${TUMBLR_API}/tagged?tag=${encodeURIComponent(tag)}&api_key=${TUMBLR_KEY}&limit=20${before ? `&before=${before}` : ''}`;
    const data = await getJSON(url);
    const posts = data.response || [];
    if (!posts.length) break;
    let hitKnown = false;
    for (const p of posts) {
      if (known.has('t:' + (p.id_string || p.id))) { hitKnown = true; continue; }
      const it = tumblrItem(p, group, 'tag:' + tag);
      if (it) items.push(it);
    }
    before = posts[posts.length - 1].timestamp;
    if (hitKnown && !backfill) {
      if (!oldest || have >= depth) break;
      backfill = true;          // caught up; jump to the oldest post we already have
      before = Math.min(before, oldest);
    }
    await sleep(250);
  }
  return items;
}

/* ----------------------------------------------------------- instagram */
async function crawlInstagram(username, group) {
  const fields = `business_discovery.username(${username}){username,media.limit(60){id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,children{media_type,media_url}}}`;
  const url = `${IG_API}/${IG_USER}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(IG_TOKEN)}`;
  const data = await getJSON(url);
  const media = data.business_discovery?.media?.data || [];
  return media.map((m) => {
    let src = null;
    if (m.media_type === 'IMAGE') src = m.media_url;
    else if (m.media_type === 'CAROUSEL_ALBUM') src = (m.children?.data || []).find((c) => c.media_type === 'IMAGE')?.media_url || m.media_url;
    else if (m.media_type === 'VIDEO') src = m.thumbnail_url;
    if (!src) return null;
    const caption = m.caption || '';
    const tags = [...caption.matchAll(/#([\p{L}\p{N}_]+)/gu)].map((x) => normTag(x[1]));
    const text = caption.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim();
    if (NSFW.test(caption)) return null;
    return {
      id: 'ig:' + m.id,
      s: 'instagram',
      b: username,
      g: group,
      via: 'instagram',
      img: src,
      full: src,
      w: 0, h: 0,
      t: clip(text.split(/[.!?\n]/)[0] || text, 120),
      x: clip(text, 260),
      tags: [...new Set(tags)].slice(0, 20),
      u: m.permalink,
      d: Math.floor(new Date(m.timestamp).getTime() / 1000),
      n: m.like_count || 0,
    };
  }).filter(Boolean);
}

/* ---------------------------------------------------------------- main */
async function main() {
  const cfg = JSON.parse(await readFile(SOURCES, 'utf8'));
  let prev = { items: [] };
  if (!FULL) { try { prev = JSON.parse(await readFile(INDEX, 'utf8')); } catch { /* first run */ } }

  // Instagram media URLs expire, so Instagram items are always replaced, never kept.
  // Museum catalogs are re-searched only when their terms change or every `refreshDays`.
  const catCfg = cfg.catalogs || {};
  const catState = { ...(prev.catalogs || {}) };
  // Re-search a catalog when its terms or its connector change
  const perTermFor = (id) => catCfg[id]?.perTerm || catCfg.perTerm || 40;
  const hashFor = (id) => createHash('sha1').update(JSON.stringify([CATALOGS[id].version || 1, perTermFor(id), catCfg.minYear || 0, cfg.groups.filter((g) => g.catalogTerms?.length).map((g) => [g.id, g.catalogTerms])])).digest('hex').slice(0, 12);
  const enabledCats = Object.keys(CATALOGS).filter((id) => catCfg[id]?.enabled);
  const minYear = catCfg.minYear || 0;
  for (const c of Object.values(CATALOGS)) c.minYear = minYear;
  const recrawl = enabledCats.filter((id) => {
    const st = catState[id];
    const age = st ? (Date.now() - new Date(st.built).getTime()) / 864e5 : Infinity;
    return FULL || !st || st.hash !== hashFor(id) || age > (catCfg.refreshDays || 30);
  });

  const keep = (prev.items || []).filter((it) => it.s !== 'instagram' && !recrawl.includes(it.s) && modernEnough(it, minYear));
  const known = new Set(keep.map((it) => it.id));
  const fresh = [];
  const report = [];

  if (!TUMBLR_KEY) {
    console.warn('TUMBLR_API_KEY is not set — skipping Tumblr.');
  } else {
    for (const g of cfg.groups) {
      for (const blog of g.tumblr || []) {
        try {
          const have = keep.filter((it) => it.b === blog && it.via === 'blog').length;
          const got = await crawlBlog(blog, g.id, cfg.depth || 400, known, have);
          fresh.push(...got);
          report.push(`tumblr  ${blog.padEnd(28)} +${got.length}`);
        } catch (e) { report.push(`tumblr  ${blog.padEnd(28)} ERROR ${e.message}`); }
      }
      for (const tag of g.tags || []) {
        if (calls >= TUMBLR_BUDGET) break;
        try {
          const mine = keep.filter((it) => it.via === 'tag:' + tag);
          const oldest = mine.reduce((m, it) => Math.min(m, it.d || Infinity), Infinity);
          const got = await crawlTag(tag, g.id, cfg.tagDepth || 120, known, mine.length, Number.isFinite(oldest) ? oldest : 0);
          fresh.push(...got);
          report.push(`tag     #${tag.padEnd(27)} +${got.length}`);
        } catch (e) { report.push(`tag     #${tag.padEnd(27)} ERROR ${e.message}`); }
      }
    }
  }

  if (IG_USER && IG_TOKEN) {
    for (const g of cfg.groups) {
      for (const u of g.instagram || []) {
        try {
          const got = await crawlInstagram(u, g.id);
          fresh.push(...got);
          report.push(`insta   @${u.padEnd(27)} ${got.length}`);
        } catch (e) { report.push(`insta   @${u.padEnd(27)} ERROR ${e.message}`); }
      }
    }
  } else {
    console.log('Instagram credentials not set — skipping Instagram.');
  }

  for (const id of enabledCats) {
    if (!recrawl.includes(id)) { report.push(`museum  ${id.padEnd(28)} kept (searched ${catState[id].built.slice(0, 10)})`); continue; }
    const cat = CATALOGS[id];
    let n = 0, errors = 0;
    for (const g of cfg.groups) {
      for (const term of g.catalogTerms || []) {
        try {
          // Ask for a full page, keep only modern design, then the usual number per term.
          const got = (await cat.search(term, g.id, minYear ? 100 : perTermFor(id))).filter((it) => modernEnough(it, minYear)).slice(0, perTermFor(id));
          fresh.push(...got);
          n += got.length;
        } catch (e) {
          errors++;
          report.push(`museum  ${id.padEnd(28)} "${term}" ERROR ${e.message}`);
        }
      }
    }
    report.push(`museum  ${id.padEnd(28)} +${n}${errors ? ` (${errors} searches failed)` : ''}`);
    if (n > 0) catState[id] = { hash: hashFor(id), built: new Date().toISOString() };
  }
  for (const id of Object.keys(catState)) if (!enabledCats.includes(id)) delete catState[id];

  // Design publication feeds: the newest page every run, then (WordPress ?paged=N) a few archive
  // pages per run until the feed holds feedDepth items. Feeds without pictures fall back to each
  // article's share image, within a per-run budget of page lookups.
  const feedSlugs = new Set();
  const feedState = { ...(prev.feeds || {}) };
  let lookupBudget = +(process.env.FEED_LOOKUPS || 400);
  const feedDepth = cfg.feedDepth || 800;
  for (const g of cfg.groups) {
    for (const f of g.feeds || []) {
      feedSlugs.add('feed:' + f.id);
      const have = keep.filter((it) => it.via === 'feed:' + f.id).length;
      const st = (feedState[f.id] ||= { next: 2, done: false });
      let got = [], pages = 0;
      try {
        const r = await readFeed(f, g.id, { known, pageLookups: Math.min(25, lookupBudget) });
        lookupBudget -= r.lookups;
        got.push(...r.items); r.items.forEach((it) => known.add(it.id));
        while (f.paged !== false && !st.done && have + got.length < feedDepth && pages < (cfg.feedPagesPerRun || 6)) {
          pages++;
          try {
            const b = await readFeed(f, g.id, { page: st.next, known, pageLookups: Math.min(20, lookupBudget) });
            lookupBudget -= b.lookups;
            if (b.first && b.first === r.first) { st.done = true; st.why = 'no archive paging'; break; }
            got.push(...b.items); b.items.forEach((it) => known.add(it.id));
            st.next++;
          } catch (e) { st.done = true; st.why = e.message.slice(0, 60); break; }
          await new Promise((res) => setTimeout(res, 400));
        }
        fresh.push(...got);
        report.push(`feed    ${f.id.padEnd(28)} +${got.length}${pages ? ` (archive to page ${st.next - 1}${st.done ? ', end' : ''})` : ''}${r.items.length || !r.entries ? '' : ''}`);
      } catch (e) { report.push(`feed    ${f.id.padEnd(28)} ERROR ${e.message}`); }
    }
  }
  for (const id of Object.keys(feedState)) if (!feedSlugs.has('feed:' + id)) delete feedState[id];
  report.push(`feed    page lookups left: ${lookupBudget}`);

  // Merge, dedupe by id and by image, cap per source.
  const byId = new Map();
  for (const it of [...fresh, ...keep]) if (!byId.has(it.id)) byId.set(it.id, it);
  const seenImg = new Set();
  const perSource = new Map();
  const capFor = (it) => (it.via?.startsWith('catalog:') ? Infinity : it.via?.startsWith('feed:') ? cfg.feedDepth || 800 : it.via?.startsWith('tag:') ? cfg.tagDepth || 120 : cfg.depth || 400);
  const allowedBlogs = new Set(cfg.groups.flatMap((g) => [...(g.tumblr || []), ...(g.instagram || [])]));
  const allowedTags = new Set(cfg.groups.flatMap((g) => (g.tags || []).map((t) => 'tag:' + t)));
  const items = [...byId.values()]
    .filter((it) => (it.via?.startsWith('feed:') ? feedSlugs.has(it.via) : it.via?.startsWith('catalog:') ? enabledCats.includes(it.s) : it.via?.startsWith('tag:') ? allowedTags.has(it.via) : allowedBlogs.has(it.b)))
    .sort((a, b) => b.d - a.d)
    .filter((it) => {
      const imgKey = it.img.replace(/\/s\d+x\d+\//, '/');
      if (seenImg.has(imgKey)) return false;
      seenImg.add(imgKey);
      const key = it.via?.startsWith('tag:') || it.via?.startsWith('feed:') ? it.via : it.b;
      const n = (perSource.get(key) || 0) + 1;
      perSource.set(key, n);
      return n <= capFor(it);
    });

  const groups = cfg.groups.map(({ id, label, keywords }) => ({ id, label, keywords }));
  const out = { v: 1, built: new Date().toISOString(), count: items.length, groups, catalogs: catState, feeds: feedState, items };
  await mkdir(dirname(INDEX), { recursive: true });
  await writeFile(INDEX, JSON.stringify(out));

  console.log(report.join('\n'));
  console.log(`\n${items.length} items in library (${fresh.length} new, ${calls} API calls).`);
  if (!TUMBLR_KEY && !(IG_USER && IG_TOKEN)) process.exitCode = 1;
}

main().catch((e) => { console.error(e); process.exit(1); });
