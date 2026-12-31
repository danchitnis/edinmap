# Edinburgh Map

Explore Edinburgh in 3D from the airport to Dalkeith. Both apps open looking north over Edinburgh Castle towards Princes Street Gardens and the New Town. Select the blue map icon or press **R** to return to this view. On the web, use `/#waverley` for the original slope map or `/#city` for the full terrain overview.

The [native desktop viewer](docs/desktop.md) runs offline on macOS with extra detail and graphics settings. After installing the matching city pack, run `tools/local-app.sh` once to build it. Double-click **Edinmap.app** in the repository root or run `open Edinmap.app` to launch it.

For source checkouts, restore the [web data](docs/city.md#restore-a-published-release) or the [offline city pack](docs/desktop.md#install-from-matching-source-and-data) from the matching GitHub Release. Maintainers can [prepare, verify, upload and publish a release](docs/releases.md) using separate commands.

The [3D street edition](docs/streets.md) adds reconstructed streets, walking collisions and searchable public data to the same **Edinmap.app**. Choose **Layers → Stops**, **Signals**, **Cycle** or **Pylons** to jump to examples. Street symbols start off. Turn on **Show street symbols** for the optional icons.

## Build folders

| Command | Local output |
| --- | --- |
| `npm run build:web` or `npm run build` | Verified static site in `build/web/` |
| `npm run build:desktop` | Signed Mac app in `build/desktop/Edinmap.app` and a root shortcut |
| `npm run city:pack` | New offline city pack in `build/desktop/edinburgh/` |
| `npm run release:prepare` | Verified archives in `build/releases/<tag>/` |
| `npm run release:local -- <tag>` | [Latest published source and data](docs/releases.md#publish-locally-and-keep-one-backup) in `backups/latest-release/` |

Keep the installed city and prepared releases when cleaning builds. The desktop build uses the installed city and leaves it in place. See the [folder guide](docs/folders.md) for source data, caches, upgrades and cleanup.

## Move around

- Find a street or place with the magnifying glass next to the title. Choose a result or press Enter. Click the map to centre the ring on the ground.
- Drag to pan. Scroll, pinch, double-click or double-tap to zoom.
- Right-drag or Ctrl + drag to rotate and tilt. On a touchscreen, twist two fingers to rotate or slide both vertically to tilt.
- Select **2D** for an overhead view, the compass to face north or **Home** for the full area.
- Use **Layers** to choose slope, elevation or 3D buildings. The web app also offers satellite imagery. The terrain views start at 3× height. The city model and measurements use true heights.
- Pair a [Bluetooth gamepad](controllers/README.md) with your device. From the map, press **A** to walk, **X** to drive, **Y** to fly or **RB** to ride a motorbike. Press **B** to return. Use Settings to adjust, test or disable [controller vibration](controllers/README.md#controller-vibration). Cycling keeps its own controls.
- Select **P** for the photo survey, **i** for information or the sliders for settings.
- Switch between **Drone**, **Car**, **Motorbike**, **Walking** and **Cycling** using the buttons on the right. Each mode starts at your current location or the nearest clear spot. **Cycling** opens the overhead route editor there and keeps your points. Confirming a route starts a ride from its first point. Leaving a ride pauses it and disconnects the trainer.
- Select **Car** to drive from the map centre in the direction you’re facing. Use W/S to accelerate or reverse, A/D to steer, Space to brake and V to switch between chase and right-hand driver views. Press M to return.
- Select **Drone** to fly. Use WASD to move, Shift to speed up, Q/E to descend or climb and arrow keys to steer. Drag to look independently of the flight direction and press **F** to face forward. Press **M** or Escape to return to the map.
- The **Travel map** opens automatically when you walk, drive, ride or fly. The arrow points ahead and the compass shows north. The street name and bearing appear below the map. Use the folded-map icon above the travel buttons to hide or show it. Your choice lasts until you reload the page or reopen the app.
- Open **Settings** in the top right to adjust **Visibility**. Walking, driving and flying share the same distance, including both car cameras. In the web map you can set **Travel visibility** before entering a mode. The web slider ranges from 200 m to 10 km and starts at 500 m. The desktop slider ranges from 2 km to 30 km and starts at 12 km.

**Satellite** starts with a 10 m overview and blends in a 2 m image around the focus as you zoom in. Look for the **2 m · EU Copernicus Land** credit when it arrives. The grid spacing beside the blue dot describes LiDAR. If the image service is unavailable, the local map remains usable. While walking, driving or flying, open **Settings** to retry the 2 m imagery.

On the web, **Graphics → Profile → High** enables a larger detail radius and two shadow maps for powerful GPUs. **Balanced** is the default on touch devices with a coarse primary pointer. Other devices start on **Ultra**. Saved choices take precedence. Matching releases include [Blender materials, trees and 22 landmarks](docs/blender-materials.md) on Balanced, Ultra, Cinematic and High. Performance skips the extra downloads. See the [profile comparison](docs/webgpu.md#graphics-profiles).

Ultra and Cinematic on Mac and web, plus High on web, render HDR lighting in the 3D city. Compatible displays show brighter highlights. Standard screens and exported photos use tone mapping to keep highlight detail. Performance, Balanced and Custom use the original SDR lighting.

## Share a view

Choose **Share → Copy link** on the map, on foot or in a drone. Open the URL in a browser, or select **Share** in the Mac app, paste with **⌘V** or **Paste**, then select **Open view**. The Mac app also accepts just the part starting with `#view=`. It reads that part offline and ignores the website address.

Anyone with the link can see your precise in-app position and camera angle. The link includes the mode, map framing, layers, terrain scale, street labels and network, walking eye height, field of view and independent drone heading. Graphics preferences stay on each device. Window proportions and available city detail can change the framing and appearance. The offline viewer substitutes a local map for satellite imagery.

The web app uses the current page’s protocol, hostname, port and path. It drops query parameters and replaces the fragment with the current view. Cloudflare can serve the same static page for every view, with no domain configuration for sharing.

The offline Mac app defaults to `https://edinmap.eelab.dev/`. To change the address used for new desktop links, set `EDINMAP_PUBLIC_URL` when building the Mac app. Use an absolute HTTP or HTTPS address without a query or fragment.

```sh
EDINMAP_PUBLIC_URL=https://example.org/ tools/local-app.sh
```

Keep the previous domain redirecting to the new site if old links should still open in browsers.

## Drive and use a controller

Centre the map on a street, rotate to face the way you want to drive and select the car. The Broughton Street demo is available at `?demo=car`. Press V for the right-hand cockpit of the [Forth GT](modes/car/README.md). The lights come on at dusk. Use the map clock to try a night drive.

Select the [motorbike](modes/motorbike/README.md) beside the car for a sport motorcycle. Press V to switch between the chase and cockpit cameras. The demo starts on Broughton Street at `?demo=motorbike`. Both vehicles accept a paired controller in the Mac app.

To use a [gamepad](controllers/README.md), open the web viewer in a supported browser tab, focus the map and press a controller button. The map uses the same Xbox shortcuts as the Mac app. Walking and Drone start at demo locations on the web.

## Explore at street level

Choose **Layers → 3D buildings** to see the reconstruction from above. Select the walking figure or keep zooming in at the closest 3D view to descend. The layer turns on automatically while walking. For a close aerial view, select **Satellite** with **Buildings and trees** and zoom in to see reconstructed roof tiles, parks, kerbs and paving. Street surfaces follow OpenStreetMap geometry and remain visible when you turn off street names. The model selects roof shapes from Scottish laser returns, height grids and mapped features. Try Liberton Kirk to see a small tower picked out by the survey.

- Use WASD, the arrow keys or the touch pad to move. Drag to look around.
- Open **Walk settings** to set your pace on level ground (0.5–8 m/s) and eye height above the ground (0.80–2.50 m). Hold Shift to move faster. Press Q to lower your view or E to raise it by 5 cm. Settings last until you reload the page.
- The walking overlay shows your speed and the local gradient. The dot marks your position, with up to 5 m behind you in white and 5 m ahead in blue. The profile follows your direction of travel, or the direction you face when standing still. Climbs and steep descents slow you down. Gentle descents speed you up.
- Increase **Visibility** from the default 500 m for a clearer view from the hills. The slider sets the distance to full fog (200 m–10 km). Try 5 km for the city skyline or 10 km for the hills beyond it. Distant buildings and trees load progressively in the direction you face, within survey coverage and device memory limits.
- Zoom out, press Escape or select **Back to map** to restore the aerial layers and terrain scale.
- Building styles, tree positions and crossings are estimates. See the [3D data and rebuild guide](docs/city.md) and [source credits](public/city/credits.txt).

### Take a photo

In walking mode, scroll up, press **C** or select **Camera**. Drag or use the arrow keys to aim. Scroll, pinch or use the zoom controls to go from **0.5× to 50×**. The phone temporarily extends visibility and keeps you standing at the same spot. From Arthur’s Seat, face roughly **283°** and aim just below the horizon to frame Edinburgh Castle. Try 10× for the skyline and 25× for the castle.

Press the shutter or **Space**, then choose **Download** for a JPEG or **Retake** to keep shooting. The thumbnail recalls the most recent shot until you reload the page. **Done** closes the phone and restores your travel visibility. **Esc** backs out one step at a time. The image is generated locally from the 3D scene.

## Measure a slope

1. Choose **Measure** on the aerial map. Tap any two points, on or off a path.
2. Read the average slope from A to B. **+5%** means a 50 cm climb over 10 m. **Reverse** swaps the points.
3. Tap again to start a new line or choose **Done** to finish.

**Terrain** uses the 50 cm ground grid at true scale. Longer profiles use a coarser grid between endpoints. In the street edition, switch to **Street surface** or **Lower street** to compare the modelled profile along the same line. These heights include estimates.

## Map data

- Contains modified Copernicus Sentinel data (2025). [Sentinel-2 imagery](https://registry.opendata.aws/sentinel-2-l2a-cogs/) from 16 May 2025 at 10 m per pixel. [Terms of use](https://dataspace.copernicus.eu/terms-and-conditions).
- Close views and 3D surfaces are generated using European Union’s Copernicus Land Monitoring Service information. The [Very High Resolution Image Mosaic 2021, True Colour](https://land.copernicus.eu/en/products/european-image-mosaic/very-high-resolution-image-mosaic-2021-true-colour-2m) streams via the [public WMS](https://land.copernicus.eu/en/news/new-web-map-service-available-for-vhr-image-mosaic-2021). The repository contains no copies of this imagery.
- [Phase 5 terrain](https://www.data.gov.uk/dataset/78daa005-99d9-4f9f-ac0a-29dd52c59d66/lidar-for-scotland-phase-5-dtm) · Crown copyright Scottish Government and Fugro (2021).
- [Phase 5 surface](https://www.data.gov.uk/dataset/064854dd-f237-4633-8b83-c419c9c34777/lidar-for-scotland-phase-5-dsm) · Crown copyright Scottish Government and Fugro (2020).
- [Phase 5 laser returns](https://www.data.gov.uk/dataset/b2ad2bb5-d112-4b86-a0d6-6ec57d0ae3fb/lidar-for-scotland-phase-5-las) · Crown copyright Scottish Government, SEPA and Fugro (2021).
- City of Edinburgh Council tree records, tramlines and waiting restrictions under the Open Government Licence v3.0. See the [credits](public/city/credits.txt) and [input inventory](public/city/v1/sources.json).
- [Scottish Public Sector LiDAR archive](https://registry.opendata.aws/scottish-lidar/) · [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- Street vectors from [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

<details>
<summary>For developers</summary>

The browser build requires WebGPU on HTTPS or localhost. If the graphics device is unavailable, **Retry** keeps the current link and view. The web and desktop renderers share [city shaders](shared/shaders/city.wgsl). See the [WebGPU implementation and replay guide](docs/webgpu.md).

The web client is in `apps/web`, the Rust client in `apps/desktop` and city-neutral grid, cache, tile decoding, surface queries, geometry and manifest code in `shared`. [Shared controls](shared/interface.json) define the tool order, labels, dimensions, map label thresholds, search behaviour and flight settings. [Shared icon paths](shared/icons.json) use a 24-unit grid. Astro emits SVG and Rust draws the same paths with egui. Edit those files first when changing both interfaces. Use `npm run ci:offline -- browser tests/interface.spec.ts` to check the opening, search and flight.

The [opening camera](cities/edinburgh/opening.json) uses local metres and radians clockwise from north. The web imports it directly. New packs embed it in the atlas and the native viewer uses it for older Edinburgh atlases that lack a bearing. [Popsa’s 2025 traveller photos](https://popsa.com/perspectives/most-photographed-spots-in-scotland/) ranked Edinburgh Castle first in Scotland. The elevated composition takes its direction from the Vennel Steps to show the castle and the city beyond.

The web 3D labels and search use [the Edinburgh street index](cities/edinburgh/search.json), derived from OpenStreetMap under ODbL 1.0. Regenerate it with `node tools/search.ts` when updating the desktop navigation sources. Set `CITY_NAVIGATION` to reuse the same prepared inputs as the city pack. The index contains names and coordinates only.

To add a city, create a sibling of `cities/edinburgh` with its survey definition, credits, overrides, views, sources and generator. Select it through the `#city/*` import mapping and connect the matching asset commands and pack recipe. Edinburgh is the only implemented city. The web renderer still expects the Edinburgh module interfaces and survey layout. Test with `npm run test:fixtures` before loading full data.

The [travel mode guide](modes/README.md) covers the Edinburgh demos, shared Rust API and tests. The browser uses WebAssembly. Install the Rust target with `rustup target add wasm32-unknown-unknown` before running the web build. The guide includes the equivalent command for the checkout-local toolchain.

With Node 24 or 26 and npm, run `npm ci`. Git excludes compiled city files and JPEG previews. For a fresh checkout restore the web release before starting the map.

- To regenerate geometry, use `npm run city:generate` with Python 3.14, curl and about 35 GB of free space. Keep the three restored previews in `public/views/`.
- Run `npm run city:download -- /path/to/v1` from an extracted web database or `npm run city:download -- https://your-map-host` to restore a matching release. Replace the example URL with the deployed site's origin.

Run `npm run dev` and open the URL Astro prints. See the [rebuild guide](docs/city.md#rebuild-the-assets) for source refreshes and asset setup.

- `npm run ci:offline -- fixtures` runs local web and Rust checks on macOS after installing dependencies, including Cargo dependencies, rustfmt and Clippy. It needs no city files.
- `npm run ci:offline` adds reconstruction, local survey, browser and [desktop pack checks](docs/desktop.md). Prepare the matching web files, Python environment, all 383 cached source files including the local LiDAR survey, Chrome and the desktop pack first. Set `CITY_PACK` to override `build/desktop/edinburgh`.
- `npm run ci:offline -- browser tests/map.spec.ts` runs selected Chrome checks. Offline CI permits loopback and blocks external connections. Browser tests use local LiDAR, synthetic street and RGB responses and the release cells. Live source checks are separate.
- `npm run check` checks types, lints, tests and builds the site.
- `npm run test:survey` checks live LiDAR readings.
- `npm run test:e2e` tests the map in Chrome.
- `npm run build` builds the site with the Cloudflare adapter.
- `npm run deploy:check` checks the [web-only Cloudflare deployment](docs/city.md#deploy-the-web-app-to-cloudflare) without publishing. Use `npm run deploy` to publish.

</details>

## Acknowledgement

Thanks to the support of OpenAI Academic Programme.
