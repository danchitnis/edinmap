#!/bin/sh
# The visibility field follows the full detail pack and fixture plan, even
# when the older citywide terrain light field is still current.
set -eu
viewer=$1
destination=$2
city=${3:-build/desktop/edinburgh}
cache="${EDINMAP_LIGHT_CACHE:-$city}.flood.gz"
src=apps/desktop/lighting
matches() {
  test -s "$1" && "$viewer" "$city" --verify-floodlights "$1" > /dev/null
}
if ! matches "$cache" 2>/dev/null; then
  modules="$PWD/build/desktop/work/swift-modules"
  mkdir -p "$modules"
  if ! swift -module-cache-path "$modules" -e '
    import Metal
    import Foundation
    exit(MTLCreateSystemDefaultDevice()?.supportsRaytracing == true ? 0 : 1)
  '; then
    echo 'No matching field or Metal ray tracing. Using analytic landmark lights.' >&2
    if [ -f "$destination" ]; then mv "$destination" build/desktop/work/previous-floodlights.bin.gz; fi
    exit 0
  fi
  work=$(mktemp -d build/desktop/work/flood.XXXXXX)
  trap 'rm -rf "$work"' EXIT
  "$viewer" "$city" --export-floodlights "$work/source"
  swiftc -O -module-cache-path "$modules" "$src/floodlights.swift" -o "$work/bake"
  "$work/bake" "$work/source" "$src/floodlights.metal" "$work/flood"
  gzip -4 "$work/flood"
  matches "$work/flood.gz"
  mv "$work/flood.gz" "$cache"
fi
cp "$cache" "$destination.next"
mv "$destination.next" "$destination"
