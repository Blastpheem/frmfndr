// Organic presentation: keeps relevance, varies order.
// Results are cut into bands that widen further down (12, 24, 48, 96, then 200s).
// Each band is shuffled, then runs of the same source are broken up, so the best
// matches still come first but never in the same order twice.
const BANDS = [12, 24, 48, 96];

function shuffle(a, rand) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Break up runs of the same source: if an item repeats the previous one's source,
// pull forward the nearest different-source item from the next few positions.
function spread(list, sourceOf, reach = 8) {
  const a = list.slice();
  for (let i = 1; i < a.length; i++) {
    if (sourceOf(a[i]) !== sourceOf(a[i - 1])) continue;
    for (let k = i + 1; k < Math.min(a.length, i + reach); k++) {
      if (sourceOf(a[k]) !== sourceOf(a[i - 1])) { a.splice(i, 0, a.splice(k, 1)[0]); break; }
    }
  }
  return a;
}

export function organic(items, { rand = Math.random, sourceOf = (x) => x.b } = {}) {
  const out = [];
  let i = 0, b = 0;
  while (i < items.length) {
    const size = BANDS[b++] || 200;
    out.push(...shuffle(items.slice(i, i + size), rand));
    i += size;
  }
  return spread(out, sourceOf);
}
