#!/bin/sh
# Package a matching precomputed city field, or bake it once on a capable Mac.
# Run from the checkout root with the native viewer and destination path.
set -eu
viewer=$1
destination=$2
city=${3:-build/desktop/edinburgh}
cache="${EDINMAP_LIGHT_CACHE:-$city}.lit.gz"
src=apps/desktop/lighting

revision=$(plutil -extract revision raw -o - "$city/city.json")
horizon=$(plutil -extract horizon raw -o - "$city/city.json" 2>/dev/null || true)
matches() {
  test -s "$1" && test -n "$horizon" &&
    test "$(gzip -dc "$1" | head -c 132)" = "LIT1$revision$horizon" &&
    gzip -t "$1"
}

if ! matches "$cache"; then
  modules="$PWD/build/desktop/work/swift-modules"
  mkdir -p "$modules"
  if [ -z "$horizon" ] || ! swift -module-cache-path "$modules" -e '
      import Metal
      import Foundation
      exit(MTLCreateSystemDefaultDevice()?.supportsRaytracing == true ? 0 : 1)
    '; then
    echo 'No matching light field or Metal ray tracing. Using local lamps only.' >&2
    # A previous bundle may contain lighting for a different survey.
    if [ -f "$destination" ]; then mv "$destination" build/desktop/work/previous-transport.bin.gz; fi
    exit 0
  fi
  work=$(mktemp -d build/desktop/work/lighting.XXXXXX)
  trap 'rm -rf "$work"' EXIT
  swiftc -O -module-cache-path "$modules" "$src/transport.swift" -o "$work/bake"
  "$viewer" "$city" --export-lights "$work/heads.gz"
  "$work/bake" "$city" "$work/heads.gz" "$src/transport.metal" "$work/transport.bin"
  gzip -4 "$work/transport.bin"
  matches "$work/transport.bin.gz"
  mv "$work/transport.bin.gz" "$cache"
fi
cp "$cache" "$destination.next"
mv "$destination.next" "$destination"
