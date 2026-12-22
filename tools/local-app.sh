#!/bin/sh
# Package the native macOS viewer and create a Finder shortcut at the repo root.
set -eu
cd "$(dirname "$0")/.."
test -f .review/edinburgh/city.json || { echo 'Extract the data into .review/edinburgh first.' >&2; exit 1; }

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
app=build/Edinmap.app
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
# The viewer looks for its city pack next to the resolved bundle.
ensure_link ../.review/edinburgh build/edinburgh

# Keep generated icon sizes and Swift's module cache inside the checkout.
icon="$app/Contents/Resources/Edinmap.icns"
if [ ! -s "$icon" ] || [ apps/desktop/Edinmap.svg -nt "$icon" ] || [ tools/app-icon.swift -nt "$icon" ]; then
  iconset=.local-build/Edinmap.iconset
  export TMPDIR="$PWD/.local-build/icon-tmp"
  export CLANG_MODULE_CACHE_PATH="$PWD/.local-build/swift-modules"
  mkdir -p "$iconset" "$TMPDIR" "$CLANG_MODULE_CACHE_PATH"
  swift -module-cache-path "$CLANG_MODULE_CACHE_PATH" tools/app-icon.swift apps/desktop/Edinmap.svg "$iconset"
  iconutil -c icns "$iconset" -o "$icon"
fi
exe="$app/Contents/MacOS/Edinmap"
cp apps/desktop/target/release/edinmap "$exe.next"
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
codesign --force --sign - "$app"
codesign --verify --strict "$app"
touch "$app"
ensure_link "$app" Edinmap.app
echo 'Double-click Edinmap.app in the repository root or run open Edinmap.app'
