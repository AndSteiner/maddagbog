#!/bin/sh
# Builds Tjek as a site of its own (for Cloudflare Pages on tjek.amsteiner.dk).
# Tjek's files go to the root of dist-tjek, and the files it shares with the diary
# (theme, fructose rules, Frida data) are copied next to them, so that "../foods.js"
# in tjek/app.js resolves to /foods.js on the new domain without changing any code.
set -eu
cd "$(dirname "$0")/.."
rm -rf dist-tjek
mkdir dist-tjek
cp tjek/* dist-tjek/
cp style.css install.js foods.js fructose.js extrafoods.js foods.json dist-tjek/
echo "dist-tjek: $(ls dist-tjek | wc -l) files, $(du -sk dist-tjek | cut -f1) kB"
