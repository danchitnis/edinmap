# Web High compared with native Edinmap

**Keep Ultra as the web default.** Choose **Graphics → Profile → High** on a powerful GPU to get more nearby city geometry and longer shadows. High brings the nearby detail target from 310 m to 750 m and uses two 2048² shadow maps. It keeps the web memory limits and now uses fixed quality. The measurements below predate the Blender assets. [Compare the presets](webgpu.md#graphics-profiles).

Chrome High finished frames faster than native Ultra at Holyrood and the Castle, tied it within 0.1 ms over Old Town, and took about 1.6 ms longer at Castlehill. The difference was largest at the Castle at night. Chrome High took 12.1 ms, native Ultra took 21.9 ms and native Cinematic took 24.4 ms. Native draws more detailed roof surfaces, façades, window reflections and distant lighting. The screenshots show the difference especially clearly at night.

In Chrome, switching from Ultra to High added between 0 and 1.2 ms to median frame time across these views. At Holyrood the nearby cell count rose from four to eleven. At the Castle it rose from three to nine. Native Ultra loaded 21 nearby cells in both views. The native and browser renderers do different work for each cell.

**The Castle at night is the main limitation in Safari.** High delivered 24.9 FPS there during paced motion, versus 29.6 FPS on Ultra and 27.9 FPS on Cinematic. Chrome High reached 85.2 FPS in that sweep. In Safari the fixed-quality street and Old Town views held about 59–60 FPS. For smoother night flights on slower devices, try Ultra with Automatic enabled. Each paced sweep ran once, so small differences between profiles may reflect normal variation.

Safari's synchronized frame times include the browser queue wait and cluster near the 16.7 ms refresh interval even in lighter scenes. Compare the separate paced motion measurements when judging how smooth a browser view feels. The native profiler does not measure display pacing.

## Completed frame times

Each cell gives median / p95 in milliseconds. Lower is better. These timings include waiting for the GPU after each frame. A 60 FPS budget is 16.7 ms.

| Scene             | Native Ultra | Native Cinematic | Chrome High | Safari High |
| ----------------- | -----------: | ---------------: | ----------: | ----------: |
| Holyrood          |    6.5 / 7.8 |        7.7 / 9.0 |   4.7 / 7.1 | 17.0 / 21.0 |
| Holyrood at night |  12.3 / 15.3 |      15.2 / 18.1 |   4.9 / 7.4 | 17.0 / 20.0 |
| Castlehill        |   7.8 / 10.3 |       9.1 / 11.4 |  9.4 / 11.4 | 20.0 / 23.0 |
| Old Town          |   7.9 / 10.3 |       9.5 / 12.3 |  7.9 / 10.0 | 24.0 / 26.0 |
| Castle            |  14.2 / 16.9 |      16.7 / 18.2 | 11.5 / 13.4 | 27.0 / 31.0 |
| Castle at night   |  21.9 / 26.1 |      24.4 / 27.4 | 12.1 / 13.8 | 43.0 / 49.0 |

## Cost of switching web profiles

Median milliseconds per completed frame at fixed quality.

| Scene             | Chrome Ultra | Chrome Cinematic | Chrome High | Safari Ultra | Safari Cinematic | Safari High |
| ----------------- | -----------: | ---------------: | ----------: | -----------: | ---------------: | ----------: |
| Holyrood          |          3.5 |              3.7 |         4.7 |         17.0 |             17.0 |        17.0 |
| Holyrood at night |          4.0 |              3.8 |         4.9 |         16.0 |             17.0 |        17.0 |
| Castlehill        |          9.2 |              9.4 |         9.4 |         19.0 |             20.0 |        20.0 |
| Old Town          |          6.8 |              7.8 |         7.9 |         21.0 |             23.0 |        24.0 |
| Castle            |         11.5 |             11.7 |        11.5 |         25.0 |             28.0 |        27.0 |
| Castle at night   |         11.8 |             12.0 |        12.1 |         40.0 |             43.0 |        43.0 |

## Paced browser motion

Measured animation callbacks per second in a second sweep with the scene already loaded. Higher is better.

| Scene             | Chrome Ultra | Chrome Cinematic | Chrome High | Safari Ultra | Safari Cinematic | Safari High |
| ----------------- | -----------: | ---------------: | ----------: | -----------: | ---------------: | ----------: |
| Holyrood          |        120.0 |            119.8 |       120.1 |         60.1 |             60.0 |        59.5 |
| Holyrood at night |        120.2 |            120.0 |       119.9 |         60.0 |             59.6 |        59.6 |
| Castlehill        |        113.4 |            110.8 |       109.9 |         59.8 |             59.8 |        58.9 |
| Old Town          |        119.8 |            120.0 |       119.8 |         58.7 |             58.5 |        60.1 |
| Castle            |         91.8 |             91.2 |        89.9 |         48.4 |             46.3 |        50.6 |
| Castle at night   |         87.7 |             88.9 |        85.2 |         29.6 |             27.9 |        24.9 |

## How to interpret the comparison

All three applications used one Mac and the same Edinburgh city edition. The two browsers ran separately, each in a visible window. The native application ran offscreen with its installed light field and floodlights. The comparison uses the web renderer on this branch and the installed native renderer. The web version retains lighter lighting, shorter detail radii and different terrain, anti-aliasing and visibility algorithms. The results compare the work these settings actually perform. They cannot isolate API overhead or establish equal visual quality.

- We used six cases from the native city pack, including street and drone views. All used 1280 × 800 pixels, a vertical field of view of 1.06 radians and the saved camera position, bearing and pitch. Walking views add 1.68 m to the floor height. Visibility was 2 km at Holyrood and 10 km elsewhere.
- The day clock was fixed at 13:15 BST on 21 June 2026 and the night clock at 20:00 GMT on 21 December 2026. Day and night scenes used the same camera poses.
- The [native profiler](../apps/desktop/src/inspect.rs) renders a 0.16 radian sinusoidal yaw sweep. Each round has 20 warm-up frames and 120 timed frames. Each measurement includes drawing, submitting and waiting for the GPU to finish. Three rounds per view and profile give 144 rounds across eight configurations and 17,280 timed frames. The tables show the median of the three per-round medians and the median of their p95 values. Each round uses the 60th and 114th ordered samples, matching the native profiler.
- For native we launched the profiler separately for each round. For web we loaded the full map once per view and profile, selected fixed quality and waited for the city and terrain to settle. We loaded a wider field of view first to cover the sweep, then restored the exact camera projection. We held the scene in memory for three rounds. The web driver changed yaw by the same amount before directly calling the production renderer and waiting on the GPU queue. Ultra retained its idle reflection and indirect light boost. The browser used local LiDAR, a synthetic imagery response and no external labels.
- The browser wait includes communication with the GPU process. Safari and Chrome have different clock precision. The paced browser sample is a separate 120-frame sweep driven by animation callbacks, with no per-frame GPU wait. These rates are display constrained. They do not describe network loading, input latency, long-distance streaming or the time needed to rebuild shadows after travelling. No native window FPS was inferred from the offscreen profiler.
- The report's memory estimates use the native profiler's renderer accounting and the web renderer's uploaded geometry, textures and targets. Different cache and lighting allocations make them approximate. Neither includes total process memory.

## Repeating the measurements

The following example measures the native Holyrood day view. Use the installed pack with its matching light fields. Change the profile to `cinematic`, or the clock to `1797883200` for the night sample.

```sh
EDINMAP_TIME=1782044100 EDINMAP_PROFILE=ultra Edinmap.app/Contents/MacOS/Edinmap build/desktop/edinburgh --profile Holyrood 2
```

The local comparison bundle contains the browser instrumentation, camera poses, individual timing records, native logs, images and an interactive report. The [standalone replay](webgpu.md#standalone-webgpu-replay) also includes High. Its terrain and movement paths differ from this comparison.
