// Image sources. Each returns { items, hasMore } with a shared item shape:
// { id, thumb, full, w, h, title, creator, creatorUrl, source, page, license, tags[], color }

const OV_PAGE = 20; // Openverse's limit for anonymous requests

const openverse = {
  id: 'openverse',
  name: 'Openverse',
  enabled: (s) => s.openverse !== false,
  async search({ q }, page, signal) {
    const url = new URL('https://api.openverse.org/v1/images/');
    url.searchParams.set('q', q);
    url.searchParams.set('page', page);
    url.searchParams.set('page_size', OV_PAGE);
    url.searchParams.set('mature', 'false');
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
    if (res.status === 429) throw new Error('Openverse rate limit reached — try again in a minute, or add an Unsplash/Pexels key.');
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
      source: prettySource(r.source || r.provider) + ' via Openverse',
      page: r.foreign_landing_url || r.url,
      license: r.license ? `CC ${String(r.license).toUpperCase()} ${r.license_version || ''}`.replace('CC CC0', 'CC0').replace('CC PDM', 'Public domain').trim() : '',
      licenseUrl: r.license_url || '',
      tags: (r.tags || []).map((t) => t.name).filter(Boolean).slice(0, 10),
    }));
    return { items, hasMore: page < (data.page_count || 0) };
  },
};

const unsplash = {
  id: 'unsplash',
  name: 'Unsplash',
  enabled: (s) => !!s.unsplash,
  async search({ long }, page, signal, s) {
    const url = new URL('https://api.unsplash.com/search/photos');
    url.searchParams.set('query', long);
    url.searchParams.set('page', page);
    url.searchParams.set('per_page', 24);
    url.searchParams.set('content_filter', 'high');
    const res = await fetch(url, { signal, headers: { Authorization: `Client-ID ${s.unsplash}`, 'Accept-Version': 'v1' } });
    if (res.status === 401) throw new Error('Unsplash key was rejected — check it in settings.');
    if (!res.ok) throw new Error(`Unsplash ${res.status}`);
    const data = await res.json();
    const items = (data.results || []).map((r) => ({
      id: 'us:' + r.id,
      thumb: r.urls.small,
      full: r.urls.regular,
      w: r.width, h: r.height,
      title: cleanTitle(r.alt_description || r.description || 'Untitled'),
      creator: r.user?.name || 'Unknown',
      creatorUrl: r.user?.links?.html ? r.user.links.html + '?utm_source=frmfndr&utm_medium=referral' : '',
      source: 'Unsplash',
      page: r.links.html + '?utm_source=frmfndr&utm_medium=referral',
      license: 'Unsplash License',
      licenseUrl: 'https://unsplash.com/license',
      tags: (r.tags || []).map((t) => t.title).filter(Boolean).slice(0, 10),
      color: r.color,
    }));
    return { items, hasMore: page < (data.total_pages || 0) };
  },
};

const pexels = {
  id: 'pexels',
  name: 'Pexels',
  enabled: (s) => !!s.pexels,
  async search({ long }, page, signal, s) {
    const url = new URL('https://api.pexels.com/v1/search');
    url.searchParams.set('query', long);
    url.searchParams.set('page', page);
    url.searchParams.set('per_page', 24);
    const res = await fetch(url, { signal, headers: { Authorization: s.pexels } });
    if (res.status === 401 || res.status === 403) throw new Error('Pexels key was rejected — check it in settings.');
    if (!res.ok) throw new Error(`Pexels ${res.status}`);
    const data = await res.json();
    const items = (data.photos || []).map((r) => ({
      id: 'px:' + r.id,
      thumb: r.src.medium,
      full: r.src.large2x || r.src.large,
      w: r.width, h: r.height,
      title: cleanTitle(r.alt || 'Untitled'),
      creator: r.photographer || 'Unknown',
      creatorUrl: r.photographer_url || '',
      source: 'Pexels',
      page: r.url,
      license: 'Pexels License',
      licenseUrl: 'https://www.pexels.com/license/',
      tags: [],
      color: r.avg_color,
    }));
    return { items, hasMore: !!data.next_page };
  },
};

export const SOURCES = [openverse, unsplash, pexels];

function cleanTitle(t) {
  if (!t) return 'Untitled';
  t = String(t).replace(/\.(jpe?g|png|gif|webp|tiff?)$/i, '').replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
function prettySource(s) {
  if (!s) return 'Web';
  return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
