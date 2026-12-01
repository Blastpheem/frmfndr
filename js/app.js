import { morphPath } from './shape.js';
import { AESTHETICS, CONTEXTS, buildQueries, formZone } from './vocab.js';
import { SOURCES } from './sources.js';
import { settings, saved, lastState } from './store.js';
import { Masonry } from './masonry.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const state = {
  text: '',
  aesthetics: [],
  context: 'any',
  form: 50,
};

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
  updateSavedCount();
  registerSW();
  runSearch();
}

function restoreState() {
  const p = new URLSearchParams(location.search);
  if (p.has('q') || p.has('a') || p.has('c') || p.has('f')) {
    state.text = p.get('q') || '';
    state.aesthetics = (p.get('a') || '').split(',').filter((id) => AESTHETICS.some((a) => a.id === id));
    state.context = CONTEXTS.some((c) => c.id === p.get('c')) ? p.get('c') : 'any';
    state.form = clamp(+p.get('f') || 50, 0, 100);
  } else {
    const prev = lastState.get();
    if (prev) Object.assign(state, prev);
    else Object.assign(state, { text: '', aesthetics: ['glossy'], context: 'product', form: 50 });
  }
  $('#q').value = state.text;
  $('#shape').value = state.form;
}

function persistState() {
  lastState.set(state);
  const p = new URLSearchParams();
  if (state.text) p.set('q', state.text);
  if (state.aesthetics.length) p.set('a', state.aesthetics.join(','));
  if (state.context !== 'any') p.set('c', state.context);
  p.set('f', state.form);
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

  const cx = $('#contextChips');
  cx.replaceChildren(...CONTEXTS.map((c) => {
    const b = el('button', { className: 'chip', type: 'button', textContent: c.label });
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', state.context === c.id);
    b.onclick = () => {
      state.context = c.id;
      $$('.chip', cx).forEach((x) => x.setAttribute('aria-checked', x === b));
      debouncedSearch();
    };
    return b;
  }));
}

/* ---------------------------------------------------------------- search */
function bindSearch() {
  $('#searchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounceT);
    state.text = $('#q').value;
    $('#q').blur();
    runSearch();
  });
}

let debounceT;
function debouncedSearch(ms = 350) {
  clearTimeout(debounceT);
  debounceT = setTimeout(() => { state.text = $('#q').value; runSearch(); }, ms);
}

async function runSearch() {
  persistState();
  session?.ctrl.abort();
  const s = settings.get();
  const active = SOURCES.filter((src) => src.enabled(s));
  const grid = $('#grid');
  gridM.clear();
  if (!active.length) { setStatus('No image sources are on. Turn one on in settings.'); return; }

  const { attempts, long } = buildQueries(state);
  if (!attempts.length) { setStatus('Pick an aesthetic or describe a form to start.'); return; }

  const ctrl = new AbortController();
  const me = (session = { ctrl, seen: new Set(), count: 0, loading: true, per: [], s, long });
  showSkeletons(grid, 12);
  setStatus(`Searching for <em>${esc(attempts[0].q)}</em>…`);

  const firstPages = await Promise.all(active.map(async (src) => {
    const per = { src, page: 1, hasMore: false, query: null, dropped: [] };
    try {
      if (src.id === 'openverse') {
        const tries = s.strict ? attempts.slice(0, 1) : attempts;
        let best = null;
        for (const a of tries) {
          const r = await src.search({ q: a.q, long }, 1, ctrl.signal, s);
          if (!best || r.items.length > best.r.items.length) best = { a, r };
          if (r.items.length >= 10) break;
        }
        Object.assign(per, { query: { q: best.a.q, long }, dropped: best.a.dropped, hasMore: best.r.hasMore });
        me.per.push(per);
        return best.r.items;
      }
      const r = await src.search({ q: attempts[0].q, long }, 1, ctrl.signal, s);
      Object.assign(per, { query: { q: attempts[0].q, long }, hasMore: r.hasMore });
      me.per.push(per);
      return r.items;
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      per.error = err.message || String(err);
      me.per.push(per);
      return [];
    }
  })).catch(() => null);

  if (!firstPages || session !== me) return;
  gridM.clear();
  appendItems(grid, interleave(firstPages));
  me.loading = false;

  const ov = me.per.find((p) => p.src.id === 'openverse');
  const errs = me.per.filter((p) => p.error).map((p) => p.error);
  const srcNames = me.per.filter((p) => !p.error).map((p) => p.src.name).join(', ');
  const shown = ov?.query?.q || attempts[0].q;
  let msg = me.count
    ? `${me.count}${me.per.some((p) => p.hasMore) ? '+' : ''} forms for <em>${esc(shown)}</em> <span class="note">· ${esc(srcNames)}</span>`
    : `Nothing found for <em>${esc(attempts[0].q)}</em>. Try fewer words or a different aesthetic.`;
  if (me.count && ov && ov.dropped.length) msg += ` <span class="note">· broadened (dropped ${esc(ov.dropped.join(', '))})</span>`;
  if (errs.length) msg += ` <span class="note">· ${esc(errs.join(' '))}</span>`;
  setStatus(msg);
  maybeLoadMore();
}

async function loadMore() {
  const me = session;
  if (!me || me.loading) return;
  const pending = me.per.filter((p) => p.hasMore && !p.error);
  if (!pending.length) return;
  me.loading = true;
  const pages = await Promise.all(pending.map(async (p) => {
    try {
      p.page += 1;
      const r = await p.src.search(p.query, p.page, me.ctrl.signal, me.s);
      p.hasMore = r.hasMore && r.items.length > 0;
      return r.items;
    } catch (err) {
      if (err.name === 'AbortError') return null;
      p.hasMore = false;
      return [];
    }
  }));
  if (session !== me) return;
  appendItems($('#grid'), interleave(pages.filter(Boolean)));
  me.loading = false;
  maybeLoadMore();
}

function maybeLoadMore() {
  // If the sentinel is already on screen after rendering, keep loading.
  requestAnimationFrame(() => {
    const r = $('#sentinel').getBoundingClientRect();
    if (r.top < innerHeight + 600 && !$('#view-search').hidden) loadMore();
  });
}

function interleave(lists) {
  const out = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out;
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
  img.onload = () => img.classList.add('loaded');
  img.onerror = () => {
    if (item.full && img.src !== item.full) img.src = item.full;
    else node.remove();
  };
  $('.num', node).textContent = String(n).padStart(3, '0');
  $('.ttl', node).textContent = item.title;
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
  const update = () => {
    state.form = +range.value;
    $('#morphPath').setAttribute('d', morphPath(state.form));
    const z = formZone(state.form);
    $('#shapeTerm').textContent = z.name;
    range.setAttribute('aria-valuetext', z.name);
    const ticks = $$('.shaper__ticks button');
    const nearest = state.form < 25 ? 0 : state.form > 75 ? 2 : 1;
    ticks.forEach((t, i) => t.classList.toggle('near', i === nearest));
  };
  range.addEventListener('input', update);
  range.addEventListener('change', () => debouncedSearch(150));
  $$('.shaper__ticks button').forEach((b) => {
    b.onclick = () => { animateRange(range, +b.dataset.snap, update); };
  });
  update();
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
    const words = lbItem.tags.length ? lbItem.tags.slice(0, 2).join(' ') : lbItem.title.split(/\s+/).slice(0, 3).join(' ');
    $('#q').value = words;
    state.text = words;
    lb.close();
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
  $('#lbCreator').replaceChildren(item.creatorUrl ? el('a', { href: item.creatorUrl, target: '_blank', rel: 'noopener', textContent: item.creator }) : item.creator);
  $('#lbSource').textContent = item.source;
  $('#lbLicense').replaceChildren(item.licenseUrl ? el('a', { href: item.licenseUrl, target: '_blank', rel: 'noopener', textContent: item.license || 'See source' }) : (item.license || 'See source'));
  $('#lbOpen').href = item.page;
  const on = saved.has(item.id);
  $('#lbSave').textContent = on ? 'Saved' : 'Save';
  $('#lbSave').classList.toggle('is-on', on);
  $('#lbTags').replaceChildren(...item.tags.slice(0, 8).map((t) => {
    const b = el('button', { className: 'chip', type: 'button', textContent: t });
    b.onclick = () => { $('#q').value = t; state.text = t; $('#lightbox').close(); go('search'); runSearch(); };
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
    f.openverse.checked = s.openverse !== false;
    f.unsplash.value = s.unsplash || '';
    f.pexels.value = s.pexels || '';
    f.strict.checked = !!s.strict;
    dlg.showModal();
  };
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('close', () => {
    if (dlg.returnValue !== 'save') return;
    settings.set({
      openverse: f.openverse.checked,
      unsplash: f.unsplash.value.trim(),
      pexels: f.pexels.value.trim(),
      strict: f.strict.checked,
    });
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
