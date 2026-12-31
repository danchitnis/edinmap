# Offline Edinburgh on macOS

This is a local review build. It uses Rust, winit, egui, WGSL and native wgpu with Metal. There is no browser, JavaScript runtime or content service in the viewer. The same wgpu code can support other graphics backends later. A direct Metal renderer would provide finer control of Apple-specific features at the cost of separate rendering work for other platforms. The estimated starting point for an 8 GB M1 is Performance, adaptive graphics on and a 30 FPS target. Actual M1 performance and other platforms are untested.

## Install from matching source and data

If you have already built the app, double-click **Edinmap.app** in the repository root or run `open Edinmap.app` from there. Quit and reopen the app after rebuilding to use the updated version.

1. Get the tagged source archive or clone the repository and check out the corresponding tag. Install Xcode Command Line Tools and a current stable [Rust toolchain](https://rustup.rs/).
2. Download all `edinburgh-v1.tar.*` parts and `SHA256SUMS` manually from the same GitHub Release. The data files are separate from the source. Keep each release in a new directory. The following commands assume the downloads are in a `downloads` subdirectory of the source root.
3. Build and check the files before starting. Cargo needs network access on first use to obtain the locked dependencies. Once the checkout's cache is populated, use `CARGO_NET_OFFLINE=true tools/local-app.sh` for an offline build.

```sh
set -e
(cd downloads && grep '  edinburgh-v1\.tar\.' SHA256SUMS | shasum -a 256 -c -)
mkdir -p build/desktop
test ! -e build/desktop/edinburgh && test ! -L build/desktop/edinburgh || { echo 'Existing pack found. Use a fresh checkout.' >&2; exit 1; }
cat downloads/edinburgh-v1.tar.* | tar xf - -C build/desktop
tools/local-app.sh
build/desktop/target/release/edinmap build/desktop/edinburgh --verify
open Edinmap.app
```

Run `tools/local-app.sh` again after native source changes. It builds and signs `build/desktop/Edinmap.app` locally and creates a relative shortcut at the repository root. The installer embeds the verified map inside the app. Native rebuilds reuse that edition. A Finder launch fails if the embedded map is missing. To replace it, install a verified [street edition](streets.md). Run `Edinmap.app/Contents/MacOS/Edinmap --verify` to verify the active default map. Git ignores the app, city pack and shortcut. The ad hoc signature is only for local use.

The Finder and Dock icon comes from [Edinmap.svg](../apps/desktop/Edinmap.svg). After an artwork change, the build uses AppKit and `iconutil` from the macOS developer tools to regenerate the icon before signing. Only the editable source and build scripts belong in Git.

For individual Rust commands, use `tools/cargo.sh` from the repository root, for example `tools/cargo.sh test --release --locked --offline`. The build and offline CI use this same wrapper. It runs in `apps/desktop`, keeps compiled files in `build/desktop/target/`, uses `.city-cache/cargo/` for dependencies and `build/desktop/work/rust-tmp/` for temporary files, and prefers a local toolchain in `.city-cache/rustup/` when installed. All these directories are ignored by Git. Keep `apps/desktop/Cargo.lock` in source control.

To try another pack without changing the shortcut, run `build/desktop/target/release/edinmap /absolute/path/to/edinburgh`. A missing file, invalid checksum or incompatible pack requires a fresh extraction from the matching release. Keep the previous version intact until verification succeeds.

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

Open the sliders at top right for graphics, walking speed, eye height and saved views. Select **Gardens railway** to check rails and sleepers between the castle and Waverley. Select **Holyrood** for the [Royal Mile façade pilot](royal-mile.md), **South Bridge** to walk north above Cowgate, **Castle façade** for the rebuilt north wall or **Forth** for the bridges.

Both apps open paused at Edinburgh solar noon on 21 June 2026 (13:15 BST). Select the clock in the top-right toolbar to show or hide the controls. Closing the panel keeps the chosen time and playback mode. Edit the date and time or drag the slider to pause at a specific moment. **▶** advances at 60×, 600× or 3600×. **Live** follows the current Edinburgh time. Photos lock the sky at the shutter instant. Shared links leave the recipient’s clock and graphics alone.

**F3** toggles live statistics. The HDR line reports the active display path. **HDR ON · Metal EDR 1.20×** means highlights can reach 1.20 times standard white at the current brightness. **HDR OFF · No headroom** means macOS currently provides no extra brightness. **HDR OFF · Tone-mapped SDR** keeps HDR scene lighting on a standard output. **HDR OFF · SDR** uses standard lighting and output.

Click FPS to collapse the list, click a row to pin a setting and press Escape to unpin. The bars show rolling milliseconds relative to the display budget. CPU and GPU overlap. The scene includes materials, sky, foliage and lamps. GPU effects includes screen-space reflections, indirect illumination and glow. GPU shadows adds the active cascades. Cached shadow frames contribute zero to the mean. Hover for the last shadow update, or hover over FPS for display wait and approximate GPU allocation. Missing timer data is labelled.

| Profile | Full detail radius | Walk / drone façades | Maximum scale | Lighting |
| --- | ---: | ---: | ---: | --- |
| Performance | 650 m | 160 m | 70% | Sky reflections and cached district and city shadows |
| Balanced | 925 m | 310 m | 82% | Blender landmarks and foliage with lighter reflections and shadows |
| Ultra | 1,250 m | 500 m | 100% | Level 2 reflections and indirect light |
| Cinematic | 1,900 m | 900 m | 100% | Fixed high sampling |
| Custom | Adjustable | Adjustable | Adjustable | Individual sliders from 0 to 3 |

Ultra, Balanced and Performance use the chosen adaptive policy while moving. **Automatic** adjusts effects and resolution together. **Resolution first** preserves effects until scale reaches its minimum. **Effects first** reduces effect quality first. Cinematic selects **Fixed quality**, which disables adaptation. Moving a slider preserves the policy, including when the profile becomes Custom. Restoring all preset values restores its name. With reflections enabled, adaptive rendering keeps the sky on glass and fades screen-space reflections and distant façade detail as load changes.

Ultra and Cinematic use HDR lighting for the city. The renderer adapts highlights to the current screen’s available brightness. On an SDR screen, it compresses the highlights into the standard range. Labels, map palettes and photos stay at normal brightness. Moving a graphics slider to Custom returns to SDR.

For repeatable comparisons, pause the Edinburgh clock and keep the camera still. At rest the renderer restores the selected scale and effect levels after 350 ms. An arrow shows a temporary override, and an ellipsis beside **Detail m** indicates tile loading. That slider changes the radius of full-detail tiles. It can leave a nearby street unchanged when new tiles are behind buildings. Above a map distance of 6.5 km the full-detail radius is 400 m. **Façades m** controls the distance for individual façades during walking and flight. **Stars**, **Lamps** and **Glow** take effect after dark.

Run `build/desktop/target/release/edinmap build/desktop/edinburgh --check-graphics` with a matching light field to check the Marchmont slider transitions. The command checks for an exact return to the same RGB values after changing settings and reloading tiles. It uses in-memory settings and fixed noon and evening views. It also tracks a Royal Mile pane through 48 frames at varying render scales and checks for duplicate windows. Set `EDINMAP_CHECK_VIEWS=1` to compare adaptive and fixed sky reflections at every saved viewpoint. The offline `--verify` pass checks the window materials in the Edinburgh tiles and bay model.

Settings live under `~/Library/Application Support/Edinmap/`. View distance covers 2–30 km, with at most 48 full detail cells. Quality does not change collisions, paths or elevation.

On macOS, `tools/local-app.sh` caches lighting by the SHA-256 of `city.json`, including every native tile hash. On a cache miss, a ray-tracing capable Metal device can generate it from the existing HZN1 terrain and buildings and the exported street and KIT1 lamp locations. A matching cache from another Mac works as well. The viewer checks the city revision and horizon digest. Without a matching field it reports “Local lights only” and uses lamps from loaded tiles.

The field stores sky occlusion, a directional estimate for diffuse bounce and unobstructed lamp contributions on a 3.125 m grid. The viewer loads it and the surveyed lamp heads before the first draw. Static rays exclude individual trees and street furniture. Four cached shadow maps follow the sun or moon, with detailed foliage in the inner views. **Haze** adjusts atmospheric scattering and **Glow** controls the spread of bright lights. Both range from 0 to 3. After dark, the [bloom filter](../apps/desktop/src/render/bloom.rs) isolates bright light, reduces the contribution of reflective surfaces and blends three progressively softer images. It reuses targets at ¼, ⅛ and ¹⁄₁₆ of each dimension, about 2.9 MiB in total at 3840 × 2400. Distant windows use average occupancy as individual panes become smaller than a pixel.

[Landmark lighting](landmark-lighting.md) uses the same positions and event dates in both apps. Select **Castle** at 20:00 on 21 December 2026 for the warm wash or on 30 November 2020 for blue. **Lamps** controls these lights. On Mac, the build also packages a separate Metal visibility field and reflected views of the Forth Bridge. The graphics check covers the castle from the ground and in flight, and checks the bridge reflection when that field is present.

For a native lighting check, run `build/desktop/target/release/edinmap build/desktop/edinburgh --lighting-views build/checks/skyline/sample 12`. Set `EDINMAP_HORIZON_ONLY=1` with a separate output directory to repeat a night view after a time change without any detailed tiles. Set `EDINMAP_NO_SHADOWS=1` for matching December noon controls.

The web graphics button is the monitor icon in the top-right toolbar. The browser uses smaller local light and detail budgets. Street staging exports lamp heads automatically. For release builds, regenerate the web lamp asset from the verified native pack after changing lamp geometry. Keep generated binaries out of Git. The expected compressed digest lives in `cities/edinburgh/pipeline/lamps.json`. Check the fixture count and update it when adopting a changed district pack.

```sh
tools/cargo.sh build --locked --release
build/desktop/target/release/edinmap build/desktop/edinburgh --export-lights public/lamps.bin
```

For repeatable native captures set `EDINMAP_TIME` to Unix UTC seconds, for example `1782043200` for 21 June 2026 at 13:00 BST, and `EDINMAP_PROFILE` to performance, balanced, ultra or cinematic. Use `EDINMAP_FULLSCREEN=1` or `EDINMAP_NO_STATS=1` for the window benchmark. The inspection-only views `Ross Fountain` and `Wooded path` work with `--snapshot` without changing the 42 saved cameras. The standalone `swift tools/metal-light-check.swift build/desktop/edinburgh Holyrood build/checks/rays.ppm` experiment traces the loaded building triangles in nine cells. It excludes terrain, instanced models and the full material pass.

### Blender detail

Balanced, Ultra and Cinematic use the [shared Blender materials and landmarks](blender-materials.md). The installer embeds both files before signing. Performance keeps procedural surfaces. To review the near detail, use `--snapshot` with `Meadow Walk`, `EFI`, `McEwan Hall`, `Old College` or `Surgeons Hall`. The Royal Mile passage linings follow the existing collision openings.

### Check visibility and performance offline

```sh
mkdir -p build/checks
viewer=build/desktop/target/release/edinmap
"$viewer" build/desktop/edinburgh --check-map build/checks/map-check Holyrood
"$viewer" build/desktop/edinburgh --benchmark 60 20 ultra Holyrood
"$viewer" build/desktop/edinburgh --benchmark 30 20 performance Holyrood
npm run ci:offline -- browser tests/mile.spec.ts --headed
"$viewer" build/desktop/edinburgh --snapshot build/checks/rail.ppm "Gardens railway" 12
"$viewer" build/desktop/edinburgh --snapshot build/checks/castle.ppm Castle 12
"$viewer" build/desktop/edinburgh --snapshots build/checks/new-views 12
"$viewer" build/desktop/edinburgh --profile all 12
"$viewer" build/desktop/edinburgh --profile all 12 low
"$viewer" build/desktop/edinburgh --profile Castle 30
```

The map check opens a native window, exercises pan, Home, terrain layers, measurement, search display and travel transitions, and captures twenty-one PPM files with the controls in a new directory. A saved walking view such as Holyrood adds three more captures showing the map, walking view and settings. It checks that looking around during flight preserves the travel heading, opens the walking camera, clicks the 2× lens and shutter, writes a clean PNG inside the check directory, and retakes and exits. It verifies that mouse and keyboard pans keep the camera level across tile loads. Compare `district.ppm`, `block.ppm` and `close.ppm` at 680, 280 and 100 m with a 230 m travel cutoff. Windows should be visible in all three views. Keep the window untouched during the check. Verify physical trackpad feel separately.

Each snapshot runs the scene through the same egui texture presentation as the window, without the controls. At native scale, the check fails if any output channel differs from the scene by more than two 8-bit levels. The batch writes numbered PPM files in manifest view order to a fresh directory. For the Castle map use `--profile "Castle map" 2`. Set `EDINMAP_PROFILE_4K=1` for 3840 × 2400. See [frame costs](frame-times.md). The profiler changes yaw over 20 warmup and 120 timed frames per view and waits for GPU completion. By default all profiles use 1280 × 800 for this comparison. The legacy low-resolution simulation uses 1534 × 988, corresponding to 65% of a 2360 × 1520 window. Loaded-frame timings exclude tile loading, window presentation and the interactive UI. Use the separate window benchmark for interactive checks.

## Build city data

This section is for maintainers. Use the [web data setup](city.md#rebuild-the-assets) and matching fifteen Phase 5 ground TIFFs in `data/edinburgh/inputs/` or `CITY_CACHE`. Run from the source root. Output must be a fresh directory. For full packs, the navigation compiler reads the verified Scotland OSM extract from the same cache. It uses the pipeline Python environment under `.city-cache/venv` by default. Set `CITY_PYTHON` to override the interpreter.

```sh
npm ci
npm run city:ensure
npm run city:pack -- build/staging/desktop/pilot --pilot --base
npm run city:pack -- build/staging/desktop/base
```

To build on a second machine without Python, first make a fresh local folder and run `node tools/navigation.ts data/edinburgh/prepared/navigation` on the machine with the verified inputs. Prepare the [street furniture extract](districts.md#rebuild-and-verify-offline) as well. Copy both with the build inputs and set `CITY_NAVIGATION=data/edinburgh/prepared/navigation` and `CITY_FURNITURE=data/edinburgh/prepared/furniture.json` during packing. Use matching source, data and tools on both machines. Compare the completed files with a clean build before installation.

The four-cell `--pilot` omits the Royal Mile upgrades. Use the full export for corridor work. The default full build adds procedural relief on four selected buildings, the Royal Mile pilot and citywide architecture, trees and street furniture. Add `--no-districts` to retain just the earlier detailed pilot. The `--base` option omits all extra relief. The optional photo pass uses [Michael D Beckwith’s CC0 castle exterior](https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_Exterior.jpg). Download the original once and keep it in the ignored input cache. The [recipe](../cities/edinburgh/castle-photo.json) records the file digest, annotated search regions, licence and source. The lockfile pins the decoder. No training, model weights or random seed are involved.

```sh
curl -fL https://upload.wikimedia.org/wikipedia/commons/5/5b/Edinburgh_Castle_Exterior.jpg -o data/edinburgh/inputs/Edinburgh_Castle_Exterior.jpg
node tools/audit-inputs.ts --castle-photo
node tools/relief.ts data/edinburgh/prepared/relief
CITY_BASE_PACK=build/staging/desktop/base npm run city:pack -- --relief=data/edinburgh/prepared/relief
npm run city:verify
node tools/check-heights.ts build/desktop/edinburgh
build/desktop/target/release/edinmap build/desktop/edinburgh --verify
node tools/routes.ts
build/desktop/target/release/edinmap build/desktop/edinburgh --replay build/checks/replay.json
build/desktop/target/release/edinmap build/desktop/edinburgh --benchmark 30 60
build/desktop/target/release/edinmap build/desktop/edinburgh --benchmark 60 60
```

The audit requires the full cache of 383 raw inputs. It checks inventory counts, file sizes, hashes, source URLs, licence records and credit lines. The optional photo flag checks the extra original too. For a direct build, replace `--relief=data/edinburgh/prepared/relief` with `--castle-photo`. The separate relief step saves the mesh, measured rows, recipe and tool digests. Inspect these before reusing the result. The packer checks the mesh against the measurements without reading any image. For repeatability, run the relief step again with a new folder and compare both mesh files.

Use the reuse option only for the same source revision and toolchain. For comparison, `CITY_BASE_PACK=build/desktop/edinburgh npm run city:pack -- build/staging/desktop/plain --base` recompiles all affected cells without relief. Verify both packs using the commands above. Omit it for a full fresh build. The pass checks original tile hashes and rebuilds the six corridor cells, castle, special bridge cells and any cells invalidated by [district changes](districts.md#rebuild-and-verify-offline). Do a clean build if any inputs or code affecting other cells changed. It fits the two vertical edges of each of twelve openings in a single oblique view, then projects the horizontal estimates onto mapped wall segments of building 82599952. The storeys, recess depth, roof and masonry remain estimates. A [second, north-west view by Bill Henderson](https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_from_Princes_Street_Gardens_-_geograph.org.uk_-_222009.jpg) supports the general roof and dormer arrangement. The prominent projecting central gable, lower defensive wall and chimneys remain simplified. The image was used only for visual comparison. Source pixels never become model textures. Review other providers individually for permitted processing, derivation, attribution and redistribution before adding a recipe. A public image URL alone does not establish those rights.

## Data contract and release checks

The index records format 1, city, survey origin, CRS, metre grid, north extension, revision of the web manifest, views, surface overrides and file hashes. Each cell stores a digest of ordered building IDs and street records. Gzip-compressed EDM1 tiles contain a little-endian metadata length, collision JSON, row-delta centimetres modulo 65,536 (valid elevations −100 to 555.35 m) at 0.5 m centres, RGB565 street colours, land classes and triangle vertices. Each vertex has three float coordinates, packed material and colour, and two float UVs. Survey voids use a zero fallback. The renderer samples a 2.5 m terrain mesh. Most pavements and road markings use a draped vector-derived surface. Bridges and special crossings have separate geometry. The north bank beyond the survey is estimated from the same web mask. The offline edition omits satellite imagery and live layers. The detailed build includes tree and fixture collision data across Edinburgh. The [Royal Mile corridor](royal-mile.md) retains its own street survey.

The citywide export records five additional files and their SHA-256 digests. Preserve all five alongside the matching index. Older packs and four-cell pilots can still run with the original near layer alone. They lack the new offline search and railway data.

- `kit.bin` (KIT1) holds a single model library for trees, street furniture and façade details. Each detailed cell carries placement transforms and pedestrian obstacles. This layer is optional in older and comparison packs.
- `horizon.bin` (HZN1) holds one indexed mesh per cell in row order. Buildings reuse the detailed tile geometry with small trim triangles removed. Terrain samples the same LiDAR at 12.5 m and averages land colours. Camera frustum tests use the bounds of each mesh. The GPU draws a cell at only one resolution at a time.
- `streets.bin` (STR1) stores ordered paths and paint operations generated by the shared street painter. A macOS worker uses Core Graphics to rasterise a 64 m square at 2048 × 2048 pixels when walking. In map mode the texture is 4096 × 4096 pixels and covers 96 to 1,280 metres according to zoom, tilt and aspect ratio. The coarser city texture remains available outside that area. Survey and mapping accuracy remain limited by the source data. Both layers derive entirely from the credited offline sources.
- `map.bin` (MAP2) holds the shared opening camera, OSM street and place names, a 12.5 m terrain overview and a 5 m network mask for distant roads and railways. The viewer uses detailed local LiDAR when available. Local slope colours use the web map’s ten-metre sampling span. Distant slopes use coarser mesh normals.
- `rails.bin` (RLY1) holds compressed per-cell rail geometry compiled with the same track builder as the web app. The index records the source digest of `tracks.dat`, path and segment counts and the search index size.

Run `npm run ci:offline` from the project root with the local data and dependencies prepared. Keep live service checks separate. The route replay compares web and native paths across stairs, slopes, bridge decks and underpasses. The benchmark opens a real window. Its optional arguments select the target FPS (24–120) and duration in seconds (20–90). A quarter of the run is walking and the rest is flight. The default is 60 FPS for 20 seconds. A third argument selects `performance`, `ultra` or `cinematic`. An optional fourth names a walking view and selects the 1280 × 800 viewport with the web visibility limit of 10 km. Omit it to test a normal window or full screen. The benchmark prints the actual drawable size when timing starts. Browser frame callbacks include display pacing and cannot establish a GPU speed advantage. Keep the window focused during measurement. Report hardware assumptions separately from measured results. Watch peak memory, streaming frames and slow frames during sustained use. A short run on faster hardware cannot certify minimum hardware.

After review, run `npm run release:prepare` from a clean checkout. See the [release guide](releases.md) for automatic version selection, local verification, manual Git push, draft upload and publication. Keep the derived database available with its [ODbL 1.0 terms](https://opendatacommons.org/licenses/odbl/1-0/), source records, modifications and [attribution](../public/city/credits.txt). Review all source terms before publication. Attach the approved data files to the matching source tag. Keep raw inputs, credentials, executables, caches and local build directories out of the release.

For a web restore, extract `web-v1.tar` in an empty directory and pass its `v1` directory to `npm run city:download -- /path/to/v1`. Every asset must match the checksums in the checkout.
