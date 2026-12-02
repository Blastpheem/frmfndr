import { morphPath } from './shape.js';
import { AESTHETICS, DEFAULT_GROUPS, formZone } from './vocab.js';
import { openverse } from './sources.js';
import { loadLibrary, search, searchVisual, similar, tokens } from './library.js';
import { loadVectors, loadTextModel, textScores } from './visual.js';
import { settings, saved, lastState } from './store.js';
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
let library = null;
let libraryError = '';
let visualError = '';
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
  loadLibrary()
    .then((l) => { library = l; })
    .catch((e) => { libraryError = e.message; })
    .finally(() => {
      renderGroups();
      runSearch();
      if (!library?.items.length) return;
      loadVectors(library)
        .then(() => { renderRanking(); if (!session || session.shown <= PAGE) runSearch(); })
        .catch((e) => { visualError = e.message; renderRanking(); });
    });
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
  const groups = [{ id: 'all', label: 'All' }, ...(library?.groups?.length ? library.groups : DEFAULT_GROUPS)];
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

function runSearch() {
  persistState();
  session?.ctrl.abort();
  const ctrl = new AbortController();
  const s = settings.get();
  const me = (session = { ctrl, seen: new Set(), count: 0, cards: [], shown: 0, loading: false, ow: null });
  gridM.clear();

  const groupLabel = (library?.groups || DEFAULT_GROUPS).find((g) => g.id === state.group)?.label;
  const chipLabels = AESTHETICS.filter((a) => state.aesthetics.includes(a.id)).map((a) => a.label);
  const where = state.group !== 'all' ? ` in <em>${esc(groupLabel || state.group)}</em>` : '';
  const chipsTxt = chipLabels.length ? ` <span class="note">· ${esc(chipLabels.join(' + '))}</span>` : '';
  const formTxt = state.form === null ? '' : ` <span class="note">· leaning ${esc(formZone(state.form).name)}</span>`;

  let lead = '';
  if (library && library.items.length && state.like) {
    const { results, source, ranking } = similar(library, state.like, state.group);
    me.cards = organic(results).map(toCard);
    const title = source ? (source.t || source.b) : 'that image';
    lead = `${me.cards.length.toLocaleString()} forms that ${ranking === 'visual' ? 'look like' : 'share tags with'} <em>${esc(clip(title, 60))}</em>${where} <button type="button" class="linkbtn" data-clear-like>Clear</button>`;
  } else if (library && library.items.length) {
    const visual = useVisual();
    const hasText = tokens(state.text).length > 0;
    let zText = null, pending = false;
    if (visual && hasText && !textModelFailed) {
      zText = library.visual.textCache.get(state.text.trim().toLowerCase()) || null;
      pending = !zText;
    }
    const { results, words, ranking } = visual ? searchVisual(library, state, zText) : search(library, state);
    me.cards = organic(results).map(toCard);
    const n = me.cards.length;
    const what = words.length ? ` for <em>${esc(state.text.trim())}</em>` : '';
    lead = n
      ? `${n.toLocaleString()} forms${what}${where}${chipsTxt}${formTxt}`
      : `No library matches${what}${where}${chipsTxt}. Try fewer words, another category${s.openWeb ? '' : ', or turn on open-web search in settings'}.`;
    lead += ` <span class="note">· ${ranking === 'visual' ? (zText || !hasText ? 'ranked visually' : 'chips and shape ranked visually, words by keyword') : 'ranked by keywords'}</span>`;
    if (pending) {
      lead += ' <span class="note" id="modelNote">· loading visual search…</span>';
      textScores(library.visual, state.text, (pct) => {
        const el = document.getElementById('modelNote');
        if (el && session === me) el.textContent = pct < 100 ? `· loading visual search model ${pct}% (first time only)` : '· ranking visually…';
      }).then(() => { if (session === me) runSearch(); })
        .catch((e) => {
          textModelFailed = true;
          console.warn('Visual text model failed', e);
          const el = document.getElementById('modelNote');
          if (el && session === me) el.textContent = '· visual text search unavailable, using keywords';
        });
    }
    lead += ` <span class="note">· ${library.sources} curated sources, updated ${esc(timeAgo(library.built))}</span>`;
  } else if (libraryError || (library && !library.items.length)) {
    lead = libraryError
      ? `The curated library couldn't load (${esc(libraryError)}).`
      : 'The curated library is empty — it fills after the first refresh. See the README for the one-time setup.';
  }

  if (s.openWeb) {
    const q = [state.text.trim(), ...AESTHETICS.filter((a) => state.aesthetics.includes(a.id)).map((a) => a.q)].filter(Boolean).join(' ').trim();
    if (q) me.ow = { q, page: 0, hasMore: true };
    if (q && !me.cards.length) lead += ' <span class="note">· showing open-web results</span>';
  }
  setStatus(lead || 'Describe a form or pick an aesthetic.');
  loadMore();
}

async function loadMore() {
  const me = session;
  if (!me || me.loading) return;
  if (me.shown < me.cards.length) {
    const next = me.cards.slice(me.shown, me.shown + PAGE);
    me.shown += next.length;
    appendItems($('#grid'), next);
    maybeLoadMore();
    return;
  }
  if (!me.ow || !me.ow.hasMore) return;
  me.loading = true;
  try {
    me.ow.page += 1;
    const r = await openverse.search(me.ow.q, me.ow.page, me.ctrl.signal);
    me.ow.hasMore = r.hasMore && r.items.length > 0;
    if (session !== me) return;
    appendItems($('#grid'), r.items);
  } catch (err) {
    if (err.name === 'AbortError') return;
    me.ow.hasMore = false;
    if (session === me) setStatus($('#status').innerHTML + ` <span class="note">· ${esc(err.message)}</span>`);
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

function useVisual() {
  return !!library?.visual && settings.get().ranking !== 'keyword';
}

function renderRanking() {
  const seg = $('#rankSeg');
  const has = !!library?.visual;
  seg.hidden = false;
  const mode = has && settings.get().ranking !== 'keyword' ? 'visual' : 'keyword';
  $$('button', seg).forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.rank === mode);
    if (b.dataset.rank === 'visual') {
      b.disabled = !has;
      b.title = has ? `Rank by how images look (${library.visual.covered.toLocaleString()} of ${library.items.length.toLocaleString()} images analysed)` : `Visual index not available yet${visualError ? ` (${visualError})` : ''}`;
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
    return { ...base, museum: true, creator: it.m || it.b, creatorUrl: '', source: it.b, sourceUrl: MUSEUM_HOME[it.s] || '', license: it.lic || '© rights holder — see museum record' };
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
  $('.ttl', node).textContent = item.museum ? item.title : item.creator?.startsWith('@') || item.id.startsWith('t:') ? item.creator : item.title;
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

function appendItems(grid, items) {
  const me = session;
  const entries = [];
  for (const it of items) {
    const key = it.full || it.id;
    if (me.seen.has(key)) continue;
    me.seen.add(key);
    me.count += 1;
    const card = makeCard(it, me.count);
    card.style.animationDelay = `${Math.min(entries.length, 12) * 30}ms`;
    entries.push({ node: card, ratio: it.h / it.w });
  }
  gridM.append(entries);
}

function showSkeletons(grid, n) {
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
  $('#lbSimilar').onclick = () => {
    lb.close();
    if (library?.items.some((x) => x.id === lbItem.id)) {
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
    dlg.showModal();
  };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    settings.set({ openWeb: f.openWeb.checked });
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
