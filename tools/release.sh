#!/bin/bash
# Local candidate only. Run from the repo root against a fresh output path.
set -euo pipefail
out=${1:?Pass a new directory under build/releases}
case "$out" in /*) ;; *) out="$PWD/$out" ;; esac
# Identify a clean revision or a separately prepared local source snapshot.
# Never label uncommitted changes with the parent commit.
if [[ ${SOURCE_SHA256:-} =~ ^[a-f0-9]{64}$ ]]; then
  source_id="source archive sha256 $SOURCE_SHA256"
else
  if [[ -n $(git status --porcelain) ]]; then
    echo 'Use clean source or supply SOURCE_SHA256 for the local source archive.' >&2
    exit 1
  fi
  source_id="git $(git rev-parse --verify HEAD)"
fi
# Never package the installed app through its convenience symlink. A separate
# release pack can coexist with that preview and is verified against public/.
pack=build/desktop/edinburgh
if [[ -L "$pack" ]]; then pack=build/desktop/release/edinburgh; fi
if [[ ! -d "$pack" || -L "$pack" || -L "${pack%/*}" || ! -f "$pack/city.json" ]]; then
  echo "Missing full release pack at $pack. See docs/releases.md." >&2
  exit 1
fi
if [[ -n ${CITY_STREET_STAGE:-} || -e public/city/v1/calendar.dat || -e "$pack/calendar.dat" ]]; then
  echo 'This local preview needs a release review. Exclude the provisional Scotland schedule before packaging.' >&2
  exit 1
fi
mkdir "$out"
printf '%s\n' "$source_id" > "$out/source.txt"
if [[ -n ${2:-} ]]; then printf 'release %s\n' "$2" >> "$out/source.txt"; fi
export COPYFILE_DISABLE=1 CARGO_NET_OFFLINE=true npm_config_offline=true
unset CITY_ASSET_HOST
tools/cargo.sh build --release --locked --offline
npm run city:ensure
node --input-type=module -e 'import {checkPublic} from "./tools/web-deploy.ts"; checkPublic()'
npm run city:verify -- "$pack"
for layer in horizon.bin streets.bin map.bin rails.bin kit.bin; do
  test -s "$pack/$layer" || { echo "Rebuild the full city pack with $layer" >&2; exit 1; }
done
build/desktop/target/release/edinmap "$pack" --verify
# Exclude local account names and extended attributes from archive headers.
owner=(--uid 0 --gid 0 --uname root --gname wheel --no-xattrs --no-acls)
# The desktop uses two bakes. Only the web archive needs the fitted frontages.
node --input-type=module -e '
  import { readFileSync, lstatSync } from "node:fs";
  import { createHash } from "node:crypto";
  import files from "./cities/edinburgh/pipeline/blender.json" with {type:"json"};
  for(const [name,hash] of Object.entries(files)){
    const file="data/edinburgh/blender/"+name;
    if(!lstatSync(file).isFile() || createHash("sha256").update(readFileSync(file)).digest("hex")!==hash)
      throw Error("Unverified rendering asset "+file);
  }'
rendering=(-C "$PWD/data/edinburgh" blender/materials.bin blender/landmarks.bin)
tar -cf - "${owner[@]}" -C "${pack%/*}" edinburgh "${rendering[@]}" | split -b 1900m -a 3 - "$out/edinburgh-v1.tar."
# Explicit manifest allowlist keeps cache files and unrelated local data out.
node --input-type=module -e 'import {readFileSync} from "node:fs"; for(const file of Object.keys(JSON.parse(readFileSync("public/city/v1/manifest.json"))))console.log("v1/"+file)' > "$out/web-list"
(cd public/city && tar -cf "$out/web-v1.tar" "${owner[@]}" -T "$out/web-list" credits.txt v1/{manifest,coverage,estates,sources}.json)
tar -rf "$out/web-v1.tar" "${owner[@]}" -C public lamps.bin views/buildings.jpg views/slope.jpg views/terrain.jpg
tar -rf "$out/web-v1.tar" "${owner[@]}" "${rendering[@]}" blender/facades.bin
node tools/blender-sources.ts "$out/blender-sources.zip"
mv "$out/web-list" "$out/database-files.txt"
cp "$pack/credits.txt" "$pack/city.json" "$out/"
(
 cd "$out"
 files=(*)
 test "$((${#files[@]} + 2))" -le 1000
 for file in "${files[@]}"; do
   size=$(wc -c < "$file")
   test "$size" -gt 0 && test "$size" -lt 2147483648 || exit 1
   printf '%s %s\n' "$file" "$size" | tee -a sizes.txt
 done
 shasum -a 256 "${files[@]}" sizes.txt > SHA256SUMS
 shasum -a 256 -c SHA256SUMS
)
