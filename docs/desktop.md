# Offline Edinburgh on macOS

This is a local review build. It uses Rust, winit, egui, WGSL and native wgpu with Metal. There is no browser, JavaScript runtime or content service in the viewer. The same wgpu code can support other graphics backends later. A direct Metal renderer would provide finer control of Apple-specific features at the cost of separate rendering work for other platforms. The estimated starting point for an 8 GB M1 is Low, adaptive graphics on and a 30 FPS target. Actual M1 performance and other platforms are untested.

## Install from matching source and data

If you have already built the app, double-click **Edinmap.app** in the repository root or run `open Edinmap.app` from there. Quit and reopen the app after rebuilding to use the updated version.

1. Get the tagged source archive or clone the repository and check out the corresponding tag. Install Xcode Command Line Tools and a current stable [Rust toolchain](https://rustup.rs/).
2. Download all `edinburgh-v1.tar.*` parts and `SHA256SUMS` manually from the same GitHub Release. The data files are separate from the source. Keep each release in a new directory. The following commands assume the downloads are in a `downloads` subdirectory of the source root.
3. Build and check the files before starting. Cargo needs network access on first use to obtain the locked dependencies. Once the checkout's cache is populated, use `CARGO_NET_OFFLINE=true tools/local-app.sh` for an offline build.

```sh
set -e
(cd downloads && grep '  edinburgh-v1\.tar\.' SHA256SUMS | shasum -a 256 -c -)
mkdir -p .review
test ! -e .review/edinburgh && test ! -L .review/edinburgh || { echo 'Existing pack found. Use a fresh checkout.' >&2; exit 1; }
cat downloads/edinburgh-v1.tar.* | tar xf - -C .review
tools/local-app.sh
apps/desktop/target/release/edinmap .review/edinburgh --verify
open Edinmap.app
```

Run `tools/local-app.sh` again after native source changes. It builds and signs `build/Edinmap.app` locally, creates the root shortcut and links `build/edinburgh` to the installed pack in `.review/edinburgh`. These relative links let you move the checkout as a unit. The app and links are generated locally and excluded from Git. The ad hoc signature is only for local use.

The Finder and Dock icon comes from [Edinmap.svg](../apps/desktop/Edinmap.svg). After an artwork change, the build uses AppKit and `iconutil` from the macOS developer tools to regenerate the icon before signing. Only the editable source and build scripts belong in Git.

For individual Rust commands, use `tools/cargo.sh` from the repository root, for example `tools/cargo.sh test --release --locked --offline`. The build and offline CI use this same wrapper. It runs in `apps/desktop`, keeps compiled files in `apps/desktop/target/`, uses `.city-cache/cargo/` for dependencies and `.local-build/rust-tmp/` for temporary files, and prefers a local toolchain in `.city-cache/rustup/` when installed. All these directories are ignored by Git. Keep `apps/desktop/Cargo.lock` in source control.

To try another pack without changing the shortcut, run `apps/desktop/target/release/edinmap /absolute/path/to/edinburgh`. A missing file, invalid checksum or incompatible pack requires a fresh extraction from the matching release. Keep the previous version intact until verification succeeds.

## Explore

The [district guide](districts.md) lists 31 saved street views, how local styles and street furniture are chosen and which details still need visual review.

Both apps open in **3D buildings** looking north over Edinburgh Castle. Select the blue layers icon next to the title or press **R** to reset the camera and layers. The opening, toolbar order, icons and search settings come from the [shared interface files](../README.md#map-data). No network connection is needed on desktop once the pack is installed.

| Action          | Desktop controls                                                                                                                                                                                                                                                                                            |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browse the map  | Drag or use arrow keys to pan at a fixed camera altitude. Right-drag or Control-drag to rotate and tilt. Click the compass to face north.                                                                                                                                                                   |
| Change scale    | Pinch or scroll to zoom towards the pointer. Double-click or use + and − to zoom at the centre. **Home** fits the city. **2D** looks straight down. **3D** restores tilt. **R** restores the opening view.                                                                                                  |
| Jump            | Click the map to centre the ring. Use the magnifying glass beside the title for an offline street or place search. Select a result or press Enter.                                                                                                                                                          |
| Inspect terrain | **Layers** changes between buildings, slope and elevation. You can hide names and change terrain exaggeration on heat maps. **Measure** followed by two clicks shows distance, rise, signed grade and a ground profile. Measurements always use unscaled terrain. They can refine as detailed cells arrive. |
| Walk            | Click the walking figure to start at the ring or the nearest clear spot within 60 m. Move with WASD, arrows or the drag pad. Hold Shift to run. Walking follows the current level through crossings and slows uphill. The profile samples up to five metres each side, stopping at walls or sudden drops.   |
| Camera          | While walking, select **Camera**, scroll up or press **C**. Drag or use the arrow keys to aim. Pinch, scroll, use + and − or select a lens from 0.5× to 50×. **G** toggles the grid. Press **Space** or click the shutter.                                                                                  |
| Fly             | Click the drone. WASD moves relative to the flight heading, Q descends, E climbs and Shift speeds up. The left and right arrows steer. Drag or scroll to look around independently. **F** faces the flight heading again. The HUD shows altitude above ground, heading and camera bearing.                  |
| Look and return | Drag to look while travelling. Tab switches between walking and flying. **Back to map**, M or Escape returns to your current location with the previous zoom and layers. Escape first closes an open panel.                                                                                                 |

Taking a picture pauses walking. Select **Save** to write a PNG to `~/Pictures/Edinmap`. The photo includes map attribution and excludes the handset, HUD and grid. **Retake** or Escape returns to the viewfinder. The thumbnail reopens the last photo until you take another or quit. **Done** or **C** returns to walking. From the live view, Escape also closes the camera.

Open the sliders at top right for graphics, walking speed, eye height and saved views. Select **Gardens railway** to check rails and sleepers between the castle and Waverley. Select **Holyrood** for the [Royal Mile façade pilot](royal-mile.md), **South Bridge** to walk north above Cowgate, **Castle façade** for the rebuilt north wall or **Forth** for the bridges. F3 shows frame time, FPS, visible data and estimated GPU buffer and texture sizes. These exclude driver overhead, CPU allocations and other applications. Apple silicon uses unified memory.

**View distance** defaults to 12 km in both modes. It can be set between 2 and 30 km. The survey boundary and terrain still limit the actual view. Visibility has no fog fade. **Full detail radius** controls the nearest 48 cells at most. Beyond those cells, and while they stream in, the renderer draws a lighter mesh from the same pack. An existing distance preference carries over as the full detail radius. In the buildings map, window detail depends on the amount of wall visible per pixel. Zoom in to reveal windows, masonry, paving and road markings. The façade distance slider controls walking and drone views only.

| Preset | Full detail radius | Walk / drone façades | Maximum render scale | Local shadows |
| ------ | -----------------: | -------------------: | -------------------: | ------------- |
| Low    |              500 m |                 80 m |                  65% | Off           |
| Medium |              850 m |                300 m |                  85% | On            |
| High   |            1,250 m |                500 m |                 100% | On            |
| Ultra  |            1,900 m |                900 m |                 100% | On            |

**Adaptive graphics** defaults to **Balanced** with a 60 FPS target. The preset caps detail. Balanced drops glass reflections, then local shadows and contact shading, then distant façade detail in travel views before reducing resolution. Quality tolerates longer frames and keeps at least 85% scale where the preset allows. Performance lowers resolution sooner. Detail recovers gradually. The 24–120 FPS target does not cap refresh rate. The skyline, view distance, movement, collision surfaces and terrain samples remain independent. Turn off adaptation for fixed settings. The three lighting options are individually switchable. Glass uses a sky approximation and contact shading is approximate. F3 reports active scale and frame timing. Preferences live under `~/Library/Application Support/Edinmap/`.

### Check visibility and performance offline

```sh
viewer=apps/desktop/target/release/edinmap
"$viewer" .review/edinburgh --check-map .review/map-check Holyrood
"$viewer" .review/edinburgh --benchmark 60 20 high Holyrood
"$viewer" .review/edinburgh --benchmark 30 20 low Holyrood
npm run ci:offline -- browser tests/mile.spec.ts --headed
"$viewer" .review/edinburgh --snapshot .review/rail.ppm "Gardens railway" 12
"$viewer" .review/edinburgh --snapshot .review/castle.ppm Castle 12
"$viewer" .review/edinburgh --snapshots .review/new-views 12
"$viewer" .review/edinburgh --profile all 12
"$viewer" .review/edinburgh --profile all 12 low
"$viewer" .review/edinburgh --profile Castle 30
```

The map check opens a native window, exercises pan, Home, terrain layers, measurement, search display and travel transitions, and captures twenty-one PPM files with the controls in a new directory. A saved walking view such as Holyrood adds three more captures showing the map, walking view and settings. It checks that looking around during flight preserves the travel heading, opens the walking camera, clicks the 2× lens and shutter, writes a clean PNG inside the check directory, and retakes and exits. It verifies that mouse and keyboard pans keep the camera level across tile loads. Compare `district.ppm`, `block.ppm` and `close.ppm` at 680, 280 and 100 m with a 230 m travel cutoff. Windows should be visible in all three views. Keep the window untouched during the check. Verify physical trackpad feel separately.

Each snapshot runs the scene through the same egui texture presentation as the window, without the controls. At native scale, the check fails if any output channel differs from the scene by more than two 8-bit levels. The batch writes numbered PPM files in manifest view order to a fresh directory. The profiler changes yaw over 20 warmup and 120 timed frames per view and waits for GPU completion. High uses 1280 × 800. The Low simulation uses 1534 × 988, corresponding to 65% of a 2360 × 1520 window. Loaded-frame timings exclude tile loading, window presentation and the interactive UI. Use the separate window benchmark for interactive checks.

## Build city data

This section is for maintainers. Use the [web data setup](city.md#rebuild-the-assets) and matching fifteen Phase 5 ground TIFFs in `.city-cache/` or `CITY_CACHE`. Run from the source root. Output must be a fresh directory. For full packs, the navigation compiler reads the verified Scotland OSM extract from the same cache. It uses the pipeline Python environment under `.city-cache/venv` by default. Set `CITY_PYTHON` to override the interpreter.

```sh
npm ci
npm run city:ensure
npm run city:pack -- .review/pilot --pilot --base
npm run city:pack -- .review/base
```

To build on a second machine without Python, first make a fresh local folder and run `node tools/navigation.ts .review/nav-input` on the machine with the verified inputs. Prepare the [street furniture extract](districts.md#rebuild-and-verify-offline) as well. Copy both with the build inputs and set `CITY_NAVIGATION=.review/nav-input` and `CITY_FURNITURE=.survey-input/furniture.json` during packing. Use matching source, data and tools on both machines. Compare the completed files with a clean build before installation.

The four-cell `--pilot` omits the Royal Mile upgrades. Use the full export for corridor work. The default full build adds procedural relief on four selected buildings, the Royal Mile pilot and citywide architecture, trees and street furniture. Add `--no-districts` to retain just the earlier detailed pilot. The `--base` option omits all extra relief. The optional photo pass uses [Michael D Beckwith’s CC0 castle exterior](https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_Exterior.jpg). Download the original once and keep it in the ignored input cache. The [recipe](../cities/edinburgh/castle-photo.json) records the file digest, annotated search regions, licence and source. The lockfile pins the decoder. No training, model weights or random seed are involved.

```sh
curl -fL https://upload.wikimedia.org/wikipedia/commons/5/5b/Edinburgh_Castle_Exterior.jpg -o .city-cache/Edinburgh_Castle_Exterior.jpg
node tools/audit-inputs.ts --castle-photo
node tools/relief.ts .review/relief
CITY_BASE_PACK=.review/base npm run city:pack -- .review/edinburgh --relief=.review/relief
npm run city:verify -- .review/edinburgh
node tools/check-heights.ts .review/edinburgh
apps/desktop/target/release/edinmap .review/edinburgh --verify
node tools/routes.ts .city-cache/replay.json
apps/desktop/target/release/edinmap .review/edinburgh --replay .city-cache/replay.json
apps/desktop/target/release/edinmap .review/edinburgh --benchmark 30 60
apps/desktop/target/release/edinmap .review/edinburgh --benchmark 60 60
```

The audit requires the full cache of 383 raw inputs. It checks inventory counts, file sizes, hashes, source URLs, licence records and credit lines. The optional photo flag checks the extra original too. For a direct build, replace `--relief=.review/relief` with `--castle-photo`. The separate relief step saves the mesh, measured rows, recipe and tool digests. Inspect these before reusing the result. The packer checks the mesh against the measurements without reading any image. For repeatability, run the relief step again with a new folder and compare both mesh files.

Use the reuse option only for the same source revision and toolchain. For comparison, `CITY_BASE_PACK=.review/edinburgh npm run city:pack -- .review/plain --base` recompiles all affected cells without relief. Verify both packs using the commands above. Omit it for a full fresh build. The pass checks original tile hashes and rebuilds the six corridor cells, castle, special bridge cells and any cells invalidated by [district changes](districts.md#rebuild-and-verify-offline). Do a clean build if any inputs or code affecting other cells changed. It fits the two vertical edges of each of twelve openings in a single oblique view, then projects the horizontal estimates onto mapped wall segments of building 82599952. The storeys, recess depth, roof and masonry remain estimates. A [second, north-west view by Bill Henderson](https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_from_Princes_Street_Gardens_-_geograph.org.uk_-_222009.jpg) supports the general roof and dormer arrangement. The prominent projecting central gable, lower defensive wall and chimneys remain simplified. The image was used only for visual comparison. Source pixels never become model textures. Review other providers individually for permitted processing, derivation, attribution and redistribution before adding a recipe. A public image URL alone does not establish those rights.

## Data contract and release checks

The index records format 1, city, survey origin, CRS, metre grid, north extension, revision of the web manifest, views, surface overrides and file hashes. Each cell stores a digest of ordered building IDs and street records. Gzip-compressed EDM1 tiles contain a little-endian metadata length, collision JSON, row-delta centimetres modulo 65,536 (valid elevations −100 to 555.35 m) at 0.5 m centres, RGB565 street colours, land classes and triangle vertices. Each vertex has three float coordinates, packed material and colour, and two float UVs. Survey voids use a zero fallback. The renderer samples a 2.5 m terrain mesh. Most pavements and road markings use a draped vector-derived surface. Bridges and special crossings have separate geometry. The north bank beyond the survey is estimated from the same web mask. The offline edition omits satellite imagery and live layers. The detailed build includes tree and fixture collision data across Edinburgh. The [Royal Mile corridor](royal-mile.md) retains its own street survey.

The citywide export records five additional files and their SHA-256 digests. Preserve all five alongside the matching index. Older packs and four-cell pilots can still run with the original near layer alone. They lack the new offline search and railway data.

- `kit.bin` (KIT1) holds a single model library for trees, street furniture and façade details. Each detailed cell carries placement transforms and pedestrian obstacles. This layer is optional in older and comparison packs.
- `horizon.bin` (HZN1) holds one indexed mesh per cell in row order. Buildings reuse the detailed tile geometry with small trim triangles removed. Terrain samples the same LiDAR at 12.5 m and averages land colours. Camera frustum tests use the bounds of each mesh. The GPU draws a cell at only one resolution at a time.
- `streets.bin` (STR1) stores ordered paths and paint operations generated by the shared street painter. A macOS worker uses Core Graphics to rasterise a 64 m square at 2048 × 2048 pixels near the camera. The resulting 3.125 cm pixel spacing controls drawing precision. Survey and mapping accuracy remain limited by the source data. Both layers derive entirely from the credited offline sources.
- `map.bin` (MAP2) holds the shared opening camera, OSM street and place names, a 12.5 m terrain overview and a 5 m network mask for distant roads and railways. The viewer uses detailed local LiDAR when available. Local slope colours use the web map’s ten-metre sampling span. Distant slopes use coarser mesh normals.
- `rails.bin` (RLY1) holds compressed per-cell rail geometry compiled with the same track builder as the web app. The index records the source digest of `tracks.dat`, path and segment counts and the search index size.

Run `npm run ci:offline` from the project root with the local data and dependencies prepared. Keep live service checks separate. The route replay compares web and native paths across stairs, slopes, bridge decks and underpasses. The benchmark opens a real window. Its optional arguments select the target FPS (24–120) and duration in seconds (20–90). A quarter of the run is walking and the rest is flight. The default is 60 FPS for 20 seconds. A third argument selects `low`, `medium`, `high` or `ultra`. An optional fourth names a walking view and matches the web visibility limit of 10 km. The benchmark uses a 1280 × 800 viewport. Browser frame callbacks include display pacing and cannot establish a GPU speed advantage. Keep the window focused during measurement. Report hardware assumptions separately from measured results. Watch peak memory, streaming frames and slow frames during sustained use. A short run on faster hardware cannot certify minimum hardware.

After review, run `tools/release.sh .review/new-release` from a clean checkout. For an uncommitted local rehearsal, set `SOURCE_SHA256` to the SHA-256 digest of the exact source archive used for the build. The script records the source identifier and asset sizes, prepares local files from `.review/edinburgh` and verifies their hashes. The script has no publishing step. It stages the machine-readable database, credits, city index, checksums and city parts under the [GitHub release limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). Keep the derived database available with its [ODbL 1.0 terms](https://opendatacommons.org/licenses/odbl/1-0/), source records, modifications and [attribution](../public/city/credits.txt). Review all source terms before publication. Attach the approved data files to the matching source tag. Keep raw inputs, credentials, executables, caches and local build directories out of the release.

For a web restore, extract `web-v1.tar` in an empty directory and pass its `v1` directory to `npm run city:download -- /path/to/v1`. Every asset must match the checksums in the checkout.
