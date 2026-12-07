// Checks candidate design feeds from the build machine: do they answer, carry images, and page back (?paged=2)?
// Usage: node scripts/feed-probe.mjs [url ...]   (defaults to the list below)
import { readFeed } from './feeds.mjs';

const CANDIDATES = process.argv.slice(2).length ? process.argv.slice(2) : [
  'https://leibal.com/feed/', 'https://www.carbodydesign.com/feed/',
  'https://designwanted.com/feed/', 'https://www.sightunseen.com/feed/', 'https://www.yatzer.com/feed', 'https://www.yatzer.com/rss.xml',
  'https://minimalissimo.com/feed/', 'https://www.wallpaper.com/feeds/all', 'https://www.wallpaper.com/feeds.xml', 'https://www.gessato.com/feed/',
  'https://hypebeast.com/design/feed', 'https://materialdistrict.com/feed/', 'https://formtrends.com/feed/', 'https://www.yellowtrace.com.au/feed/',
  'https://www.dezeen.com/technology/feed/', 'https://www.dezeen.com/tag/product-design/feed/', 'https://www.dezeen.com/tag/materials/feed/',
  'https://www.dezeen.com/tag/furniture/feed/', 'https://www.dezeen.com/tag/lighting/feed/', 'https://www.creativeapplications.net/feed/',
  'https://design-milk.com/category/technology/feed/', 'https://design-milk.com/category/design/feed/', 'https://www.core77.com/rss', 'https://feeds.feedburner.com/core77/blog',
  'https://www.yankodesign.com/feed/', 'https://www.designboom.com/design/feed/', 'https://abduzeedo.com/rss.xml', 'https://www.notcot.org/rss',
  'https://biomimicry.org/feed/', 'https://www.archdaily.com/rss/', 'https://parametric-architecture.com/feed/', 'https://www.dexigner.com/news/rss',
  'https://www.designindaba.com/rss.xml', 'https://www.itsnicethat.com/rss/', 'https://www.stirworld.com/rss', 'https://www.designweek.co.uk/feed/',
];

for (const url of CANDIDATES) {
  const f = { id: 'probe', name: new URL(url).host, url };
  const row = [url.padEnd(52)];
  try {
    const a = await readFeed(f, 'product', { pageLookups: 4 });
    row.push(`p1 ${a.items.length}/${a.entries} with image`);
    const lacking = a.entries - a.items.length;
    try {
      const b = await readFeed(f, 'product', { page: 3, pageLookups: 2 });
      const same = b.items.length && a.items.length && b.items[0].u === a.items[0].u;
      row.push(same ? 'paged: NO (same page)' : `paged: yes (p3 ${b.items.length}/${b.entries})`);
    } catch (e) { row.push(`paged: no (${e.message.slice(0, 40)})`); }
    if (a.items[0]) row.push(`| e.g. ${a.items[0].t.slice(0, 50)} ${a.items[0].img.slice(0, 70)}`);
    if (lacking) row.push(`(${lacking} entries without image)`);
  } catch (e) { row.push(`ERROR ${e.message.slice(0, 80)}`); }
  console.log(row.join('  '));
}
