# Edinburgh frame times

All times are milliseconds. Each pair gives the median and 95th percentile. These are warm, local runs on a Mac with a 3840 × 2400 display at 60 Hz. The web tests use smaller rendering surfaces. Compare columns within one table. Each renderer has a different timing boundary.

## Chrome 159 on Metal

The tablet-sized viewport is 1194 × 834 CSS pixels at 2×. Ultra draws 2388 × 1668, Balanced draws 1958 × 1368 and Performance draws 1672 × 1168. The test pins quality, enables continuous drawing with statistics, and collects at least 48 frames per case. It sums WebGPU timestamps for all render passes, including vehicle reflections. CPU time runs from animation callback entry to submission. The car case uses the travel demo road, with a short throttle input in the driving sample. Walking and flight use the shared Castle views.

| GPU time | Ultra before | Ultra after |    Balanced | Performance | Ultra CPU after |
| -------- | -----------: | ----------: | ----------: | ----------: | --------------: |
| Map      |  3.34 / 5.24 | 2.62 / 2.95 | 2.29 / 2.42 |  1.64 / 2.1 |         1.5 / 2 |
| Walk     |  2.16 / 2.49 | 1.51 / 2.16 | 1.05 / 1.25 | 1.05 / 1.18 |       0.8 / 1.1 |
| Drone    |  2.23 / 3.15 | 1.97 / 2.56 | 1.38 / 1.64 | 1.31 / 1.38 |       0.6 / 0.9 |
| Car      |  3.34 / 4.06 | 2.03 / 3.01 | 2.03 / 2.69 |  1.25 / 1.7 |       1.1 / 1.4 |
| Driving  |  3.15 / 3.93 | 2.23 / 3.67 |  1.9 / 2.62 | 1.18 / 1.64 |       1.2 / 1.6 |

The original Castle map submitted 54,422,784 terrain indices. Omitting the terrain draws in isolation took the median from 3.34 to 1.64 ms. Removing just the Blender profile draws gave 3.67 ms. This does not establish a regression caused by the new assets. Individual pass costs overlap and cannot be added. The optimized Ultra view submits 6,793,254 terrain indices and 798,261 local vertices, compared with 1,397,319 local vertices previously. The ground sampler, measurement rasters, and collision data remain at their original resolution.

## Safari 27.2

The isolated Safari automation window measured 800 × 600 CSS pixels at 2×. The table shows the interval between submissions, including display pacing. Queue completion is the elapsed time from animation callback entry until the GPU queue reports completion. It includes previous work and callback scheduling. The original renderer could queue many frames ahead. Completion time is especially sensitive to that backlog. Each case measures at least 55 frames. The car is parked.

| Mode  | Ultra interval before | Ultra interval after | Ultra completion before | Ultra completion after | Balanced completion |
| ----- | --------------------: | -------------------: | ----------------------: | ---------------------: | ------------------: |
| Map   |               52 / 59 |              17 / 17 |              987 / 1006 |                 8 / 10 |               8 / 9 |
| Walk  |               28 / 38 |              17 / 18 |               553 / 569 |                  7 / 9 |               6 / 9 |
| Drone |               33 / 43 |              17 / 18 |               639 / 648 |                  7 / 9 |               6 / 8 |
| Car   |               43 / 50 |              17 / 18 |               806 / 812 |                 8 / 19 |              7 / 12 |

The two-frame queue experiment reduced the Castle completion median to 100 ms but left submissions 50 ms apart. Rendering directly to a high-density canvas made the larger difference. Three frames can now be outstanding. Performance and Balanced draw directly. Full-scale Ultra keeps 4× multisampling on low-density screens. Photos keep it on dense displays as well. Cinematic and High do the same unless the extended colour attachment would exceed [128 MiB](webgpu.md#hdr-lighting). The mirror cameras retain their own multisampled targets. The direct path can show more aliasing on fine edges.

## Native Mac viewer

Each Ultra sample sweeps camera yaw with 20 warm-up frames and 120 timed frames at 2 km visibility. The timer includes CPU encoding, submission and waiting for Metal. It excludes window presentation, streaming and controls. The 35-tile extract covers the measured views and uses the same geometry in both runs. The public layer list was omitted for this transfer. The renderer reported an analytic floodlight fallback on the test extract. These are daylight views. Both car cameras use a stationary vehicle.

| View                      |      Before |       After |
| ------------------------- | ----------: | ----------: |
| Castle map                | 5.82 / 7.43 | 2.87 / 4.09 |
| Castle drone              | 5.25 / 5.30 | 4.42 / 4.84 |
| Castlehill walk           | 3.98 / 4.04 | 4.03 / 4.62 |
| Car chase                 | 3.99 / 4.02 | 2.69 / 2.71 |
| Car cabin                 | 5.28 / 5.36 | 2.67 / 2.69 |
| Castle map at 3840 × 2400 | 7.78 / 7.80 | 5.21 / 6.53 |

Except for the last row, the viewer draws 1280 × 800. During this camera sweep shadow placement used to change on every tiny orbit movement. Anchoring each cascade to a fraction of its coverage reduces these updates. Continuous navigation already has a shadow cache, so this test can overstate the improvement there.

A second run measured all five views at 3840 × 2400. Two additional 1280 × 800 Castlehill samples gave medians of 4.65 and 3.98 ms. The first walking comparison was essentially flat, so the map and parked-car gains are more reliable.

| 3840 × 2400 confirmation | Median / p95 |
| ------------------------ | -----------: |
| Map                      |  5.21 / 6.53 |
| Walk                     |  5.26 / 5.31 |
| Drone                    |  5.23 / 6.53 |
| Car chase                |  5.28 / 5.32 |
| Car cabin                |  5.22 / 6.50 |

## How to interpret the budgets

At 60 Hz the budget is 16.67 ms. At 120 Hz it is 8.33 ms. The 4K native map takes about 63% of the latter budget at the median. Passing that threshold in an offscreen run does not demonstrate 120 Hz presentation. Chrome GPU timings exclude browser and display costs. Safari's 60 Hz intervals cannot measure a 120 Hz ceiling.

The reported 10 fps on iPhone and iPad implies about 100 ms per frame. If the whole frame scaled like the Chrome Castle GPU sample, Ultra would take about 78 ms and Balanced about 69 ms. If only half the time scaled, those figures would be 89 and 84 ms. Scaling instead by the Safari submission interval gives 33 ms, about 30 fps. That estimate is sensitive to the 60 Hz display limit. These are sensitivity estimates. Neither iOS device was measured. Browser implementation, thermals and screen resolution can all change the result.

## Repeating the benchmarks

Run `npm run test:e2e -- tests/frame-time.spec.ts --project=chrome --headed --workers=1` with working WebGPU timestamps and the Blender assets installed. The test writes raw samples to `frames.json` and captures the four views. The diagnostic rows omit one pipeline at a time. Run `tools/cargo.sh build --release --locked --offline` and then `build/desktop/target/release/edinmap build/desktop/edinburgh --profile "Castle map" 2`. Prefix the latter command with `EDINMAP_PROFILE_4K=1` for the full display size. The other labels are `Castle`, `Castlehill`, `Car chase` and `Car driver`. Use one process at a time.
