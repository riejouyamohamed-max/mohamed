#!/usr/bin/env bash
# Télécharge les clients Hysteria officiels (apernet/hysteria) pour Android et les place en
# jniLibs/<abi>/libhysteria2.so (v2) et libhysteria1.so (v1). Ils sont lancés comme processus par l'appli.
#
# Variables :
#   HY2_TAG  tag de release v2 à épingler (ex. « app/v2.x.y »). Vide = dernière release.
#   HY1_TAG  tag de release v1 (défaut v1.3.5). Mettre « skip » pour ne pas embarquer la v1.
# Les noms d'assets sont essayés dans l'ordre ; un asset introuvable est signalé, jamais inventé.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/android/app/src/main/jniLibs"
REPO="https://github.com/apernet/hysteria/releases"
HY2_TAG="${HY2_TAG:-}"
HY1_TAG="${HY1_TAG:-v1.3.5}"

base_url() { # $1 = tag ("" = latest)
  if [ -z "$1" ]; then echo "$REPO/latest/download"; else echo "$REPO/download/${1//\//%2F}"; fi
}

is_elf() { [ "$(head -c4 "$1" 2>/dev/null | od -An -c | tr -d ' ')" = '177ELF' ]; }

# fetch <abi> <libname> <base> <asset1> [asset2 ...]
fetch() {
  local abi="$1" lib="$2" base="$3"; shift 3
  mkdir -p "$OUT/$abi"
  for asset in "$@"; do
    if curl -fsSL --retry 3 -o "$OUT/$abi/$lib" "$base/$asset" && is_elf "$OUT/$abi/$lib"; then
      chmod 755 "$OUT/$abi/$lib"
      echo "OK   $abi/$lib <- $asset ($(sha256sum "$OUT/$abi/$lib" | cut -c1-16)…)"
      return 0
    fi
    rm -f "$OUT/$abi/$lib"
  done
  echo "WARN $abi/$lib : aucun asset trouvé parmi : $*" >&2
  return 1
}

B2="$(base_url "$HY2_TAG")"
fetch arm64-v8a   libhysteria2.so "$B2" hysteria-android-arm64 || { echo "ERREUR : client Hysteria 2 arm64 introuvable" >&2; exit 1; }
fetch x86_64      libhysteria2.so "$B2" hysteria-android-amd64 || true
fetch armeabi-v7a libhysteria2.so "$B2" hysteria-android-armv7 hysteria-android-arm || true

if [ "$HY1_TAG" != "skip" ]; then
  B1="$(base_url "$HY1_TAG")"
  fetch arm64-v8a   libhysteria1.so "$B1" hysteria-android-arm64 || true
  fetch x86_64      libhysteria1.so "$B1" hysteria-android-amd64 || true
  fetch armeabi-v7a libhysteria1.so "$B1" hysteria-android-armv7 hysteria-android-arm || true
fi
echo "Terminé."
