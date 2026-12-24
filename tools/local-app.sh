#!/bin/sh
# Package the native macOS viewer and create a Finder shortcut at the repo root.
set -eu
cd "$(dirname "$0")/.."
test -f build/desktop/edinburgh/city.json || { echo 'Extract the data into build/desktop/edinburgh first.' >&2; exit 1; }

# Never overwrite an existing app, data directory or unrelated shortcut.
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
app=build/desktop/Edinmap.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

# Keep generated icon sizes and Swift's module cache inside the checkout.
icon="$app/Contents/Resources/Edinmap.icns"
if [ ! -s "$icon" ] || [ apps/desktop/Edinmap.svg -nt "$icon" ] || [ tools/app-icon.swift -nt "$icon" ]; then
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
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
sh apps/desktop/lighting/prepare.sh "$exe" "$app/Contents/Resources/transport.bin.gz"
sh apps/desktop/lighting/landmarks.sh "$exe" "$app/Contents/Resources/floodlights.bin.gz"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
touch "$app"
ensure_link "$app" Edinmap.app
echo 'Double-click Edinmap.app in the repository root or run open Edinmap.app'
