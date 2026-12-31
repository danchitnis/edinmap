# WebGPU in Edinmap

The browser renderer requires WebGPU. Use a secure origin or localhost. A failed adapter, device, context or pipeline opens a requirements screen. **Retry** starts a new device on the existing canvas. On device loss, Edinmap first attempts recovery automatically. The application retains the camera, link, workers, survey cache and current settings. No alternate renderer ships in the site.

See the [High and native results](webgpu-high.md), the [full app comparison](webgpu-production.md) and the [earlier Mac pilot](webgpu-results.md). These are local builds. Changing the public release is a separate operation.

## Rendering

- [Desktop Rust](../apps/desktop/src/render.rs) and the [browser](../apps/web/map/gpu/renderer.ts) compile [the same city WGSL](../shared/shaders/city.wgsl). It contains the sky, lighting functions, façade and window materials, canopy, surface normals and lamp masks. Keep changes to those functions in that file. Desktop retains its four shadow cascades and screen-space bounce pass.
- [Browser WGSL](../apps/web/map/gpu/map.wgsl) defines the resource bindings and material passes. Plain packed skyline vertices have a dedicated fragment entry. Walls with façade attributes and local streets use the detailed pass. The web app uses cached shadow maps, dated floodlights and instanced street lamp sprites.
- [Terrain and water](../apps/web/map/gpu/ground.wgsl) use a shared scene group and an additional per-patch group for streamed LiDAR. The browser retains Three for geometry, math, camera controls and texture sources. The render pass uses reversed depth while projection for hit testing and labels is unchanged.
- [Resource management](../apps/web/map/gpu/resources.ts) follows geometry, material and texture disposal. The render targets track the drawing buffer. Photo review releases the 2400 px multisampled attachments after copying the credited photo. Optional timestamp queries use bounded asynchronous readback. F3 continues to show CPU measurements when GPU timing is unavailable.

## Graphics profiles

Choose **Graphics → Profile → High** for Cinematic quality with the largest web detail radius and two shadow cascades. New installations use **Balanced** with a coarse primary pointer and touch input. Other devices start on **Ultra**. See [measured frame costs](frame-times.md). The browser remembers both the profile and the preferred slow-frame policy. Cinematic and High lock the policy to **Fixed quality**. Switching back to Ultra, Balanced, Performance or Custom restores the preference. On slower GPUs, fixed quality can reduce the frame rate.

| Profile     | Nearby detail target on foot or in flight | Render scale | Shadow maps |
| ----------- | ----------------------------------------: | -----------: | ----------: |
| Performance |                                     190 m |          70% |        512² |
| Balanced    |                                     235 m |          82% |        512² |
| Ultra       |                                     310 m |         100% |       1024² |
| Cinematic   |                                     500 m |         100% |       2048² |
| High        |                                     750 m |         100% |   2 × 2048² |

With the [Blender assets](blender-materials.md) installed, Balanced and Ultra draw the same nearby landmark models as Cinematic and High, with 256 px materials instead of 512 px. Automatic adjustments can reduce either profile’s render scale, detail radius and lighting effects. They keep Materials and Foliage at level 2 or higher when both were enabled at that level. Performance uses the original models and skips the Blender downloads.

High uses Cinematic material, reflection, sky, foliage, lamp and indirect-light settings. Shadow level 4 packs a 350 m and a 1,400 m light-space view into one 4096 × 2048 texture. Both update in the same cached depth pass. The shader blends between them near the inner edge. The atlas uses 32 MiB, 28 MiB more than Ultra. Reducing Shadows to 3 releases the second cascade. The web version retains the existing geometry budgets, so dense neighbourhoods can reach the memory limit before 750 m. The aerial map selects cells by zoom. The walking camera and idle Ultra views boost reflection and indirect lighting quality.

## HDR lighting

Open **Stats** or press **F3** to see the current output. **HDR ON · Extended** requires both a high dynamic range display reported by the browser and an extended WebGPU canvas. **HDR OFF · Tone-mapped SDR** preserves HDR lighting on standard output. **HDR OFF · SDR** uses standard lighting and output. The browser does not report the panel’s instantaneous brightness.

Ultra, Cinematic and High apply [the shared tone curve](../shared/shaders/output.wgsl) to the 3D scene. Lighting and fog stay in linear colour until the fragment shader writes the final pixel. Standard displays need no extra full-screen colour buffer. The browser uses a floating-point canvas only if it reports a high dynamic range display and accepts extended tone mapping. Thematic maps, reflection probes and photo readback keep 8-bit targets.

On dense displays, a four-sample floating-point colour buffer can outweigh the rest of the frame. Above 128 MiB for that attachment alone, the renderer uses one sample per physical pixel for extended output. Photos retain four samples. Test profile changes and display transitions with [the GPU suite](../tests/gpu.spec.ts).

## Validation

Run from the repository root with the local Edinburgh release, the offline LiDAR inputs and Chrome installed.

```sh
npm run check
npm run ci:offline -- browser tests/gpu.spec.ts tests/lighting.spec.ts tests/overview.spec.ts --headed --grep-invert touch
npm run ci:offline -- browser tests/phone.spec.ts --headed --grep landscape
```

The build checks every production JS asset for legacy renderer and shader signatures. Browser tests intercept context requests. The GPU tests cover missing access, retry with a Royal Mile link, device loss during startup and walking, failed recovery, shadows disabled, High profile persistence, shadow texture disposal and unavailable GPU timing. The landscape camera test captures the castle from Arthur’s Seat, checks the dimensions and image detail, and restores the previous walk. Compare the fixed-clock desktop Holyrood snapshot after changes to shared WGSL.

## Frame time checks

Use the [full viewer benchmark](../tests/frame-time.spec.ts) to measure map, walking, drone and car views with the production renderer. See [Edinburgh frame times](frame-times.md) for the test conditions and recorded results.
