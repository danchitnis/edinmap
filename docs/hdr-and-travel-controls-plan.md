# Edinmap HDR and travel controls

Bring high-quality HDR lighting to Edinmap while keeping memory use low. Support Bluetooth gamepads in Drone, Car, Motorbike and Walking. Put Cycling last and keep its own controls.

## In scope

- Deliver all three changes on macOS first, then on the web. Adapt automatically to slower devices and displays without HDR.
- Enable HDR only for Ultra, Cinematic and High. Performance, Balanced and Custom stay on standard dynamic range (SDR).
- Render HDR lighting on eligible profiles even on standard displays. Use tone mapping to fit bright highlights into the range the screen can show.
- Test HDR image quality, peak memory use and frame time.
- Support Bluetooth gamepads, including Xbox controllers, in Drone, Car, Motorbike and Walking.
- Preserve [Cycling’s existing controls](../modes/cycling/README.md), including trainer and current browser shortcuts. No new gamepad mapping applies to Cycling.
- Use the same order in both apps. Drone → Car → Motorbike → Walking → Cycling.

## Graphics profiles and display support

| Selected profile | Mac | Web |
| --- | --- | --- |
| Ultra | HDR lighting | HDR lighting |
| Cinematic | HDR lighting, fixed quality | HDR lighting, fixed quality |
| High | The command line treats High as Ultra | HDR lighting, fixed quality |
| Performance, Balanced or Custom | SDR | SDR |

The [Mac app](../apps/desktop/src/graphics.rs) has no separate High menu entry. Keep the existing names. Use the selected profile to decide eligibility. Temporary adjustments in Ultra should respect the existing frame rate policy without switching HDR on and off as the camera moves. The [web settings](../apps/web/map/graphics.ts) switch to Custom when a graphics slider changes. Test this transition, saved settings and a return to Ultra.

## Approved implementation and tests

### 1. Establish quality and memory baselines

Use the [existing benchmarks](frame-times.md) at fixed resolution, time of day and quality. Include Castle daylight, sunset over water, Royal Mile windows, a night drive under street lamps and a walk from shade into sunlight. Save matching views and moving sequences to spot clipping, flicker, glare and loss of shadow detail.

Count render targets by format, dimensions, sample count and lifetime. Record steady and peak memory separately. Measure median and 95th percentile frame times, including presentation where available. Compare each platform with its own baseline.

At 3840 × 2400, upgrading one full-size colour buffer from 8 to 16 bits per channel adds about 35 MiB. Four samples per pixel raise that increase to 141 MiB for that buffer alone. These estimates exclude display buffers, driver overhead and temporary copies.

### 2. Prove the Mac output path

Use a small test scene with a brightness ramp before changing the full city. Verify that the [Mac renderer](../apps/desktop/src/render.rs) preserves values above 1.0 in a floating-point buffer. Check on a real HDR screen that highlights appear brighter than ordinary white, with stable menus and readable labels. Move the window to an SDR screen and verify a smooth highlight gradient. Repeat after brightness changes.

Keep the interface at normal brightness and apply display conversion once. If extended display output fails, use the SDR tone mapper. If the device cannot render the HDR scene safely, release HDR resources and use the existing SDR renderer.

### 3. Integrate lighting and reuse buffers

Move the display conversion in the [shared lighting shader](../shared/shaders/city.wgsl) to the end of the HDR path. Keep light in linear colour through the sky, surfaces, atmosphere, reflections and glow. Preserve the alpha channel used by glass. Compare day and night views with the baseline and check that map overlays retain their colours.

Reuse the existing Mac intermediate buffer for the 16-bit floating-point scene and combine tone mapping with the final pass where possible. Keep glow at quarter width and height. Allocate optional effects only when needed. Leave city data, material textures and depth formats unchanged.

### 4. Bring the same lighting to the web

Use the [WebGPU renderer](../apps/web/map/gpu/renderer.ts) to present extended brightness where supported. On an SDR canvas, tone-map the scene in the final pass. Retain the direct rendering optimisation on dense screens where possible. Compare rooflines, cables and railings in motion before changing multisampling. Check Chrome and Safari, including a mobile viewport, device loss and recovery.

For both platforms, convert photos to standard 8-bit output on demand. The existing [web capture](../apps/web/map/gpu/capture.ts) and native readback assume four bytes per pixel. Verify exposure, colour, dimensions and credits. Use a separate floating-point readback for HDR tests since a saved SDR photo cannot prove HDR output.

### 5. Verify performance and resource release

- Aim for one full-size floating-point scene buffer on the single-sample SDR output path. Avoid a second full-size copy for tone mapping. Report extra allocations for reflections, multisampling, presentation and capture separately.
- Verify that Performance, Balanced and Custom allocate no HDR buffers. Repeat profile switches, resizes, photos and display changes. After work finishes, live allocations should return to the starting level.
- Compare frame times before and after at matching settings. Investigate a rise of more than 10% in the 95th percentile or a missed frame rate target. This is a proposed review threshold. Check performance again with normal adaptive settings and retain fixed quality where selected.
- Record tested devices, peak memory, frame times and visual comparisons. Flag any hardware or browser combination that could only be simulated.

### 6. Extend Bluetooth controls independently

Reuse [system pairing and the existing adapters](../controllers/README.md). Extend Mac gamepad polling beyond driving and align it with the web controls. Route input through the current travel actions. Keep keyboard, touch and mouse available. Show button hints for the active mode.

| Mode | Xbox controls |
| --- | --- |
| Drone | Left stick to fly, right stick to look, triggers to climb or descend, bumper to boost, Y to face forward |
| Car and Motorbike | Left stick to steer, right stick to look, triggers to accelerate or reverse, A to brake, bumpers to shift, Y to switch camera |
| Walking | Left stick to move, right stick to look, bumper to run |
| All four | B to return to the map |

Extend [controller tests](../tests/controllers.test.ts), [travel tests](../tests/travel.spec.ts) and [native checks](../apps/desktop/src/map_check.rs). Clear input on focus loss or disconnect. Require neutral sticks and released buttons before accepting input again. Check that no held action carries into another mode. Verify all four modes over Bluetooth with an Xbox controller and a second standard gamepad on Mac and web. Record browser support and any mapping differences.

### 7. Put Cycling last

Swap Walking and Cycling in the [shared list](../shared/interface.json). Keep the existing IDs. Check order, focus and selection in both apps and at phone width. Run the [cycling regression tests](../tests/cycling.spec.ts) and confirm that its route editor, trainer and existing shortcuts still work. Update the travel instructions.

## Verification results

Tests used the Edinburgh contours edition. The Mac app and Chrome both selected floating-point display surfaces on an HDR screen. Standard white has a channel value of 1.0. Display output can exceed that value on an HDR screen. A screenshot or an exported photo cannot establish the screen’s brightness.

- **Mac display.** The signed app used Metal’s RGBA16Float surface with extended dynamic range enabled. The screen reported 1.2× headroom at setup. The GPU ramp preserved above-white values, and its SDR version compressed the highlights smoothly. The packaged lighting checks passed, including Castle, Royal Mile and Forth Bridge water reflections.
- **Mac performance.** Ultra at 2360 × 1520 averaged 119.5 FPS over a 20-second walk and flight. Median and 95th percentile frame times were 8.31 and 8.70 ms. Peak tracked GPU memory was 1602 MiB. Resolution stayed at full scale.
- **Matched Castle comparison.** At 3840 × 2400, two runs of 120 loaded frames with the same packaged lamps and floodlights took 10.32–10.36 ms median and 12.59–12.85 ms at the 95th percentile before the change. Afterward they took 10.36–10.40 ms and 12.83–12.84 ms respectively. Earlier runs reached 14.23 ms. Results vary with load.
- **Memory.** The offscreen Castle test used 1649 MiB before and 1682 MiB after. It uses SDR output. The change upgrades the existing scene attachment by 35.2 MiB and defers the small glow buffer until needed. Extended Mac presentation also upgrades the UI input texture by 35.2 MiB at this size. These figures exclude system display buffers and driver allocations. Web SDR tone mapping uses no extra full-screen target. On dense HDR screens the web renderer drops four-sample antialiasing if its floating-point colour attachment would exceed 128 MiB. Thin edges can shimmer more. Photos retain four samples.
- **Chrome 159 display.** With the browser’s native colour profile, Chrome reported high dynamic range and configured an extended RGBA16Float canvas. A daylight Castle walk produced 202 pixels above standard white with a peak encoded channel of 1.097. The same camera facing a dark scene at night stayed below white. A luminance meter would be needed to quantify the brightness of the panel itself.
- **Chrome performance.** With physical HDR enabled at 2388 × 1668, median frame intervals were 8.3 ms across map, walk, flight and driving. Driving GPU time was 4.00 ms median and 7.08 ms at the 95th percentile. The original SDR baseline was 4.06 and 5.64 ms. The increase in slower frames exceeded the review threshold. Repeat SDR output runs also varied, with driving GPU times of 6.16–6.55 ms at the 95th percentile. The 95th percentile frame interval rose from 9.0 to 9.3 ms.
- **LiDAR.** The offline frame benchmark now uses the same local TIFF byte ranges as other browser tests. The regular viewer also loaded the public terrain and surface data in a separate online run.
- **Controls.** Tests covered the four gamepad modes with simulated input, disconnects, held buttons, mode order and the simulated trainer. WebKit passed the five-mode switching test. Safari WebDriver timed out before creating a session. Bluetooth pairing with physical controllers, moving between physical monitors and brightness measurements with a meter remain unverified.

To repeat the display check on an HDR monitor, run the following with the local survey installed. The display test reads the actual canvas before presentation. The normal suite simulates display transitions and verifies the SDR fallback independently.

```sh
EDINMAP_HDR_DISPLAY=1 EDINMAP_OFFLINE=1 CITY_STREET_STAGE=build/staging/web/contours PUBLIC_CITY_PILOT=1 npm run test:e2e -- --headed tests/hdr-display.spec.ts tests/frame-time.spec.ts
Edinmap.app/Contents/MacOS/Edinmap --check-graphics
Edinmap.app/Contents/MacOS/Edinmap --benchmark 60 20 ultra
```
