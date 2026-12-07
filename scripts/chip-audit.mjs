#!/usr/bin/env node
// Audit of aesthetic chips on the real library: old behaviour vs the new tagging.
//   node scripts/chip-audit.mjs <stateDir>
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AESTHETICS } from '../js/vocab.js';
import { tagChips } from './chips.mjs';
import { tokens } from '../js/library.js';

const STATE = process.argv[2] || 'state';
const index = JSON.parse(await readFile(join(STATE, 'index.json'), 'utf8'));
const vmeta = JSON.parse(await readFile(join(STATE, 'vectors.json'), 'utf8'));
const raw = await readFile(join(STATE, 'vectors.bin'));
const vbuf = new Int8Array(raw.buffer, raw.byteOffset, raw.byteLength);
const anchors = JSON.parse(await readFile(join(STATE, 'anchors.json'), 'utf8'));
const items = index.items;
const N = items.length, D = 512;
const row = new Map(vmeta.ids.map((id, r) => [id, r]));
const X = new Float32Array(N * D), has = new Uint8Array(N);
items.forEach((it, i) => {
  const r = row.get(it.id); if (r === undefined) return;
  let s = 0; for (let k = 0; k < D; k++) s += vbuf[r * D + k] ** 2; s = Math.sqrt(s) || 1;
  for (let k = 0; k < D; k++) X[i * D + k] = vbuf[r * D + k] / s; has[i] = 1;
});
const label = (it) => (it.t || it.x || (it.tags || []).slice(0, 5).join(', ') || '(untitled)').replace(/\s+/g, ' ').slice(0, 70);
const src = (it) => String(it.b).slice(0, 16).padEnd(16);

// --- old behaviour: averaged description, scored relative to all chips, z > 0.8
const zsc = (a) => { let n = 0, m = 0, m2 = 0; for (let i = 0; i < N; i++) if (has[i]) { n++; const d = a[i] - m; m += d / n; m2 += d * (a[i] - m); } const sd = Math.sqrt(m2 / (n - 1)) || 1; return a.map((x, i) => (has[i] ? (x - m) / sd : NaN)); };
const rawZ = AESTHETICS.map((c) => { const a = anchors.chips[c.id]; const s = new Float32Array(N); for (let i = 0; i < N; i++) if (has[i]) { let d = 0; for (let k = 0; k < D; k++) d += a[k] * X[i * D + k]; s[i] = d; } return zsc(s); });
const avg = new Float32Array(N); rawZ.forEach((z) => { for (let i = 0; i < N; i++) avg[i] += z[i] / rawZ.length; });
const oldZ = rawZ.map((z) => zsc(Float32Array.from(z, (x, i) => (has[i] ? x - avg[i] : 0))));

const t0 = Date.now();
const { score, member, stats } = tagChips(items, X, has, anchors.chipVis);
console.log(`Tagged ${N} items in ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);

const rnd = (arr, n, seed) => arr.map((x, j) => [x, (Math.imul(j + 1, 2654435761) ^ seed) >>> 0]).sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
console.log('chip         | OLD results | NEW tagged | labelled ex. | held-out recall | labelled share of tag');
AESTHETICS.forEach((c, k) => {
  const old = items.map((_, i) => i).filter((i) => oldZ[k][i] > 0.8).length;
  const s = stats[k];
  console.log(`${c.label.padEnd(12)} | ${String(old).padStart(11)} | ${String(s.tagged).padStart(10)} | ${String(s.labelled).padStart(12)} | ${s.heldOutRecall === null ? '      n/a' : (s.heldOutRecall * 100).toFixed(0).padStart(8) + '%'}       | ${(s.labelledShareOfTag * 100).toFixed(0)}%`);
});
for (const [k, c] of AESTHETICS.entries()) {
  if (process.argv[3] && !process.argv[3].split(',').includes(c.id)) continue;
  const tagged = items.map((_, i) => i).filter((i) => member[i] & (1 << k)).sort((a, b) => score[k][b] - score[k][a]);
  const isLab = (i) => { const t = new Set((items[i].tags || []).flatMap((x) => tokens(x)).concat(tokens(items[i].t), tokens(items[i].x))); return c.labels.some((l) => tokens(l).every((w) => t.has(w))); };
  const oldTop = items.map((_, i) => i).filter((i) => oldZ[k][i] > 0.8).sort((a, b) => oldZ[k][b] - oldZ[k][a]);
  console.log(`\n=== ${c.label} — ${JSON.stringify(stats[k])}`);
  console.log('  NEW top 12:'); tagged.slice(0, 12).forEach((i) => console.log(`    ${isLab(i) ? 'L' : ' '} ${src(items[i])} ${label(items[i])}`));
  console.log('  NEW random tagged, not labelled (the risky ones):'); rnd(tagged.filter((i) => !isLab(i)), 12, k * 7 + 1).forEach((i) => console.log(`      ${src(items[i])} ${label(items[i])}`));
  console.log('  NEW tag boundary (just above threshold):'); tagged.slice(-6).forEach((i) => console.log(`    ${isLab(i) ? 'L' : ' '} ${src(items[i])} ${label(items[i])}`));
  console.log('  OLD random results:'); rnd(oldTop, 8, k * 13 + 5).forEach((i) => console.log(`    ${isLab(i) ? 'L' : ' '} ${src(items[i])} ${label(items[i])}`));
}
