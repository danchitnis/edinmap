# WebGPU in Edinmap

The browser renderer requires WebGPU. Use a secure origin or localhost. A failed adapter, device, context or pipeline opens a requirements screen. **Retry** starts a new device on the existing canvas. On device loss, Edinmap first attempts recovery automatically. The application retains the camera, link, workers, survey cache and current settings. No alternate renderer ships in the site.

See the [High and native results](webgpu-high.md), the [full app comparison](webgpu-production.md) and the [earlier Mac pilot](webgpu-results.md). These are local builds. Changing the public release is a separate operation.

## Rendering

- [Desktop Rust](../apps/desktop/src/render.rs) and the [browser](../apps/web/map/gpu/renderer.ts) compile [the same city WGSL](../shared/shaders/city.wgsl). It contains the sky, lighting functions, façade and window materials, canopy, surface normals and lamp masks. Keep changes to those functions in that file. Desktop retains its four shadow cascades and screen-space bounce pass.
- [Browser WGSL](../apps/web/map/gpu/map.wgsl) defines the resource bindings and material passes. Plain packed skyline vertices have a dedicated fragment entry. Walls with façade attributes and local streets use the detailed pass. The web app uses cached shadow maps, dated floodlights and instanced street lamp sprites.
- [Terrain and water](../apps/web/map/gpu/ground.wgsl) use a shared scene group and an additional per-patch group for streamed LiDAR. The browser retains Three for geometry, math, camera controls and texture sources. The render pass uses reversed depth while projection for hit testing and labels is unchanged.
- [Resource management](../apps/web/map/gpu/resources.ts) follows geometry, material and texture disposal. The render targets track the drawing buffer. Photo review releases the 2400 px multisampled attachments after copying the credited photo. Optional timestamp queries use bounded asynchronous readback. F3 continues to show CPU measurements when GPU timing is unavailable.

## Graphics profiles

Choose **Graphics → Profile → High** for Cinematic quality with the largest web detail radius and two shadow cascades. **Ultra** remains the default. The browser remembers both the profile and the preferred slow-frame policy. Cinematic and High lock the policy to **Fixed quality**. Switching back to Ultra, Performance or Custom restores the preference. On slower GPUs, fixed quality can reduce the frame rate.

| Profile     | Nearby detail target on foot or in flight | Render scale | Shadow maps |
| ----------- | ----------------------------------------: | -----------: | ----------: |
| Performance |                                     190 m |          70% |        512² |
| Ultra       |                                     310 m |         100% |       1024² |
| Cinematic   |                                     500 m |         100% |       2048² |
| High        |                                     750 m |         100% |   2 × 2048² |

With the [Blender assets](blender-materials.md) installed, Ultra draws the same nearby landmark models as Cinematic and High, with 256 px materials instead of 512 px. Automatic adjustments can reduce Ultra's render scale, detail radius and lighting effects. They keep Materials and Foliage at level 2 or higher when both were enabled at that level. Performance uses the original models and skips the Blender downloads.

High uses Cinematic material, reflection, sky, foliage, lamp and indirect-light settings. Shadow level 4 packs a 350 m and a 1,400 m light-space view into one 4096 × 2048 texture. Both update in the same cached depth pass. The shader blends between them near the inner edge. The atlas uses 32 MiB, 28 MiB more than Ultra. Reducing Shadows to 3 releases the second cascade. The web version retains the existing geometry budgets, so dense neighbourhoods can reach the memory limit before 750 m. The aerial map selects cells by zoom. The walking camera and idle Ultra views boost reflection and indirect lighting quality.

## Validation

Run from the repository root with the local Edinburgh release, the offline LiDAR inputs and Chrome installed.

```sh
npm run check
npm run ci:offline -- browser tests/gpu.spec.ts tests/lighting.spec.ts tests/overview.spec.ts --headed --grep-invert touch
npm run ci:offline -- browser tests/phone.spec.ts --headed --grep landscape
```

The build checks every production JS asset for legacy renderer and shader signatures. Browser tests intercept context requests. The GPU tests cover missing access, retry with a Royal Mile link, device loss during startup and walking, failed recovery, shadows disabled, High profile persistence, shadow texture disposal and unavailable GPU timing. The landscape camera test captures the castle from Arthur’s Seat, checks the dimensions and image detail, and restores the previous walk. Compare the fixed-clock desktop Holyrood snapshot after changes to shared WGSL.

## Standalone WebGPU replay

The replay uses the production renderer and geometry workers, plus a fixed 2 m survey near each path and 25 m regional grid. It omits the full app interface and live streaming of terrain and imagery. Use the full app for functional checks. To generate local ignored fixtures, use the Python environment described in [3D streets and public data](streets.md).

```sh
npm run city:ensure
.city-cache/venv/bin/python tools/trial-terrain.py
node tools/run-trial.ts preview
```

Open the printed loopback URL. Choose a scene and profile, select **Load scene**, then **Replay path**. Stop the preview with Ctrl-C. Run benchmarks one visible browser at a time on an unlocked Mac with a display.

```sh
node tools/run-trial.ts chrome smoke
node tools/run-trial.ts chrome
caffeinate -di node tools/run-trial.ts safari-tab smoke
caffeinate -di node tools/run-trial.ts safari-tab
```

The Safari tab runner requires Safari to be open and macOS Automation permission. It closes only the tab matching the server origin and unique run token. The alternative `safari` runner uses an isolated Safari WebDriver session and closes its own driver. Headless remote Safari sessions can suspend animation callbacks. Exclude hidden or interrupted runs.

For an isolated Chrome smoke test, run `npm run test:e2e -- tests/webgpu.spec.ts --grep smoke --headed`. Set `TEST_ARTIFACT_DIR` to choose a results directory for the test or the standalone runner. Set `TEST_PORT_BASE` to reserve a known port for the standalone server. The Playwright replay server and Safari driver use the next port when needed.

Each full run writes 108 standard replays and 42 experimental ones under `build/checks/webgpu/replay-<browser>`. This directory is separate from the historical comparison. The smoke run checks one Ultra Royal Mile replay. Experiments include a 750 m radius in isolation and a single 4096² shadow map. The single 4096² map remains exclusive to the replay tool. Each result includes timing samples, cell inventory and estimated GPU resources. Scene timestamps exclude CPU updates, compositor time and the separate shadow pass.

## Prior release

The pre-migration source is available at Git revision `4798487432ca4d74a397b16da7f8e5c660888a1e`. In an independent checkout, supply the matching public city edition and locked dependencies, then run `npm run build` to recreate a WebGL 2 site. The local `build/checks/webgpu/baseline/source.tgz` contains the pilot source overlay. Regenerate the comparison build in the independent checkout when needed. The manifest SHA-256 is `ae14aa677365e592ca7bf80df65fd0f31b258274dc1d4c4034d451103d434033`. Keep rollback copies outside the published assets.
