# Edinburgh Map

Explore Edinburgh in 3D from the airport to Dalkeith. The map opens over Waverley with street names on a slope heatmap. Terrain starts at 3× height to make slopes easier to see. Measurements use true heights.

## Move around

- Drag to pan. Scroll, pinch, double-click or double-tap to zoom.
- Right-drag or Ctrl + drag to rotate and tilt. On a touchscreen, twist two fingers to rotate or slide both vertically to tilt.
- Select **2D** for an overhead view, the compass to face north or **Home** for the full area.
- Use **Layers** to switch between slope, elevation and satellite imagery. You can also adjust terrain scale, hide streets or show buildings and trees.

**Satellite** starts with a 10 m overview and blends in a 2 m image around the focus as you zoom in. Look for the **2 m · EU Copernicus Land** credit when it arrives. The grid spacing beside the blue dot describes LiDAR. If the image service is unavailable, the terrain remains usable and you can retry.

## Explore at street level

Choose **Layers → Buildings and trees** to see the reconstruction from above. Select the walking figure or keep zooming in at the closest 3D view to descend. The layer turns on automatically while walking. For a close aerial view, select **Satellite** with **Buildings and trees** and zoom in to see reconstructed roof tiles, parks, kerbs and paving. Street surfaces follow OpenStreetMap geometry and remain visible when you turn off street names.

- Use WASD, the arrow keys or the touch pad to move. Drag to look around.
- Open **Speed & height** to set walking speed (0.5–8 m/s) and eye height above the ground (0.80–2.50 m). Hold Shift to move faster. Press Q to lower your view or E to raise it by 5 cm. Settings last until you reload the page.
- Zoom out, press Escape or select **Back to map** to restore the aerial layers and terrain scale.
- Building styles, tree positions and crossings are estimates. See the [3D data and rebuild guide](docs/city.md) and [source credits](public/city/credits.txt).

## Measure a slope

1. Choose **Measure** on the aerial map. Tap any two points, on or off a path.
2. Read the average slope from A to B. **+5%** means a 50 cm climb over 10 m. **Reverse** swaps the points.
3. Tap again to start a new line or choose **Done** to finish.

Readings use the 50 cm ground grid at true scale. Longer profiles use a coarser grid between endpoints. Bridges and underpasses may differ from ground level.

## Map data

- Contains modified Copernicus Sentinel data (2025). [Sentinel-2 imagery](https://registry.opendata.aws/sentinel-2-l2a-cogs/) from 16 May 2025 at 10 m per pixel. [Terms of use](https://dataspace.copernicus.eu/terms-and-conditions).
- Close views and 3D surfaces are generated using European Union’s Copernicus Land Monitoring Service information. The [Very High Resolution Image Mosaic 2021, True Colour](https://land.copernicus.eu/en/products/european-image-mosaic/very-high-resolution-image-mosaic-2021-true-colour-2m) streams via the [public WMS](https://land.copernicus.eu/en/news/new-web-map-service-available-for-vhr-image-mosaic-2021). The repository contains no copies of this imagery.
- [Phase 5 terrain](https://www.data.gov.uk/dataset/78daa005-99d9-4f9f-ac0a-29dd52c59d66/lidar-for-scotland-phase-5-dtm) · Crown copyright Scottish Government and Fugro (2021).
- [Phase 5 surface](https://www.data.gov.uk/dataset/064854dd-f237-4633-8b83-c419c9c34777/lidar-for-scotland-phase-5-dsm) · Crown copyright Scottish Government and Fugro (2020).
- [Scottish Public Sector LiDAR archive](https://registry.opendata.aws/scottish-lidar/) · [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- Street vectors from [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

<details>
<summary>For developers</summary>

With Node 24 or 26 and npm, run `npm ci`. The generated city files are excluded from Git. Choose one setup command before starting the map.

- Run `npm run city:generate` to build from public data with Python 3.14, curl and about 12 GB of free space.
- Run `npm run city:download -- https://your-map-host` to restore a matching release. Replace the example URL with the deployed site's origin.

Run `npm run dev` and open the URL Astro prints. See the [rebuild guide](docs/city.md#rebuild-the-assets) for source refreshes and CI setup.

- `npm run check` checks types, lints, tests and builds the site.
- `npm run test:survey` checks live LiDAR readings.
- `npm run test:e2e` tests the map in Chrome.
- `npm run build` builds the site with the Cloudflare adapter.

</details>

## Acknowledgement

Thanks to the support of OpenAI Academic Programme.
