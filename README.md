# Edinburgh Map

Explore Edinburgh in 3D from the airport to Dalkeith. The map opens over Waverley with street names on a slope heatmap. Terrain starts at 3× height to make slopes easier to see. Measurements use true heights.

## Move around

- Drag to pan. Scroll, pinch, double-click or double-tap to zoom.
- Right-drag or Ctrl + drag to rotate and tilt. On a touchscreen, twist two fingers to rotate or slide both vertically to tilt.
- Select **2D** for an overhead view, the compass to face north or **Home** for the full area.
- Use **Layers** to switch between slope, elevation and satellite imagery. You can also adjust terrain scale, hide streets or show buildings and trees.

Satellite imagery blends into shaded LiDAR as you zoom in. Close-up colours are illustrative. The map streams data and keeps it in memory only while the page is open.

## Measure a slope

1. Choose **Measure** in any view. Tap any two points, on or off a path.
2. Read the average slope from A to B. **+5%** means a 50 cm climb over 10 m. **Reverse** swaps the points.
3. Tap again to start a new line or choose **Done** to finish.

Readings use the 50 cm ground grid at true scale. Longer profiles use a coarser grid between endpoints. Bridges and underpasses may differ from ground level.

## Map data

- Contains modified Copernicus Sentinel data (2025). [Sentinel-2 imagery](https://registry.opendata.aws/sentinel-2-l2a-cogs/) from 16 May 2025 at 10 m per pixel. [Terms of use](https://dataspace.copernicus.eu/terms-and-conditions).
- [Phase 5 terrain](https://www.data.gov.uk/dataset/78daa005-99d9-4f9f-ac0a-29dd52c59d66/lidar-for-scotland-phase-5-dtm) · Crown copyright Scottish Government and Fugro (2021).
- [Phase 5 surface](https://www.data.gov.uk/dataset/064854dd-f237-4633-8b83-c419c9c34777/lidar-for-scotland-phase-5-dsm) · Crown copyright Scottish Government and Fugro (2020).
- [Scottish Public Sector LiDAR archive](https://registry.opendata.aws/scottish-lidar/) · [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).
- Street vectors from [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright).

<details>
<summary>For developers</summary>

With Node 24 or 26 and npm, run `npm ci` then `npm run dev`. Open the URL Astro prints.

- `npm run check` checks types, lints, tests and builds the site.
- `npm run test:survey` checks live LiDAR readings.
- `npm run test:e2e` tests the map in Chrome.
- `npm run build` builds the site with the Cloudflare adapter.

</details>

## Acknowledgement

Thanks to the support of OpenAI Academic Programme.
