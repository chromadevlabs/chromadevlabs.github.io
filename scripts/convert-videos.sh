#!/bin/bash
# Converts screen recordings in assets/ from .mkv to web-friendly .mp4 (H.264, no audio).
# Usage:
#   scripts/convert-videos.sh              # convert every .mkv in assets/ that has no matching .mp4
#   scripts/convert-videos.sh pulley        # convert just assets/pulley.mkv
#   scripts/convert-videos.sh pulley.mkv    # same, extension optional

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ASSETS_DIR="$SCRIPT_DIR/../assets"

convert_one() {
    local mkv="$1"
    local base
    base="$(basename "$mkv" .mkv)"
    local mp4="$ASSETS_DIR/$base.mp4"

    echo "Converting $base.mkv -> $base.mp4"
    ffmpeg -y -i "$mkv" \
        -an \
        -vcodec libx264 -profile:v main -pix_fmt yuv420p \
        -movflags +faststart \
        -crf 23 -preset medium \
        "$mp4"
}

if [ "$#" -gt 0 ]; then
    for name in "$@"; do
        name="${name%.mkv}"
        mkv="$ASSETS_DIR/$name.mkv"
        if [ ! -f "$mkv" ]; then
            echo "No such file: $mkv" >&2
            exit 1
        fi
        convert_one "$mkv"
    done
else
    shopt -s nullglob
    for mkv in "$ASSETS_DIR"/*.mkv; do
        base="$(basename "$mkv" .mkv)"
        mp4="$ASSETS_DIR/$base.mp4"
        if [ -f "$mp4" ]; then
            echo "Skipping $base.mkv (already have $base.mp4)"
            continue
        fi
        convert_one "$mkv"
    done
fi
