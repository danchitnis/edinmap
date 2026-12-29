#!/bin/sh
# Compatibility entry point for local source snapshots.
exec node tools/release-pack.ts "$@"
