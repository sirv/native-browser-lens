#!/bin/sh
# The site's product images, from the folder that extension/test/store-shots.mjs wrote:
#   sh site/shots.sh <folder>
set -e
in="$1"; out="$(dirname "$0")/public/assets"
magick "$in/step-2-site.png" \( -size 2x1280 xc:'#d5d8de' \) "$in/step-2-panel.png" +append -quality 88 "$out/shot-record.webp"
magick "$out/shot-record.webp" -crop 1802x1280+1040+0 +repage -quality 88 "$out/step-record.webp"
magick "$out/shot-record.webp" -crop 1025x1240+1057+0 +repage -quality 88 "$out/hero-phone.webp"
# The replay with its controls and the timeline: the left column of the editor.
magick "$in/replay.png" -crop 1848x1236+0+0 +repage -resize 1260x -quality 88 "$out/step-replay.webp"
magick "$in/replay.png" -crop 918x586+1866+0 +repage -quality 90 "$out/step-words.webp"
magick "$in/review.png" -crop 1560x960+260+40 +repage -quality 90 "$out/step-draft.webp"
magick "$in/review-send.png" -crop 1504x262+0+0 +repage -quality 92 "$out/step-share.webp"
