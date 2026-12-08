import { morphPath } from './shape.js';
import { AESTHETICS, DEFAULT_GROUPS, formZone } from './vocab.js';
import { tokens } from './library.js';
import { loadTextModel } from './visual.js';
import { loadMap, rank, lookAlike, getDetails, indexOfId, hasVec, textQuery, cachedTextQuery } from './map.js';
import { liveSearch } from './live.js';
import { settings, saved, hidden, lastState } from './store.js';
import { Masonry } from './masonry.js';
import { organic } from './organic.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  text: '',
  aesthetics: [],
  group: 'all',
  form: null, // null = any form (slider off)
  like: null,
};
let M = null; // the library map
let mapError = '';
let textModelFailed = false;
const PAGE = 40;

// Running search session
let session = null;
const gridM = new Masonry(document.querySelector('#grid'));
const savedM = new Masonry(document.querySelector('#savedGrid'));

/* ------------------------------------------------------------------ init */
function init() {
  restoreState();
  renderChips();
  bindSearch();
  bindSlider();
  bindLightbox();
  bindSettings();
  bindRouting();
  bindInstall();
  bindScroll();
  bindRanking();
  updateSavedCount();
  registerSW();
  setStatus('Loading the library…');
  showSkeletons(12);
  loadMap()
    .then((m) => { M = m; })
    .catch((e) => { mapError = e.message; console.warn(e); })
    .finally(() => { renderGroups(); renderRanking(); runSearch(); });
}

function restoreState() {
  const p = new URLSearchParams(location.search);
  if (p.has('q') || p.has('a') || p.has('c') || p.has('f')) {
    state.text = p.get('q') || '';
    state.aesthetics = (p.get('a') || '').split(',').filter((id) => AESTHETICS.some((a) => a.id === id));
    state.group = p.get('c') || 'all';
    state.form = p.has('f') && p.get('f') !== '' ? clamp(+p.get('f'), 0, 100) : null;
    state.like = p.get('like') || null;
  } else {
    const prev = lastState.get();
    if (prev) Object.assign(state, prev);
  }
  $('#q').value = state.text;
  $('#shape').value = state.form ?? 50;
}

function persistState() {
  lastState.set(state);
  const p = new URLSearchParams();
  if (state.text) p.set('q', state.text);
  if (state.aesthetics.length) p.set('a', state.aesthetics.join(','));
  if (state.group !== 'all') p.set('c', state.group);
  if (state.form !== null) p.set('f', state.form);
  if (state.like) p.set('like', state.like);
  history.replaceState(null, '', `${location.pathname}?${p}${location.hash}`);
}

/* ----------------------------------------------------------------- chips */
function renderChips() {
  const ae = $('#aestheticChips');
  ae.replaceChildren(...AESTHETICS.map((a) => {
    const b = el('button', { className: 'chip', type: 'button', textContent: a.label });
    b.setAttribute('aria-pressed', state.aesthetics.includes(a.id));
    b.onclick = () => {
      const on = !state.aesthetics.includes(a.id);
      state.aesthetics = on ? [...state.aesthetics, a.id] : state.aesthetics.filter((x) => x !== a.id);
      b.setAttribute('aria-pressed', on);
      debouncedSearch();
    };
    return b;
  }));

  renderGroups();
}

function renderGroups() {
  const groups = [{ id: 'all', label: 'All' }, ...(M?.meta.groups?.length ? M.meta.groups : DEFAULT_GROUPS)];
  if (!groups.some((g) => g.id === state.group)) state.group = 'all';
  const cx = $('#contextChips');
  cx.replaceChildren(...groups.map((c) => {
    const b = el('button', { className: 'chip', type: 'button', textContent: c.label });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', state.group === c.id);
    b.onclick = () => {
      state.group = c.id;
      $$('.chip', cx).forEach((x) => x.setAttribute('aria-checked', x === b));
      debouncedSearch(120);
    };
    return b;
  }));
}

/* ---------------------------------------------------------------- search */
function bindSearch() {
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounceT);
    state.like = null;
    state.text = $('#q').value;
    $('#q').blur();
    runSearch();
  });
}

let debounceT;
function debouncedSearch(ms = 350) {
  clearTimeout(debounceT);
  state.like = null;
  debounceT = setTimeout(() => { state.text = $('#q').value; runSearch(); }, ms);
}

async function runSearch() {
  persistState();
  session?.ctrl.abort();
  const ctrl = new AbortController();
  const s = settings.get();
  const me = (session = { ctrl, seen: new Set(), seenDup: new Set(), seenImg: new Set(), seenTitle: new Set(), purged: 0, count: 0, order: [], tail: [], shown: 0, loading: false });
  gridM.clear();
  if (!M) {
    setStatus(mapError ? `The library couldn't load (${esc(mapError)}). Check your connection and reload.` : 'Loading the library…');
    return;
  }
  showSkeletons(8);

  const groupLabel = (M.meta.groups || DEFAULT_GROUPS).find((g) => g.id === state.group)?.label;
  const chipLabels = AESTHETICS.filter((a) => state.aesthetics.includes(a.id)).map((a) => a.label);
  const where = state.group !== 'all' ? ` in <em>${esc(groupLabel || state.group)}</em>` : '';
  const chipsTxt = chipLabels.length ? ` <span class="note">· ${esc(chipLabels.join(' + '))}</span>` : '';
  const formTxt = state.form === null ? '' : ` <span class="note">· leaning ${esc(formZone(state.form).name)}</span>`;
  const sourcesTxt = ` <span class="note">· ${M.meta.sources.length} sources, ${M.N.toLocaleString()} forms, updated ${esc(timeAgo(M.meta.built))}</span>`;
  const sourceOf = (i) => M.src[i];
  let lead = '';

  try {
    const likeIdx = state.like ? indexOfId(M, state.like) : -1;
    const order = likeIdx >= 0 ? await lookAlike(M, likeIdx, state.group) : null;
    if (session !== me) return;
    if (order) {
      me.order = organic(dropHidden(Array.from(order)), { sourceOf });
      const [seed] = await getDetails(M, [likeIdx]);
      lead = `${me.order.length.toLocaleString()} forms that look like <em>${esc(clip(seed?.t || 'that image', 60))}</em>${where} <button type="button" class="linkbtn" data-clear-like>Clear</button>`;
    } else {
      state.like = null;
      const visual = useVisual();
      const hasText = tokens(state.text).length > 0;
      let Q = null, pending = false;
      if (visual && hasText && !textModelFailed) { Q = cachedTextQuery(M, state.text); pending = !Q; }
      const r = await rank(M, state, { visual, Q });
      if (session !== me) return;
      me.order = organic(dropHidden(Array.from(r.order)), { sourceOf });
      const n = me.order.length;
      const what = r.words.length ? ` for <em>${esc(state.text.trim())}</em>` : '';
      lead = n ? `${n.toLocaleString()} forms${what}${where}${chipsTxt}${formTxt}` : `No library matches${what}${where}${chipsTxt}. Try fewer words or another category.`;
      lead += ` <span class="note">· ${visual ? (Q || !hasText ? 'ranked visually' : 'words matched by keyword until visual search is ready') : 'ranked by keywords'}</span>`;
      if (pending) {
        lead += ' <span class="note" id="modelNote">· loading visual search…</span>';
        textQuery(M, state.text, (pct) => {
          const el = document.getElementById('modelNote');
          if (el && session === me) el.textContent = pct < 100 ? `· loading visual search model ${pct}% (first time only)` : '· visual search ready';
        }).then(() => {
          // Never reorder what's on screen: offer the visual ranking instead.
          const el = document.getElementById('modelNote');
          if (el && session === me) el.innerHTML = '· visual ranking ready — <button type="button" class="linkbtn" data-rerank>update results</button>';
        }).catch((e) => {
          textModelFailed = true;
          console.warn('Visual text model failed', e);
          const el = document.getElementById('modelNote');
          if (el && session === me) el.textContent = '· visual text search unavailable, using keywords';
        });
      }
    }
  } catch (e) {
    if (session !== me) return;
    console.warn(e);
    lead = `Search hit a problem (${esc(e.message)}). Try again.`;
  }
  lead += sourcesTxt;
  setStatus(lead);
  gridM.clear();
  startLive(me, s);
  loadMore();
}

// Live long-tail: results from outside the library are only ever added below.
function startLive(me, s) {
  const q = state.like ? '' : state.text.trim();
  if (!q || s.live === false) return;
  const hid = hidden.all();
  liveSearch(q, { signal: me.ctrl.signal, openWeb: !!s.openWeb, known: (id) => indexOfId(M, id) >= 0, hidden: (id) => hid.has(id) })
    .then((cards) => {
      if (session !== me || !cards.length) return;
      me.tail.push(...cards);
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = ` · +${cards.length} live results from ${[...new Set(cards.map((c) => c.liveSource))].join(', ')} below the library results`;
      $('#status').append(note);
      maybeLoadMore();
    })
    .catch((e) => { if (e.name !== 'AbortError') console.warn('live search', e); });
}

async function loadMore() {
  const me = session;
  if (!me || me.loading) return;
  const total = me.order.length + me.tail.length;
  if (me.shown >= total) return;
  me.loading = true;
  try {
    const slice = [];
    while (slice.length < PAGE && me.shown < total) {
      const k = me.shown++;
      const x = k < me.order.length ? me.order[k] : me.tail[k - me.order.length];
      // Duplicate purge: only the first (highest-ranked) copy of a picture is revealed.
      if (typeof x === 'number' && M.dupOf) {
        const g = M.dupOf[x];
        if (g >= 0) { if (me.seenDup.has(g)) { me.purged++; continue; } me.seenDup.add(g); }
      }
      slice.push(x);
    }
    const libIdx = slice.filter((x) => typeof x === 'number');
    const det = libIdx.length ? await getDetails(M, libIdx) : [];
    if (session !== me) return;
    let j = 0;
    appendItems(slice.map((x) => (typeof x === 'number' ? toCard(det[j++]) : x)));
  } catch (e) {
    if (session === me) console.warn('page load', e);
  } finally {
    if (session === me) { me.loading = false; maybeLoadMore(); }
  }
}

function maybeLoadMore() {
  // If the sentinel is already on screen after rendering, keep loading.
  requestAnimationFrame(() => {
    const r = $('#sentinel').getBoundingClientRect();
    if (r.top < innerHeight + 600 && !$('#view-search').hidden) loadMore();
  });
}

// Leave out images the person hid in this browser.
function dropHidden(order) {
  const hid = hidden.all();
  if (!hid.size) return order;
  return order.filter((i) => !hid.has(M.ids[i]));
}

function useVisual() {
  return !!M && M.withVectors > 0 && settings.get().ranking !== 'keyword';
}

function renderRanking() {
  const seg = $('#rankSeg');
  const has = !!M && M.withVectors > 0;
  seg.hidden = false;
  const mode = has && settings.get().ranking !== 'keyword' ? 'visual' : 'keyword';
  $$('button', seg).forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.rank === mode);
    if (b.dataset.rank === 'visual') {
      b.disabled = !has;
      b.title = has ? `Rank by how images look (${M.withVectors.toLocaleString()} of ${M.N.toLocaleString()} images analysed)` : 'Visual index not available yet';
    }
  });
}

function bindRanking() {
  $$('#rankSeg button').forEach((b) => {
    b.onclick = () => {
      settings.set({ ...settings.get(), ranking: b.dataset.rank });
      renderRanking();
      runSearch();
    };
  });
  $('#reshuffle').onclick = () => { runSearch(); window.scrollTo({ top: $('.results').offsetTop - 80, behavior: 'smooth' }); };
  $('#status').addEventListener('click', (e) => {
    if (e.target.closest('[data-clear-like]')) { state.like = null; runSearch(); }
    if (e.target.closest('[data-rerank]')) runSearch();
  });
  // Start fetching the text model as soon as someone heads for the search box.
  $('#q').addEventListener('focus', () => { if (useVisual() && !textModelFailed) loadTextModel().catch(() => {}); }, { once: true });
}

function clip(t, n) { return t.length > n ? t.slice(0, n - 1) + '…' : t; }

// Library item -> card
const MUSEUM_HOME = {
  aic: 'https://www.artic.edu/collection',
  vam: 'https://collections.vam.ac.uk/',
  cooperhewitt: 'https://www.cooperhewitt.org/collection/',
  met: 'https://www.metmuseum.org/art/collection',
  commons: 'https://commons.wikimedia.org/',
};

function toCard(it) {
  const base = {
    id: it.id,
    thumb: it.img,
    full: it.full || it.img,
    w: it.w || 4, h: it.h || 5, sized: !!(it.w && it.h),
    title: it.t || it.x || 'Untitled',
    page: it.u,
    licenseUrl: '',
    tags: it.tags || [],
    caption: it.x || '',
  };
  if (it.via?.startsWith('catalog:')) {
    return { ...base, museum: true, creator: it.m || it.b, creatorUrl: '', source: it.b, sourceUrl: MUSEUM_HOME[it.s] || '', license: it.lic || '© rights holder — see source record' };
  }
  if (it.via?.startsWith('feed:')) {
    return { ...base, creator: it.b, creatorUrl: '', source: it.b, sourceUrl: it.home || '', license: '© publisher — see article' };
  }
  const ig = it.s === 'instagram';
  const tag = it.via?.startsWith('tag:') ? it.via.slice(4) : '';
  return {
    ...base,
    creator: (ig ? '@' : '') + it.b,
    creatorUrl: ig ? `https://www.instagram.com/${it.b}/` : `https://www.tumblr.com/${it.b}`,
    source: (ig ? 'Instagram' : 'Tumblr') + (tag ? ` · #${tag}` : ''),
    license: '© original creator — see post',
  };
}

function timeAgo(iso) {
  if (!iso) return 'never';
  const d = (Date.now() - new Date(iso).getTime()) / 864e5;
  if (d < 1) return 'today';
  if (d < 2) return 'yesterday';
  if (d < 30) return `${Math.floor(d)} days ago`;
  return new Date(iso).toLocaleDateString();
}

/* ----------------------------------------------------------------- cards */
const tpl = $('#cardTpl');

function makeCard(item, n, { onRemove } = {}) {
  const node = tpl.content.firstElementChild.cloneNode(true);
  node.dataset.id = item.id;
  const img = $('img', node);
  const frame = $('.card__img', node);
  frame.style.aspectRatio = `${item.w} / ${item.h}`;
  if (item.color) frame.style.background = item.color;
  img.alt = item.title;
  img.src = item.thumb;
  img.onload = () => {
    img.classList.add('loaded');
    if (item.sized === false && img.naturalWidth) frame.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
  };
  img.onerror = () => {
    if (item.full && img.src !== item.full) img.src = item.full;
    else node.remove();
  };
  $('.num', node).textContent = String(n).padStart(3, '0');
  if (item.live) node.classList.add('card--live');
  $('.ttl', node).textContent = item.museum || item.live ? item.title : item.creator?.startsWith('@') || item.id.startsWith('t:') ? item.creator : item.title;
  $('.ttl', node).title = item.title;
  frame.onclick = () => openLightbox(item, n);
  const sv = $('.card__save', node);
  const sync = () => { const on = saved.has(item.id); sv.classList.toggle('on', on); sv.setAttribute('aria-label', on ? 'Remove from saved' : 'Save'); };
  sync();
  sv.onclick = (e) => {
    e.stopPropagation();
    const on = saved.toggle(item);
    sync();
    updateSavedCount();
    toast(on ? 'Saved to your board' : 'Removed from saved');
    if (!on && onRemove) onRemove(node);
  };
  return node;
}

// Keys that identify one picture across copies: Tumblr's media hash, or the file name without size suffixes.
function imageKey(url) {
  if (!url) return '';
  try {
    const u = new URL(url, location.href);
    const tm = u.hostname.endsWith('media.tumblr.com') && u.pathname.match(/^\/([0-9a-f]{16,})\//i);
    if (tm) return 'tm:' + tm[1].toLowerCase();
    const file = u.pathname.split('/').pop().toLowerCase()
      .replace(/\.(jpe?g|png|webp|gif|avif)$/, '')
      .replace(/[-_@](\d{2,4}x\d{2,4}|\d{2,4}w|scaled|large|medium|small|thumb\w*|\dx)$/g, '')
      .replace(/[-_](\d{2,4}x\d{2,4}|\d{2,4}w|scaled)$/g, '')
      .replace(/^\d{2,4}px-/, '');
    if (/^(image|img|photo|picture|untitled|default|cover|hero|main|featured|thumbnail|large|original)[-_\d]*$/.test(file)) return '';
    return file.length >= 6 ? u.hostname.replace(/^(www|cdn|static|media|images?)\d*\./, '') + '/' + file : '';
  } catch { return ''; }
}
function titleKey(t) {
  const k = String(t || '').toLowerCase().replace(/https?:\S+/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return k.length >= 24 ? k.slice(0, 80) : '';
}
function noteDuplicates(me) {
  if (session !== me || !me.purged) return;
  let el = document.getElementById('dupNote');
  if (!el) { el = document.createElement('span'); el.id = 'dupNote'; el.className = 'note'; $('#status').append(el); }
  el.textContent = ` · ${me.purged.toLocaleString()} duplicate${me.purged === 1 ? '' : 's'} hidden`;
}

function appendItems(items) {
  const me = session;
  const entries = [];
  for (const it of items) {
    const key = it.full || it.id;
    if (me.seen.has(key)) continue;
    me.seen.add(key);
    // Same picture under another address or size, or the same post reblogged with its caption.
    const ik = imageKey(it.full || it.thumb), tk = titleKey(it.title);
    if ((ik && me.seenImg.has(ik)) || (tk && me.seenTitle.has(tk))) { me.purged++; continue; }
    if (ik) me.seenImg.add(ik);
    if (tk) me.seenTitle.add(tk);
    me.count += 1;
    const card = makeCard(it, me.count);
    card.style.animationDelay = `${Math.min(entries.length, 12) * 30}ms`;
    entries.push({ node: card, ratio: it.h / it.w });
  }
  noteDuplicates(me);
  gridM.append(entries);
}

function showSkeletons(n) {
  const ratios = [1.3, .8, 1, 1.5, .75, 1.2];
  gridM.append(Array.from({ length: n }, (_, i) => {
    const c = el('div', { className: 'card skeleton' });
    const f = el('div', { className: 'card__img' });
    f.style.aspectRatio = `1 / ${ratios[i % ratios.length]}`;
    c.append(f);
    return { node: c, ratio: ratios[i % ratios.length] };
  }));
}

/* ---------------------------------------------------------------- slider */
function bindSlider() {
  const range = $('#shape');
  const any = $('#formAny');
  const render = () => {
    const off = state.form === null;
    const v = off ? 50 : state.form;
    $('#morphPath').setAttribute('d', morphPath(v));
    $('.shaper').classList.toggle('is-off', off);
    const name = off ? 'any form' : formZone(v).name;
    $('#shapeTerm').textContent = name;
    range.setAttribute('aria-valuetext', name);
    any.setAttribute('aria-pressed', off);
    const nearest = off ? -1 : v < 25 ? 0 : v > 75 ? 2 : 1;
    $$('.shaper__ticks button').forEach((t, i) => t.classList.toggle('near', i === nearest));
  };
  const fromRange = () => { state.form = +range.value; render(); };
  range.addEventListener('input', fromRange);
  range.addEventListener('change', () => debouncedSearch(150));
  $$('.shaper__ticks button').forEach((b) => {
    b.onclick = () => {
      if (+range.value === +b.dataset.snap) { fromRange(); debouncedSearch(50); }
      else animateRange(range, +b.dataset.snap, fromRange);
    };
  });
  any.onclick = () => {
    if (state.form === null) return;
    state.form = null;
    render();
    debouncedSearch(50);
  };
  render();
}

function animateRange(range, to, onStep) {
  const from = +range.value;
  if (from === to) return;
  const t0 = performance.now();
  const dur = 420;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const e = 1 - (1 - k) ** 3;
    range.value = Math.round(from + (to - from) * e);
    onStep();
    if (k < 1) requestAnimationFrame(step);
    else debouncedSearch(50);
  };
  requestAnimationFrame(step);
}

/* -------------------------------------------------------------- lightbox */
let lbItem = null;
function bindLightbox() {
  const lb = $('#lightbox');
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.closest('[data-close]')) lb.close(); });
  $('#lbSave').onclick = () => {
    const on = saved.toggle(lbItem);
    $('#lbSave').textContent = on ? 'Saved' : 'Save';
    $('#lbSave').classList.toggle('is-on', on);
    updateSavedCount();
    refreshCardSaves();
  };
  $('#lbHide').onclick = () => {
    hidden.add(lbItem.id);
    document.querySelectorAll(`.card[data-id="${CSS.escape(lbItem.id)}"]`).forEach((n) => { gridM.remove(n); savedM.remove(n); });
    gridM.relayout();
    lb.close();
    toast('Hidden. It won\'t show up again in this browser (Settings → Show hidden images to undo).');
  };
  $('#lbSimilar').onclick = () => {
    lb.close();
    const li = M ? indexOfId(M, lbItem.id) : -1;
    if (li >= 0 && hasVec(M, li)) {
      state.like = lbItem.id;
      state.text = '';
      $('#q').value = '';
    } else {
      const words = lbItem.tags.length ? lbItem.tags.slice(0, 2).join(' ') : lbItem.title.split(/\s+/).slice(0, 3).join(' ');
      $('#q').value = words;
      state.text = words;
      state.like = null;
    }
    go('search');
    window.scrollTo({ top: $('.results').offsetTop - 80, behavior: 'smooth' });
    runSearch();
  };
}

function openLightbox(item, n) {
  lbItem = item;
  const img = $('#lbImg');
  img.src = item.thumb;
  img.alt = item.title;
  if (item.full && item.full !== item.thumb) {
    const hi = new Image();
    hi.onload = () => { if (lbItem === item) img.src = item.full; };
    hi.src = item.full;
  }
  $('#lbNum').textContent = String(n).padStart(3, '0');
  $('#lbId').textContent = item.id;
  $('#lbTitle').textContent = item.title;
  $('#lbCaption').textContent = item.caption && item.caption !== item.title ? item.caption : '';
  $('#lbCreator').replaceChildren(item.creatorUrl ? el('a', { href: item.creatorUrl, target: '_blank', rel: 'noopener', textContent: item.creator }) : item.creator);
  $('#lbSource').replaceChildren(item.sourceUrl ? el('a', { href: item.sourceUrl, target: '_blank', rel: 'noopener', textContent: item.source }) : item.source);
  $('#lbOpen').textContent = item.museum ? 'Open museum record ↗' : 'Open post ↗';
  $('#lbCreatorLabel').textContent = item.museum ? 'Maker' : 'Posted by';
  $('#lbLicense').replaceChildren(item.licenseUrl ? el('a', { href: item.licenseUrl, target: '_blank', rel: 'noopener', textContent: item.license || 'See source' }) : (item.license || 'See source'));
  $('#lbOpen').href = item.page;
  const on = saved.has(item.id);
  $('#lbSave').textContent = on ? 'Saved' : 'Save';
  $('#lbSave').classList.toggle('is-on', on);
  $('#lbTags').replaceChildren(...item.tags.slice(0, 8).map((t) => {
    const b = el('button', { className: 'chip', type: 'button', textContent: t });
    b.onclick = () => { $('#q').value = t; state.text = t; state.like = null; $('#lightbox').close(); go('search'); runSearch(); };
    return b;
  }));
  $('#lightbox').showModal();
}

function refreshCardSaves() {
  // Cheap: re-render the saved view if visible, and update bookmark states on the search grid.
  if (!$('#view-saved').hidden) renderSaved();
  $$('#grid .card[data-id]').forEach((c) => {
    c.querySelector('.card__save').classList.toggle('on', saved.has(c.dataset.id));
  });
}

/* ----------------------------------------------------------------- saved */
function renderSaved() {
  const list = saved.all();
  savedM.clear();
  savedM.append(list.map((it, i) => ({
    node: makeCard(it, i + 1, { onRemove: (node) => { savedM.remove(node); savedM.relayout(); $('#savedEmpty').hidden = saved.all().length > 0; } }),
    ratio: it.h / it.w,
  })));
  $('#savedEmpty').hidden = list.length > 0;
}
function updateSavedCount() {
  const n = saved.all().length;
  $('#savedCount').textContent = n ? `(${n})` : '';
}

/* --------------------------------------------------------------- routing */
function bindRouting() {
  addEventListener('hashchange', () => go(location.hash.slice(1) || 'search', false));
  go(location.hash.slice(1) || 'search', false);
}
function go(view, push = true) {
  if (!['search', 'saved', 'about'].includes(view)) view = 'search';
  $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + view));
  $$('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === view));
  if (view === 'saved') renderSaved();
  if (push && location.hash !== '#' + view) history.replaceState(null, '', `${location.pathname}${location.search}#${view}`);
}

/* -------------------------------------------------------------- settings */
function bindSettings() {
  const dlg = $('#settings');
  const f = $('#settingsForm');
  $('#settingsBtn').onclick = () => {
    const s = settings.get();
    f.openWeb.checked = !!s.openWeb;
    f.live.checked = s.live !== false;
    const nh = hidden.all().size;
    $('#unhide').hidden = !nh;
    $('#unhide').textContent = `Show ${nh} hidden image${nh === 1 ? '' : 's'} again`;
    dlg.showModal();
  };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('#unhide').onclick = () => { hidden.clear(); $('#unhide').hidden = true; toast('Hidden images will show again'); runSearch(); };
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    settings.set({ ...settings.get(), openWeb: f.openWeb.checked, live: f.live.checked });
    toast('Settings saved');
    runSearch();
  });
}

/* --------------------------------------------------------------- install */
function bindInstall() {
  let deferred = null;
  const btn = $('#installBtn');
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; btn.hidden = false; });
  btn.onclick = async () => {
    if (!deferred) return;
    deferred.prompt();
    await deferred.userChoice;
    deferred = null;
    btn.hidden = true;
  };
  addEventListener('appinstalled', () => { btn.hidden = true; toast('FRMFNDR installed'); });
}

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

/* ---------------------------------------------------------------- scroll */
function bindScroll() {
  const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '800px 0px' });
  io.observe($('#sentinel'));
  const bar = $('.topbar');
  addEventListener('scroll', () => bar.classList.toggle('scrolled', scrollY > 8), { passive: true });
}

/* --------------------------------------------------------------- helpers */
function el(tag, props = {}) { return Object.assign(document.createElement(tag), props); }
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function setStatus(html) { $('#status').innerHTML = html; }
let toastT;
function toast(msg) {
  document.querySelector('.toast')?.remove();
  const t = el('div', { className: 'toast', textContent: msg });
  document.body.append(t);
  clearTimeout(toastT);
  toastT = setTimeout(() => t.remove(), 1800);
}

init();
