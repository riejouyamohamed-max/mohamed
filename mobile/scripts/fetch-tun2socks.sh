#!/usr/bin/env bash
# Récupère hev-socks5-tunnel (et ses dépendances lwIP, yaml, hev-task-system) pour Android.
# Usage : mobile/scripts/fetch-tun2socks.sh [tag]   (tag = version stable à épingler, ex. celle de la page Releases)
set -euo pipefail
TAG="${1:-${HEV_TAG:-}}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/android/app/src/main/jni/hev-socks5-tunnel"
if [ -d "$DEST/.git" ]; then echo "déjà présent : $DEST"; exit 0; fi
git clone --recursive https://github.com/heiher/hev-socks5-tunnel "$DEST"
if [ -n "$TAG" ]; then
  git -C "$DEST" checkout "$TAG"
  git -C "$DEST" submodule update --init --recursive
fi
echo "OK : $(git -C "$DEST" describe --tags --always)"
