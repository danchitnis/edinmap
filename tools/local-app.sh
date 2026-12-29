#!/bin/sh
# Package the native macOS viewer and create a Finder shortcut at the repo root.
set -eu
cd "$(dirname "$0")/.."
base=build/desktop
current="$base/Edinmap.app"
city="$base/edinburgh"
edition=
package=
if [ "${1:-}" = --release ]; then
  city="$base/release/edinburgh"
  package="$base/release/Edinmap-macOS-$(uname -m).zip"
  if [ -n "${CITY_STREET_STAGE:-}" ] || [ -L "$city" ] || [ -e "$city/calendar.dat" ] || [ -e public/city/v1/calendar.dat ]; then
    echo 'Use a standalone release pack without local timetables.' >&2
    exit 1
  fi
  if [ -e "$package" ] || [ -L "$package" ]; then
    echo "Move the previous archive before rebuilding $package" >&2
    exit 1
  fi
  node tools/verify.ts "$city"
  # Avoid embedding the local checkout and dependency paths in panic messages.
  export RUSTFLAGS="${RUSTFLAGS:-} --remap-path-prefix=$PWD=."
elif [ -n "${1:-}" ]; then
  case "$1" in *[!a-zA-Z0-9_-]*) echo 'Expected a stage name' >&2; exit 1 ;; esac
  city="build/staging/desktop/$1"
  edition=$1
elif [ -f "$current/Contents/Resources/edinburgh/city.json" ]; then
  city="$current/Contents/Resources/edinburgh"
  if [ -f "$current/Contents/Resources/street-stage.txt" ]; then
    edition=$(cat "$current/Contents/Resources/street-stage.txt")
  fi
fi
if [ -L "$current" ] || { [ -e "$current" ] && [ "$(plutil -extract CFBundleIdentifier raw -o - "$current/Contents/Info.plist")" != org.edinmap.viewer ]; }; then
  echo "Unexpected app at $current" >&2
  exit 1
fi
if [ -L Edinmap.app ] || [ -e Edinmap.app ]; then
  test -L Edinmap.app && test "$(readlink Edinmap.app)" = "$current" || { echo 'Unexpected Edinmap.app shortcut' >&2; exit 1; }
fi
test -f "$city/city.json" || { echo "Missing map in $city" >&2; exit 1; }

# Keep the one existing Finder shortcut, including when replacing its target.
ensure_link() {
  if [ -L "$2" ] && [ "$(readlink "$2")" = "$1" ]; then
    return
  fi
  if [ -L "$2" ] || [ -e "$2" ]; then
    echo "Cannot create shortcut. $2 already exists and was left untouched." >&2
    exit 1
  fi
  ln -s "$1" "$2"
}

tools/cargo.sh build --locked --release
mkdir -p "$base/work" backups/retired-builds
stage=$(mktemp -d "$base/work/package.XXXXXX")
app="$stage/Edinmap.app"
# A failed build must never leave another launchable copy behind.
trap 'if [ -d "$app" ]; then mv "$app" "$(mktemp -d backups/retired-builds/failed.XXXXXX)/failed.bundle-backup"; fi' EXIT
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

# Keep generated icon sizes and Swift's module cache inside the checkout.
icon="$app/Contents/Resources/Edinmap.icns"
cached="$current/Contents/Resources/Edinmap.icns"
if [ -s "$cached" ] && [ "$cached" -nt apps/desktop/Edinmap.svg ] && [ "$cached" -nt tools/app-icon.swift ]; then
  cp "$cached" "$icon"
elif [ ! -s "$icon" ] || [ apps/desktop/Edinmap.svg -nt "$icon" ] || [ tools/app-icon.swift -nt "$icon" ]; then
  iconset=build/desktop/work/Edinmap.iconset
  export TMPDIR="$PWD/build/desktop/work/icon-tmp"
  export CLANG_MODULE_CACHE_PATH="$PWD/build/desktop/work/swift-modules"
  mkdir -p "$iconset" "$TMPDIR" "$CLANG_MODULE_CACHE_PATH"
  swift -module-cache-path "$CLANG_MODULE_CACHE_PATH" tools/app-icon.swift apps/desktop/Edinmap.svg "$iconset"
  iconutil -c icns "$iconset" -o "$icon"
fi
exe="$app/Contents/MacOS/Edinmap"
cp build/desktop/target/release/edinmap "$exe.next"
mv "$exe.next" "$exe"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>Edinmap</string>
  <key>CFBundleExecutable</key><string>Edinmap</string>
  <key>CFBundleIdentifier</key><string>org.edinmap.viewer</string>
  <key>CFBundleIconFile</key><string>Edinmap.icns</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>2</string>
  <key>NSBluetoothAlwaysUsageDescription</key><string>Connect to your KICKR CORE to read cycling data and control resistance during rides.</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
# Keep the verified edition with the launcher, independent of staging cleanup.
revision=$(plutil -extract revision raw -o - "$city/city.json")
case "$revision" in *[!0-9a-f]*|'') echo 'Invalid pack revision' >&2; exit 1 ;; esac
# The survey revision can stay constant across changes to street geometry.
# Include the EDM1 tile hashes when reusing a baked light field.
geometry=$(shasum -a 256 "$city/city.json" | cut -d ' ' -f1)
export EDINMAP_LIGHT_CACHE="$base/work/$geometry"
cp -cR "$(cd "$city" && pwd -P)" "$app/Contents/Resources/edinburgh"
# Source builds and extracted desktop archives share the same two files.
# A rebuild can also reuse the embedded pair after local inputs are retired.
for source in data/edinburgh/blender "$base/blender" "$current/Contents/Resources"; do
  if [ -f "$source/materials.bin" ] && [ -f "$source/landmarks.bin" ]; then
    cp "$source/materials.bin" "$source/landmarks.bin" "$app/Contents/Resources/"
    break
  fi
done
if [ ! -f "$app/Contents/Resources/materials.bin" ]; then
  echo 'Blender assets missing. Using procedural graphics. See docs/blender-materials.md.' >&2
fi
if [ -n "$edition" ]; then printf '%s\n' "$edition" > "$app/Contents/Resources/street-stage.txt"; fi
sh apps/desktop/lighting/prepare.sh "$exe" "$app/Contents/Resources/transport.bin.gz" "$city"
sh apps/desktop/lighting/landmarks.sh "$exe" "$app/Contents/Resources/floodlights.bin.gz" "$city"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
"$exe" --verify
# Archive the signed release in isolation. Keep the installed preview intact.
if [ -n "$package" ]; then
  ditto -c -k --norsrc --noextattr --keepParent "$app" "$stage/release.zip"
  unzip -tq "$stage/release.zip"
  mv "$stage/release.zip" "$package"
  rm -r "$app"
  rmdir "$stage"
  shasum -a 256 "$package"
  exit 0
fi
# Keep retired applications outside every build and preview search path.
archive=
if [ -d "$current" ]; then
  archive=$(mktemp -d backups/retired-builds/app.XXXXXX)
  mv "$current" "$archive/Edinmap.bundle-backup"
fi
if ! mv "$app" "$current"; then
  if [ -n "$archive" ]; then mv "$archive/Edinmap.bundle-backup" "$current"; fi
  exit 1
fi
rmdir "$stage"
ensure_link "$current" Edinmap.app
if [ ! -e "$base/edinburgh" ]; then
  ensure_link "Edinmap.app/Contents/Resources/edinburgh" "$base/edinburgh"
fi
touch "$current"
echo 'Open Edinmap.app in the repository root'
