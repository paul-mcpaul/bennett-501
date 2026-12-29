#!/bin/sh
# npm run share: turns design/share.html into public/share.jpg, the picture shown when the link is shared.
set -e
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --user-data-dir="$tmp/profile" --allow-file-access-from-files \
  --hide-scrollbars --window-size=1200,630 --virtual-time-budget=3000 --screenshot="$tmp/share.png" "file://$PWD/design/share.html" 2>/dev/null
sips -s format jpeg -s formatOptions 85 "$tmp/share.png" --out public/share.jpg >/dev/null
