# WebGPU pilot results before production integration

**The dedicated skyline pass fixed the 10 km slowdown in the Safari pilot.** It recovered 60 FPS without reducing the draw distance or the number of loaded triangles. For the subsequent migration and restored lighting, see the [full app comparison](webgpu-production.md). The original 612 replays below predate this change.

[WebGPU replay guide](webgpu.md) · [Shared shaders](../shared/shaders/city.wgsl) · [Scenario settings](../apps/web/trial/scenarios.ts)

## Repeated test of the integrated renderer

The skyline suite ran on the same system as the full app measurements (Mac A). It repeated each case three times, alternating the order and keeping the display awake. In each browser 54 replays compared WebGL 2 against the updated WebGPU implementation. Nine additional replays switched WebGPU back to the full street shader for packed geometry while retaining corrected culling. Medians below use those nine matched controls and their updated counterparts. Each GPU measurement uses twelve stationary samples, separate from motion.

| Safari 27.3 at Ultra | Full shader FPS | Skyline FPS | Full shader GPU | Skyline GPU | Motion p95, full → skyline |
| -------------------- | --------------: | ----------: | --------------: | ----------: | -------------------------: |
| Arthur’s Seat, 5 km  |            43.2 |        60.0 |        24.52 ms |     7.79 ms |                 30 → 17 ms |
| Arthur’s Seat, 10 km |            31.0 |        60.0 |        37.83 ms |     9.20 ms |                 44 → 17 ms |
| Fast turn, 5 km      |            58.7 |        60.0 |        26.68 ms |     8.21 ms |                 23 → 17 ms |

The two WebGPU paths had byte-identical starting JPEGs for all three views. At 10 km Ultra the main pass took 76% less GPU time. The updated renderer matched WebGL 2 at about 60 FPS across the three 10 km profiles. Both renderers held roughly 60 FPS during the 20-second walk. None of the 63 Safari replays contained an interval over 100 ms. This run used a visible tab and a 16.5–17 ms median idle interval. The long pauses in the earlier 30 Hz runs did not recur. The skyline change alone cannot explain that difference.

The Royal Mile night view remained slower in Safari at 56.3 FPS and 23 ms p95 on WebGPU versus 60 FPS and 17 ms p95 on WebGL 2. The pilot uses different night lighting. This comparison does not isolate the cause.

Chrome 159 stayed near 120 FPS throughout the same 63 replays, with no frame intervals over 100 ms. Switching from the full street shader to the dedicated skyline shader lowered the median GPU pass from 4.75 to 4.46 ms at 5 km and from 6.06 to 4.98 ms at 10 km. The turn remained at 4.46 ms. The 5 km and turn JPEGs were identical. At 10 km, 221 of 1,024,000 decoded pixels differed in an 18 × 18 pixel area. One pixel changed by more than 10 on any 8-bit colour channel, with a maximum difference of 13. JPEG comparisons cannot establish pixel equality throughout motion.

The second system suspended Safari frame callbacks while locked. Those runs are excluded. Safari ran in a visible tab on the first system. The Chrome measurements for the second system below cover the earlier renderer.

## How the issue was isolated

The packed skyline vertex shader always outputs material kind zero. The pilot was sending it through the full street fragment shader, including canopy discard and local material selection. The new skyline fragment entry skips those branches and retains the same surface lighting, shadows, reflections, lamps and fog. It shares the lighting implementation with the street renderer. The WebGPU driver also now updates world matrices before visibility tests so that each packed cell’s position and scale are respected.

In Safari 27.3 on Mac A, a diagnostic build ran six variants twice, reversing the order on the second round. These were two-second Ultra replays at Arthur’s Seat with 10 km visibility, 1280 × 800 pixels and 4× MSAA. The idle frame interval was 17 ms. The following three variants separate the effect of culling from the effect of the shader.

| Variant                                        | FPS in the two runs | Motion p95, ms | Stationary GPU pass, ms |
| ---------------------------------------------- | ------------------: | -------------: | ----------------------: |
| Original                                       |         34.5 / 34.0 |        42 / 43 |           37.89 / 42.09 |
| Corrected transforms, full shader              |         34.4 / 32.8 |        45 / 48 |           38.87 / 38.67 |
| Corrected transforms, dedicated skyline shader |         60.0 / 60.0 |        17 / 17 |             9.79 / 9.38 |

The two corrected variants submitted the same 365 meshes and 5,395,913 triangles at the sampled view. All four starting JPEGs were byte-identical. This isolates the improvement to the shader path without establishing which compiler or GPU behaviour caused the original cost. The fast path kept the web detail radius, resolution and draw distance intact. The diagnostic sampled only five GPU timings per slow run versus 35–36 per fast run. The integrated runner now reads timestamps in a batch to avoid dropping samples.

## Original comparison on each Mac

Each entry is WebGL 2 → WebGPU. Figures use the median of 81 baseline replays per renderer and system, equally weighting the nine routes, three presets and three rounds. Motion p95 is the median of each run’s 95th percentile frame interval. A smaller value means shorter waits. Ready time starts when the already-loaded script begins and includes loading local city cells.

| Mac and browser    |  Motion FPS | Motion p95, ms |         GPU pass, ms | Ready, ms | Intervals >100 ms, total |
| ------------------ | ----------: | -------------: | -------------------: | --------: | -----------------------: |
| Mac A, Chrome 159  |   120 → 120 |      9.5 → 9.8 |        4.695 → 4.194 | 272 → 255 |                    0 → 0 |
| Mac B, Chrome 159  |     60 → 60 |    17.1 → 17.2 |        1.549 → 1.114 | 341 → 325 |                    0 → 0 |
| Mac A, Safari 27.3 | 29.0 → 28.8 |        35 → 35 | unavailable → 10.156 | 465 → 385 |                398 → 438 |

The Chrome GPU pass fell by 11% on Mac A and 28% on Mac B. These timers sample the stationary starting view after motion and exclude shadow updates. Each browser exposes its own timer API. The renders also differ in shading and lights. The figures describe the two implementations and cannot isolate the effect of switching graphics APIs.

- **Frame pacing.** Chrome ran close to its measured 120 Hz and 60 Hz callback rates. Intervals over 1.5 times the idle cadence numbered 33 → 32 on Mac A and 9 → 10 on Mac B. All occurred on the 20-second walk. The small p95 differences give little reason to expect smoother motion from a switch.
- **Street scenes.** Across the nine Royal Mile runs per renderer, median GPU time dropped from 4.61 to 2.95 ms on Mac A and from 1.33 to 1.25 ms on Mac B. Night lighting is less comparable because the WebGPU pilot lacks landmark floodlights and lamp sprites.
- **Long views.** At 10 km the GPU pass on Mac A barely changed at 5.27 → 5.24 ms. Fast turns showed a small increase on both Macs at 5.28 → 5.57 ms and 3.25 → 3.34 ms. At Performance, both the 5 km and 10 km summit views initially loaded 56 skyline cells and 3.10 million triangles. A longer visibility setting can hit the same geometry budget.

## Where the slow frames occurred

These are **Ultra motion p95 intervals in milliseconds**, using the median of the three repeats for each path. Results for Performance and Cinematic are in the interactive comparison. All 243 baseline pairs matched on initial cell inventory, geometry, sample count, settings, time and dimensions. Streaming and cell arrivals could diverge during movement.

| Route                | Mac A Chrome | Mac B Chrome | Mac A Safari |
| -------------------- | -----------: | -----------: | -----------: |
| City flyover         |    9.2 → 9.8 |  17.2 → 17.3 |      35 → 34 |
| Royal Mile           |    9.6 → 9.7 |  17.3 → 17.2 |      35 → 35 |
| Dean Village         |    9.6 → 9.8 |  17.3 → 17.5 |      35 → 35 |
| Arthur’s Seat, 500 m |    9.7 → 9.8 |  17.1 → 17.4 |      35 → 35 |
| Arthur’s Seat, 5 km  |    9.3 → 9.9 |  17.2 → 17.1 |      35 → 34 |
| Arthur’s Seat, 10 km |    8.5 → 9.9 |  17.1 → 17.1 |     35 → 178 |
| Fast turn            |   8.5 → 10.0 |  17.1 → 17.1 |      34 → 34 |
| Royal Mile at night  |    9.6 → 9.8 |  16.8 → 17.3 |      35 → 35 |
| Sustained walk       |    9.6 → 9.8 |  17.3 → 17.2 |    211 → 220 |

**Safari needs a separate interpretation.** Its callback interval was 33–34 ms before motion during the full run. Both short checks showed 17 ms. A separate 20-second idle page with no map or graphics API showed six pauses over 100 ms, peaking at 231 ms, and switched from roughly 30 to 60 Hz. That makes it unsafe to attribute every stall to drawing. The full baseline walk accounted for 317 of 398 WebGL 2 stalls and 349 of 438 WebGPU stalls. Across presets it averaged 22.9 → 22.1 FPS by median run. Safari provided no WebGL 2 GPU timer.

The 10 km Ultra view warrants investigation. WebGPU p95 ranged from 45 to 214 ms against 35 ms in each WebGL 2 repeat. The WebGPU scene pass alone took 33.9 ms at Ultra, rising to 39.4 ms at the heaviest setting.

**Separate Safari follow-up.** Two additional pairs per route reversed the order between rounds. The 10 km pair with 17 ms idle intervals reached 60.0 → 30.9 FPS, with p95 of 17 → 45 ms and no stalls over 100 ms. The pair with 33 ms idle intervals reached 28.0 → 25.0 FPS. WebGPU took about 36 ms on the main pass in both. The 10 km slowdown persisted under both pacing conditions. The walk changed from 17 to 33 ms pacing between renderers in the first pair, so that pair is inconclusive. The second walk ran at roughly 30 Hz idle for both and reached 22.3 → 24.0 FPS. These eight follow-ups and the idle control are separate from the 612 scheduled replays.

## How far to increase the detail

The heaviest combination tried on Ultra used a 750 m detail radius, a 4096² shadow map, higher canopy masking quality and higher sky reflection quality. It kept Chrome near its display cadence in the three scenes tested. This is the most expensive combination sampled, and it does not establish the limit. The intermediate combination used 500 m and 2048². Foliage changes the canopy cutout, keeping the same tree count.

Across all 42 extra replays per Mac, the worst Chrome p95 was 10.0 ms on Mac A and 18.3 ms on Mac B. Neither Chrome run had any stalls over 100 ms. Safari’s worst p95 was 220 ms. No single extra setting consistently improved frame pacing.

| Mac A Chrome, WebGPU                   |  Ultra 310 m | Combined 500 m | Combined 750 m |
| -------------------------------------- | -----------: | -------------: | -------------: |
| Dean Village, loaded triangles         |       1.80 M |         2.11 M |         2.37 M |
| Dean Village, ready                    |       266 ms |         322 ms |         380 ms |
| Dean Village, buffers + targets        |  81 + 87 MiB |   111 + 99 MiB |  136 + 147 MiB |
| Arthur’s Seat 10 km, loaded triangles  |       5.44 M |         5.54 M |         5.73 M |
| Arthur’s Seat 10 km, ready             |     1,303 ms |       1,336 ms |       1,392 ms |
| Arthur’s Seat 10 km, buffers + targets | 159 + 87 MiB |   168 + 99 MiB |  185 + 147 MiB |
| Sustained walk, motion FPS             |        119.8 |          119.6 |          119.4 |

The 750 m combination added 31% more loaded geometry in Dean Village and only 5% more at the summit. The 4096² shadow texture alone adds 60 MiB relative to Ultra. The table counts live vertex and index buffers after motion plus estimated colour, depth, shadow and street textures. It excludes browser allocations, driver overhead, CPU data, display surfaces and temporary uploads. The triangle count includes both survey meshes and cached geometry outside the camera view.

**Recommendation for a desktop browser trial** — keep Ultra at 310 m by default. Offer 500 m and 2048² as an optional trial on capable Macs. Keep 750 m and 4096² experimental. Preserve the web scene budgets and single shadow map. Leave the desktop bounce pipeline and multiple shadow cascades on desktop.

## Phone and iPad estimates

No mobile device tests were run. These are planning estimates for a 30 FPS target, with the Performance settings, 190 m detail and 512² shadows. They are neither measured frame rates nor model-specific predictions.

| Example viewport and render density before 70% scale | Render size | Estimated textures and targets | Plus typical geometry | Plus long-view geometry instead |
| ---------------------------------------------------- | ----------: | -----------------------------: | --------------------: | ------------------------------: |
| Phone, 390 × 844 at 2×                               |  546 × 1182 |                         39 MiB |               115 MiB |                         132 MiB |
| Tablet, 1024 × 768 at 1.25×                          |   896 × 672 |                         37 MiB |               113 MiB |                         130 MiB |

These estimates allow 32 bytes per pixel for 4× multisampled colour and depth, plus 19 MiB for two 1536² street maps and one shadow map. Geometry uses the Mac Performance median of 76 MiB and the turn’s 93 MiB. Aspect ratio and visible cells can change those figures. The normal web app also selects smaller geometry budgets below 750 CSS pixels. The pilot uses the smaller budgets at Performance on both Macs.

For a sensitivity check, reserve 10 ms of a 33.3 ms frame for work outside the main scene pass. The Chrome Performance median on Mac A was 2.95 ms at 896 × 560, rising to 5.57 ms for the turn. If cost scaled with pixel count, the phone view would allow roughly 6.1× and 3.3× those Mac execution times respectively before using up the remaining 23.3 ms. The tablet would allow 6.6× and 3.5×. These are break-even ratios under an assumed workload, without a measured device speed ratio. Geometry, thermal limits and Safari scheduling could change the outcome substantially.

Start with a pixel cap near 0.6 megapixels, the web low-detail budgets and adaptive resolution. Reduce distant geometry during turns if slow frames persist. Keep extra reflections, 4K shadows and wider detail radii off on mobile. Retain a usable path for browsers without a hardware WebGPU adapter.

## Scope and reproducibility

Use the archived interactive report in `build/checks/webgpu/edinmap-webgpu.zip` for individual route timings, repeat ranges, image pairs and all 14 extra settings and route combinations. The pilot uses a fixed local survey mesh, the existing worker and web scene data. It excludes live imagery, adaptive terrain loading, the full interface and network costs. The production integration followed this pilot.

The trial used the public Edinburgh city manifest with SHA-256 `ae14aa677365e592ca7bf80df65fd0f31b258274dc1d4c4034d451103d434033` on the `web-webgpu` branch based on `4798487432`. It ran 486 baseline replays and 126 extra-detail replays. The later scene selectors and Replay button are for manual preview only.

The native Holyrood snapshot at a fixed clock was byte-identical before and after extracting the desktop WGSL. This check used the local analytic lamp fallback. Use the trial command for the WebGPU preview.
