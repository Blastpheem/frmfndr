#!/usr/bin/env node
// Restores the full library state (index + fingerprints) before a build.
// The state is published with the site under data/build/, so it never needs to live in git.
//   node scripts/restore-state.mjs <stateDir> [siteUrl]
// Falls back to a copy committed in the repo (data/) only if the site has none yet (first migration).
import { writeFile, mkdir, copyFile, access } from 'node:fs/promises';
import { join } from 'node:path';

const OUT = process.argv[2] || 'state';
const SITE = (process.argv[3] || process.env.FRMFNDR_SITE || 'https://blastpheem.github.io/frmfndr').replace(/\/$/, '');
const FILES = ['index.json', 'vectors.json', 'vectors.bin', 'anchors.json'];
const OPTIONAL = ['moderation.json']; // may not exist yet
await mkdir(OUT, { recursive: true });

let from = 'site';
for (const f of FILES) {
  const url = `${SITE}/data/build/${f}?t=${Date.now()}`;
  let res;
  try { res = await fetch(url, { headers: { 'User-Agent': 'frmfndr-build' } }); } catch (e) { console.error(`Could not reach ${url}: ${e.message}`); process.exit(1); }
  if (res.status === 404) { from = 'repo'; break; }
  if (!res.ok) { console.error(`${url} → ${res.status}. Stopping so the library isn't rebuilt from scratch by accident.`); process.exit(1); }
  await writeFile(join(OUT, f), Buffer.from(await res.arrayBuffer()));
}
if (from === 'site') {
  for (const f of OPTIONAL) {
    const r = await fetch(`${SITE}/data/build/${f}?t=${Date.now()}`).catch(() => null);
    if (r?.ok) await writeFile(join(OUT, f), Buffer.from(await r.arrayBuffer()));
  }
}
if (from === 'repo') {
  let n = 0;
  for (const f of FILES) {
    try { await access(join('data', f)); await copyFile(join('data', f), join(OUT, f)); n++; } catch { /* missing */ }
  }
  console.log(n ? `No published state yet — started from the copy in the repo (${n} files).` : 'No state anywhere — the library will be built from scratch.');
} else {
  console.log(`Restored library state from ${SITE}/data/build/.`);
}
