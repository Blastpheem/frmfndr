// Optional open-web source (off by default). The main results come from the curated library (library.js).
// Returns { items, hasMore } in the card shape used by app.js.

const OV_PAGE = 20; // Openverse's limit for anonymous requests

export const openverse = {
  id: 'openverse',
  name: 'Openverse',
  async search(q, page, signal) {
    const url = new URL('https://api.openverse.org/v1/images/');
    url.searchParams.set('q', q);
    url.searchParams.set('page', page);
    url.searchParams.set('page_size', OV_PAGE);
    url.searchParams.set('mature', 'false');
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (res.status === 429) throw new Error('Openverse rate limit reached — try again in a minute.');
    if (!res.ok) throw new Error(`Openverse ${res.status}`);
    const data = await res.json();
    const items = (data.results || []).map((r) => ({
      id: 'ov:' + r.id,
      thumb: r.thumbnail || r.url,
      full: r.url,
      w: r.width || 4, h: r.height || 3,
      title: cleanTitle(r.title),
      creator: r.creator || 'Unknown',
      creatorUrl: r.creator_url || '',
      source: prettySource(r.source || r.provider) + ' via Openverse (open web)',
      page: r.foreign_landing_url || r.url,
      license: r.license ? `CC ${String(r.license).toUpperCase()} ${r.license_version || ''}`.replace('CC CC0', 'CC0').replace('CC PDM', 'Public domain').trim() : '',
      licenseUrl: r.license_url || '',
      tags: (r.tags || []).map((t) => t.name).filter(Boolean).slice(0, 10),
    }));
    return { items, hasMore: page < (data.page_count || 0) };
  },
};

function cleanTitle(t) {
  if (!t) return 'Untitled';
  t = String(t).replace(/\.(jpe?g|png|gif|webp|tiff?)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function prettySource(s) {
  if (!s) return 'Web';
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
