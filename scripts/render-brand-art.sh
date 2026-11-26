#!/bin/sh
# Renders the share image and app icons from scripts/brand-art.html with headless Chrome.
set -e
cd "$(dirname "$0")/.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
PAGE="file://$PWD/scripts/brand-art.html"
render() {
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --virtual-time-budget=2000 --window-size="$1" --screenshot="$2" "$3" >/dev/null 2>&1
}
render 1200,630 public/images/og.png "$PAGE"
render 512,512 public/images/icon-512.png "$PAGE#icon"
# Chrome won't open a window narrower than ~500px, so smaller icons are scaled down from 512.
sips -z 192 192 public/images/icon-512.png --out public/images/icon-192.png >/dev/null
sips -z 180 180 public/images/icon-512.png --out public/images/apple-touch-icon.png >/dev/null
sips -z 32 32 public/images/icon-512.png --out public/images/favicon-32x32.png >/dev/null
# Browsers and crawlers ask for /favicon.ico; a PNG with that name works everywhere that matters.
cp public/images/favicon-32x32.png public/favicon.ico
