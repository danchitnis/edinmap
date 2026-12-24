#!/bin/sh
# Run Cargo for the desktop crate with all build state in this checkout.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd -P)
cd "$root/apps/desktop"
export CARGO_HOME="$root/.city-cache/cargo"
export CARGO_TARGET_DIR="$root/build/desktop/target"
export CARGO_BUILD_TARGET_DIR="$CARGO_TARGET_DIR"
export CARGO_BUILD_BUILD_DIR="$CARGO_TARGET_DIR"
export CARGO_INSTALL_ROOT="$CARGO_HOME"
export TMPDIR="$root/build/desktop/work/rust-tmp"
export TMP="$TMPDIR" TEMP="$TMPDIR"
mkdir -p "$CARGO_HOME" "$TMPDIR"

# Prefer the checkout's toolchain when installed. A fresh checkout can
# use an existing system compiler with its own project-local Cargo cache.
if [ -x "$CARGO_HOME/bin/cargo" ]; then
  export RUSTUP_HOME="$root/.city-cache/rustup"
  export PATH="$CARGO_HOME/bin:$PATH"
fi
exec cargo "$@"
