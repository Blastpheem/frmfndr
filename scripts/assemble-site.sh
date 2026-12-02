#!/usr/bin/env bash
# Copies the app into _site (the library data is written there by build-map.mjs).
set -euo pipefail
OUT="${1:-_site}"
mkdir -p "$OUT"
cp -r index.html manifest.webmanifest sw.js .nojekyll css js icons "$OUT"/
cp README.md "$OUT"/ 2>/dev/null || true
echo "Site assembled in $OUT: $(du -sh "$OUT" | cut -f1)"
