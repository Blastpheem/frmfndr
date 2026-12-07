// Small localStorage wrapper. Every call is guarded: storage can be unavailable or full.
const read = (k, fallback) => {
  try { const v = localStorage.getItem('frmfndr:' + k); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
};
const write = (k, v) => {
  try { localStorage.setItem('frmfndr:' + k, JSON.stringify(v)); return true; }
  catch { return false; }
};

export const settings = {
  get: () => ({ openWeb: false, live: true, ...read('settings', {}) }),
  set: (s) => write('settings', s),
};

export const saved = {
  all: () => read('saved', []),
  has: (id) => saved.all().some((x) => x.id === id),
  toggle(item) {
    const list = saved.all();
    const i = list.findIndex((x) => x.id === item.id);
    if (i >= 0) list.splice(i, 1); else list.unshift({ ...item, savedAt: Date.now() });
    write('saved', list);
    return i < 0;
  },
};

// Images the person hid ("Hide this image"), kept in this browser.
export const hidden = {
  all: () => new Set(read('hidden', [])),
  has: (id) => read('hidden', []).includes(id),
  add(id) { const l = read('hidden', []); if (!l.includes(id)) { l.push(id); write('hidden', l); } },
  clear: () => write('hidden', []),
};

export const lastState = {
  get: () => read('state3', null),
  set: (s) => write('state3', s),
};
