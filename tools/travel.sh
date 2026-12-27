#!/bin/sh
# Use the same checkout-local compiler and cache as the desktop build.
set -eu
cd "$(dirname "$0")/.."
tools/cargo.sh build --release --locked --target wasm32-unknown-unknown --manifest-path ../../modes/Cargo.toml
mkdir -p build/travel
node --input-type=module <<'JS'
import {readFileSync,writeFileSync} from 'node:fs';
const wasm=readFileSync('build/desktop/target/wasm32-unknown-unknown/release/edinmap_travel.wasm');
writeFileSync('build/travel/module.ts',"export default '"+wasm.toString('base64')+"';\n");
JS
