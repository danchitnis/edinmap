#!/bin/bash
# Run on macOS after dependency and data setup. Keep network policy inherited
# by the browser, preview server, toolchain and test subprocesses.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${1:-} != --isolated ]]; then
  exec sandbox-exec -p '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))' /bin/bash "$0" --isolated "$@"
fi
shift
unset CITY_ASSET_HOST
export ASTRO_TELEMETRY_DISABLED=1 WRANGLER_SEND_METRICS=false
export npm_config_offline=true CARGO_NET_OFFLINE=true EDINMAP_OFFLINE=1 PUBLIC_CITY_PILOT=1
python="${CITY_PYTHON:-${CITY_CACHE:-.city-cache}/venv/bin/python}"
case ${1:-full} in
  browser)
    shift
    "$python" tests/offline/raster.py
    exec npm run test:e2e -- "$@"
    ;;
  full|fixtures) ;;
  *) echo 'Expected full, fixtures or browser' >&2; exit 2 ;;
esac
npm run test:fixtures
node tools/travel-check.ts
npm run typecheck
npm run lint
travel=../../modes/Cargo.toml
tools/cargo.sh fmt --manifest-path "$travel" --all --check
tools/cargo.sh test --manifest-path "$travel" --workspace --release --locked --offline
tools/cargo.sh clippy --manifest-path "$travel" --workspace --release --locked --offline --all-targets -- -D warnings
tools/cargo.sh fmt --check
tools/cargo.sh test --release --locked --offline
tools/cargo.sh clippy --release --locked --offline --all-targets -- -D warnings
if [[ -d .git || -f .git ]]; then
  npm run git:check
fi
if [[ ${1:-full} == fixtures ]]; then exit 0; fi
"$python" cities/edinburgh/pipeline/test_reconstruction.py
npm test
node --test tests/survey.live.ts
node cities/edinburgh/pipeline/check.ts
tools/cargo.sh build --release --locked --offline
pack=${CITY_PACK:-build/desktop/edinburgh}
node tools/audit-inputs.ts
npm run city:verify -- "$pack"
node tools/routes.ts
build/desktop/target/release/edinmap "$pack" --replay build/checks/replay.json
build/desktop/target/release/edinmap "$pack" --verify
build/desktop/target/release/edinmap "$pack" --walk-route cities/edinburgh/mile/route.json
node tools/check-districts.ts "$pack"
node tools/check-heights.ts "$pack"
"$python" tests/offline/raster.py
npm run test:e2e
