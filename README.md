# Edinburgh Map

See how steep a street or path is before you walk or cycle it. Explore Edinburgh in 3D from the airport to Dalkeith.

## Check the next 10 metres

1. Start on The Mound or choose **City view** and zoom into your neighbourhood.
2. With **Streets** on, tap a road or path. Check that the arrow follows your route. Away from mapped paths, it points straight ahead.
3. Use **Reverse** to turn around or the **10 m** arrows to move along the route.

**+5%** means you climb 50 cm over 10 m. **−5%** means you descend the same amount. The outlined strip shows how steep the road is. The surrounding colours show the slope of the land beside it.

Drag to rotate, right-drag to pan, and pinch or scroll to zoom. Increase **Terrain scale** to make gentle slopes easier to see. The readings stay the same.

Slopes are estimated from ground heights. Bridges, steps and underpasses may differ.

## Map data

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
- `npm run build` creates `dist/` for static hosting over HTTPS.

</details>

## Acknowledgement

Thanks to the support of OpenAI Academic Programme.
