# Full app WebGPU results

**WebGPU improves long views in Chrome and keeps most Safari routes near 60 FPS.** At Ultra, Chrome rose from 66.0 FPS with WebGL 2 to 91.7 FPS with the revised renderer at 10 km. Safari reached 59.1 FPS there and 60.1 FPS at night. Typical street walks already ran near each browser's display limit.

**The Safari flyover still regressed.** It ran at 44.7 FPS against 52.0 FPS with WebGL 2, with six pauses longer than 100 ms across three runs. The typical frame and even the p95 hide these pauses. First draw also took longer at Ultra, by 21 ms in Safari and 37 ms in Chrome. Investigate loading pauses during fast camera motion before increasing scene complexity.

Keep adaptive quality enabled. The web version shares the desktop city shaders, keeps a single shadow map and limits close detail. Leave the 750 m and 4096² experiments in the replay tool. The results below cover the local migration on `web-webgpu`. The public site was unchanged.

## Ultra motion results

GL2 and GPU are the paired WebGL 2 and initial WebGPU builds. The revised build ran separately. Each cell shows median FPS and p95 frame interval in ms across three runs. Higher FPS and lower p95 are better.

| Route            | Safari GL2 | Safari GPU | Safari revised |   Chrome GL2 |   Chrome GPU | Chrome revised |
| ---------------- | ---------: | ---------: | -------------: | -----------: | -----------: | -------------: |
| Flyover          |  52.0 / 56 |  36.9 / 68 |      44.7 / 52 |  94.1 / 19.2 |  97.6 / 18.1 |   106.6 / 14.8 |
| Royal Mile       |  60.0 / 19 |  60.0 / 19 |      60.0 / 18 | 120.0 / 10.1 | 120.0 / 10.2 |   120.0 / 10.2 |
| Dean Village     |  60.0 / 19 |  60.3 / 19 |      60.1 / 19 |   120.0 / 10 | 120.0 / 10.1 |   120.1 / 10.1 |
| Summit 500 m     |  59.6 / 19 |  60.2 / 19 |      59.9 / 19 |  120.0 / 9.5 | 120.1 / 10.1 |   120.0 / 10.2 |
| Summit 5 km      |  60.0 / 19 |  42.3 / 30 |      59.9 / 20 |  87.8 / 13.9 |  95.3 / 12.5 |   119.9 / 10.1 |
| Summit 10 km     |  59.9 / 20 |  34.1 / 37 |      59.1 / 22 |  66.0 / 18.4 |  75.2 / 16.4 |    91.7 / 13.1 |
| Royal Mile night |  60.0 / 18 |  37.1 / 34 |      60.1 / 18 |  120.0 / 9.9 | 120.0 / 10.1 |    120.0 / 9.9 |
| Fast turn        |  60.0 / 21 |  46.5 / 37 |      59.9 / 24 | 100.9 / 13.1 | 114.8 / 11.5 |     120.0 / 11 |
| Sustained walk   |  59.6 / 18 |  60.0 / 18 |      60.0 / 18 |   120.0 / 10 | 120.0 / 10.2 |   120.0 / 10.2 |

## What was compared

The full map ran on the first system from the pilot (Mac A) with a visible Safari 27.3 tab or headed Chrome 159, one at a time. Chrome normally delivered about 120 callbacks per second and Safari about 60. Treat results near those limits as display constrained. The second system lacked an active display for Safari. Its earlier Chrome measurements are in the [pilot report](webgpu-results.md) and are excluded here.

The paired test covered nine routes, three quality profiles, three repeats, two renderers and two browsers, for 324 runs. Each pair used the same city manifest, survey files, clock, path, effective resolution and fixed quality policy with F3 hidden. The renderer order reversed for round two. We checked the loaded cells, draw counts, quality settings and resolution at the start of motion. All 162 pairs matched and reported zero failed city cells at the start. The two renderers use different lighting and materials, so matching inputs still produce different pixels.

A separate 96-run WebGPU follow-up measured the revised code. It included three repeats of every Ultra route, Performance at night, on the Royal Mile, during the turn and at 10 km, and Cinematic at night and at 5 and 10 km. The follow-up was run after the paired comparison. All 96 starting inventories, draw counts and settings matched their paired counterparts. Treat its differences as evidence about the combined changes. It does not isolate any one optimization.

- Instrumented copies of the built app used the regular UI, tile workers, adaptive terrain scheduler, city data, masks, shadows, lamp sprites and landmark lights. The harness drove scripted camera poses in the app after opening a shared view. Streets and collision behavior were also exercised separately in functional tests. This benchmark used local Phase 5 LiDAR range responses, a synthetic 512 px detail photo where requested and no external labels. It measures local rendering and streaming. Network latency and live aerial providers can change user experience.
- The drawing area was 1280 × 800 CSS pixels at 1×. Performance rendered at 896 × 560. The other profiles rendered at 1280 × 800. Daytime used the opening clock, 21 June 2026 at 13:15 Edinburgh time. Night used 21 December at 20:00. The summit turn used 5 km visibility. The short paths lasted three seconds each. The sustained path ran for twelve seconds, moving out and back along the Royal Mile.
- A run waited for the initial walk transition and at least five consecutive settled frames. Stationary GPU samples came before movement, outside the timing window. They cover the main scene pass. Timing reads were asynchronous and can miss samples. Movement intervals use successive frame submissions and include pacing, CPU work and waits for the GPU. They do not measure screen presentation or input latency. Hidden runs were rejected.
- Four direct canvas screenshots from Safari returned black. The same views were recaptured via GPU readback with matching initial inventories, settings and draws. Their original timings were retained. The revised camera uses an explicit texture copy and waits for the buffer to be mapped before writing credits and encoding the JPEG. The 50× Castle export in Safari measured 2400 × 1593 and returning to the walk restored 500 m visibility.
- The exact paired builds and the interactive report are local under `build/checks/webgpu/`. Open `production/index.html`, inspect `production/runs.csv` or extract `production.zip` for the images and JSON records. For the WebGPU-only replay tool, source layout and rollback procedure, see [the implementation guide](webgpu.md). The standalone replay uses fixed terrain and has different costs.

## Interpreting the results

A 60 FPS display allows about 16.7 ms per frame and 30 FPS allows 33.3 ms. For each run the frame rate is the number of motion intervals divided by elapsed time. Each p95 is the 95th percentile of that run's intervals. Tables use the median of the three repeat values for a given route, except where they explicitly pool intervals. The initial and revised WebGPU builds differ in lighting work, terrain shading, camera readback and the handling of distant façades. The final renderer bounds street lamp and floodlight work using spatial grids, removes the canopy path from packed walls and skips survey gradient work in dynamically lit terrain. It keeps the same profile radii and shadow map sizes.

## Repeat variation, loading and GPU time

The range spans the lowest and highest Ultra FPS across repeats. The stationary scene cost is the median of per-run GPU medians in milliseconds, measured separately. The last column counts all intervals over 100 ms across three runs. Safari had no GPU timer for WebGL 2. The three numbers in each group are WebGL 2, initial WebGPU and revised WebGPU, in that order.

| Browser and route         | FPS ranges                              | Stationary GPU ms | Frames over 100 ms |
| ------------------------- | --------------------------------------- | ----------------- | ------------------ |
| Safari · Flyover          | 52.0–54.0 / 33.6–37.0 / 38.9–45.2       | — / 27.5 / 21.0   | 0 / 7 / 6          |
| Safari · Royal Mile       | 60.0–60.0 / 60.0–60.5 / 60.0–60.5       | — / 11.2 / 11.2   | 0 / 0 / 0          |
| Safari · Dean Village     | 60.0–60.0 / 59.9–62.5 / 59.8–60.4       | — / 13.5 / 14.2   | 0 / 0 / 0          |
| Safari · Summit 500 m     | 59.6–60.0 / 60.0–60.8 / 59.9–59.9       | — / 13.1 / 8.8    | 0 / 0 / 0          |
| Safari · Summit 5 km      | 59.9–60.0 / 29.4–44.0 / 59.3–59.9       | — / 26.5 / 13.9   | 0 / 2 / 0          |
| Safari · Summit 10 km     | 59.9–60.0 / 23.3–35.1 / 59.0–59.4       | — / 36.1 / 16.0   | 0 / 3 / 0          |
| Safari · Royal Mile night | 60.0–60.0 / 37.0–37.6 / 60.1–60.7       | — / 29.9 / 12.2   | 0 / 0 / 0          |
| Safari · Fast turn        | 59.9–60.0 / 43.0–47.4 / 59.4–59.9       | — / 29.5 / 13.5   | 0 / 6 / 0          |
| Safari · Sustained walk   | 59.6–59.6 / 60.0–60.1 / 60.0–60.0       | — / 10.9 / 10.2   | 0 / 0 / 0          |
| Chrome · Flyover          | 93.9–94.6 / 96.3–98.2 / 105.7–106.9     | 8.5 / 6.8 / 7.5   | 0 / 0 / 0          |
| Chrome · Royal Mile       | 120.0–120.0 / 120.0–120.1 / 119.9–120.0 | 2.4 / 2.4 / 3.0   | 0 / 0 / 0          |
| Chrome · Dean Village     | 120.0–120.0 / 120.0–120.0 / 120.0–120.1 | 2.4 / 2.0 / 1.6   | 0 / 0 / 0          |
| Chrome · Summit 500 m     | 120.0–120.0 / 120.1–120.1 / 119.9–120.0 | 3.1 / 3.3 / 2.3   | 0 / 0 / 0          |
| Chrome · Summit 5 km      | 87.2–120.0 / 95.3–95.4 / 117.9–119.9    | 7.8 / 7.3 / 5.8   | 0 / 0 / 0          |
| Chrome · Summit 10 km     | 64.6–66.6 / 75.1–75.6 / 91.3–92.0       | 11.3 / 11.0 / 7.9 | 0 / 0 / 0          |
| Chrome · Royal Mile night | 120.0–120.0 / 120.0–120.0 / 120.0–120.1 | 4.2 / 2.2 / 3.3   | 0 / 0 / 0          |
| Chrome · Fast turn        | 99.9–120.0 / 111.6–116.3 / 119.7–120.0  | 9.2 / 7.6 / 6.7   | 0 / 0 / 0          |
| Chrome · Sustained walk   | 120.0–120.0 / 120.0–120.0 / 120.0–120.0 | 2.7 / 2.4 / 3.0   | 0 / 0 / 0          |

## All profiles

The first draw includes startup and shader compilation. It can precede the arrival of detailed cells. The streaming column pools motion intervals during which the city or terrain scheduler still had work. The steady column pools the remaining intervals. Estimates include cached geometry, map textures and render targets. Dashes indicate missing measurements. Each paired row covers nine routes and three repeats. Revised rows cover the subset described in [What was compared](#what-was-compared).

| Browser | Profile     | Build   | Runs | First draw ms | Median frame ms | Streaming p95 ms | Steady p95 ms | Pauses >100 ms | Renderer MiB range |
| ------- | ----------- | ------- | ---: | ------------: | --------------: | ---------------: | ------------: | -------------: | -----------------: |
| Safari  | Performance | WebGL 2 |   27 |           126 |              17 |               20 |            19 |              0 |                  — |
| Safari  | Performance | WebGPU  |   27 |           146 |            17.0 |               28 |            20 |             15 |        152.9–232.4 |
| Safari  | Performance | Revised |   12 |         144.5 |            17.0 |               21 |            19 |              0 |        192.1–232.0 |
| Safari  | Ultra       | WebGL 2 |   27 |           117 |            17.0 |               21 |            19 |              0 |                  — |
| Safari  | Ultra       | WebGPU  |   27 |           153 |            17.0 |               50 |            29 |             18 |        205.4–350.4 |
| Safari  | Ultra       | Revised |   27 |           138 |            17.0 |               31 |            19 |              6 |        205.4–349.9 |
| Safari  | Cinematic   | WebGL 2 |   27 |           114 |            17.0 |               20 |            19 |              0 |                  — |
| Safari  | Cinematic   | WebGPU  |   27 |           153 |              17 |               50 |            32 |             19 |        226.7–370.9 |
| Safari  | Cinematic   | Revised |    9 |           141 |              17 |               20 |            19 |              1 |        278.2–368.4 |
| Chrome  | Performance | WebGL 2 |   27 |          62.2 |             8.3 |               11 |            10 |              0 |                  — |
| Chrome  | Performance | WebGPU  |   27 |          99.2 |             8.3 |             11.4 |          10.3 |              0 |        153.2–232.4 |
| Chrome  | Performance | Revised |   12 |         104.2 |             8.3 |             10.6 |          10.2 |              0 |        192.1–232.4 |
| Chrome  | Ultra       | WebGL 2 |   27 |          68.2 |             8.3 |             17.3 |            12 |              0 |                  — |
| Chrome  | Ultra       | WebGPU  |   27 |         100.2 |             8.3 |               15 |          11.6 |              0 |        206.2–347.6 |
| Chrome  | Ultra       | Revised |   27 |         105.1 |             8.3 |             12.3 |          10.4 |              0 |        205.8–348.5 |
| Chrome  | Cinematic   | WebGL 2 |   27 |          63.7 |             8.3 |             17.5 |          12.3 |              0 |                  — |
| Chrome  | Cinematic   | WebGPU  |   27 |         105.9 |             8.3 |             15.1 |          11.9 |              0 |        227.1–369.5 |
| Chrome  | Cinematic   | Revised |    9 |         106.9 |             8.3 |             13.3 |          11.9 |              0 |        278.2–368.4 |

## Phone and iPad estimates

These are planning calculations. No phone or tablet tests were run. Browser compatibility on particular devices, touch ergonomics, sustained heat, memory pressure and actual frame rates remain unverified.

Start with Performance, 190 m close detail, 512² shadows and roughly 0.6 megapixels. This is a sizing target. The existing default is Ultra and no new pixel cap is enforced. With 70% render scale and the app's maximum 2× display density, a 390 × 844 phone draws 546 × 1182, or 0.65 MP, in either orientation. An 820 × 1180 iPad at 2× draws 1148 × 1652, or 1.90 MP. Turning off Retina at that size reduces the frame to 574 × 826, or 0.47 MP.

The smaller geometry targets apply below 750 CSS pixels or when active detail is below 210 m. Performance therefore stays at 80 MiB local plus 48 MiB distant on both example devices. At Ultra, rotating the phone to 844 px wide changes the targets from 128 MiB combined to 150 + 112 = 262 MiB. The example iPad uses the larger Ultra targets in either orientation. These are soft streaming limits on geometry. They exclude survey data, CPU caches and texture memory. Packed façade uploads also expand from 14 to 16 bytes per vertex.

| Allocation                                                    | Approximate cost                                                                          |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Water mask, local land cover and cell occupancy               | 24.4 + 3.4 MiB plus a small occupancy texture                                             |
| Street plan and close plan on Performance, plus street cutout | 9 + 9 + 9 MiB when populated                                                              |
| Performance shadow and 4× colour and depth at 0.6 MP          | 1 + 18.3 MiB                                                                              |
| Optional satellite atlas and moving mosaic                    | 20.7 MiB and 1–16 MiB                                                                     |
| Street network overlay at 2048²                               | 16 MiB                                                                                    |
| Survey tiles, grade replacements and overview                 | Vary with visible area and cache history                                                  |
| Temporary camera work at 2400 × 1593                          | 116.7 MiB multisampling plus roughly 14.6 MiB each for readback, RGBA image and 2D canvas |

The renderer releases the large multisampled targets immediately after the camera copy is submitted. Resizing may briefly overlap old and new resources. Renderer estimates in the tables count uploaded vertex and index buffers, survey textures, masks, street plans, imagery, shadows and multisampled targets. They omit the display surface, small uniforms and lighting buffers, browser and driver overhead, CPU-side geometry, decoded images, workers and temporary copies. They are a lower bound on total memory demand.

### Sensitivity to rendering speed

On the revised Performance routes, the renderer reported 192–233 MiB at 896 × 560. At 0.6 MP the additional multisampled colour and depth cost about 3 MiB with everything else held fixed. The Safari stationary scene pass took 4.5 ms on the Royal Mile and 10.1 ms at the start of the fast turn.

For an illustrative 30 FPS budget, reserve 10 ms per frame for work outside the scene pass. Assume a device takes twice as long per pixel as this Mac. Estimate frame time as `10 ms + 2 × Mac scene ms × rendered pixels / 501760`.

| Performance configuration | Royal Mile estimate | Fast turn starting view estimate |
| ------------------------- | ------------------: | -------------------------------: |
| Phone, 2×                 |   21.6 ms (~46 FPS) |                36.0 ms (~28 FPS) |
| iPad, 2×                  |   44.0 ms (~23 FPS) |                86.3 ms (~12 FPS) |
| iPad, Retina off          |   18.5 ms (~54 FPS) |                29.1 ms (~34 FPS) |

The 2× slowdown is an assumption to show where the 33.3 ms budget breaks. At 0.6 MP the model allows about 4.3× the Mac's scene time for the street and only 1.9× for the turn. A dense tablet display makes resolution the first setting to reduce. Geometry, bandwidth and streaming do not scale linearly with pixels. A stationary sample cannot predict camera motion, pauses or thermal throttling.
