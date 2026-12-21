# Edinburgh 3D layer

Turn on **Buildings and trees** to explore from above. Select the walking figure to descend near the current focus. The walker tries the centre first, then nearby open ground within 60 m. If the area is unavailable, return to the map and choose a new location. Leaving a walk restores the aerial layer choice, zoom and terrain scale around the new position.

## Coverage and limits

The [coverage report](../public/city/v1/coverage.json) covers all 15 survey tiles. NT37NW has no usable building or tree observations. The first dataset has 177,924 building polygons and 364,411 trees. A building can have several polygons. Of the tree locations, 50,114 come from council records and 314,297 are estimates. The files total about 57 MB. The browser requests only nearby cells.

The layer is a visual reconstruction. Roof shapes, windows, doors, construction styles and branch clearance are estimates. The renderer uses surveyed heights and mapped footprints with procedural materials. The City Art Centre and Fruitmarket have individual window patterns. The 20 separate landmark meshes add details such as spires, domes, colonnades and castle towers. Several meshes can represent parts of a single landmark. Photos inform selected details. The renderer does not download or project street photographs.

- Ground and surface heights come from the Scottish Phase 5 LiDAR survey. Offline analysis resamples the 50 cm grids at 1 m. The existing slope tool still reads actual ground samples. The walker uses the available ground grid and estimates bridge heights separately.
- Footprints, building tags, walls, passages and road masks come from the same OpenStreetMap extract. Identical polygons are deduplicated. Heights use the 80th percentile of exposed roof samples, then mapped height or storey count, then an estimate by size. The classifier combines use, height, size and approximate Old Town and New Town boundaries. Seven residential and civic categories plus outbuildings and retail are defined in `style()`.
- The tree detector looks for peaks in LiDAR height above ground that also have satellite canopy evidence. It excludes mapped roofs as trunk locations. It retains council points where possible, matching nearby crown peaks and estimating widths and offsets independently. Branches can reach over roofs and pavements. The grids cannot resolve individual hidden branches, and adjoining crowns can merge. Survey and imagery dates differ.
- Mapped walls, buildings, water and tree trunks block movement. Some passage widths, bridge decks and stairs are approximate. North Bridge uses a fitted gradient between the two approaches to avoid vehicle spikes. The model does not establish public access or safe routes.

See [source credits and licences](../public/city/credits.txt) for the data and image references. The derived map database is available under ODbL 1.0. Keep its credits with redistributed data.

## Live 2 m imagery

Satellite, Buildings and trees, and walking share one live map image from the [2021 European true colour mosaic](https://land.copernicus.eu/en/products/european-image-mosaic/very-high-resolution-image-mosaic-2021-true-colour-2m). The overview uses 2025 Sentinel-2, so you may see changes in construction, shadows or foliage as you zoom. The high-resolution contribution starts below 4,300 m camera distance and reaches full strength by 3,200 m in the centre. The image edges fade to the underlying map.

The browser makes a WMS GetMap request directly to the European Environment Agency in EPSG:3035. Each response covers 1,024, 2,048 or 4,096 m per side at 2 m per pixel. A wider view is reused for closer zooms. The app keeps only the current image in memory, releases replaced textures and requests no persistent cache. There is no API key, login or bulk imagery download. Preserve the on-screen attribution and the [CLMS source information](https://land.copernicus.eu/en/faq/data-use-terms-and-conditions/how-do-i-cite-clms-data).

The shader samples the image in world coordinates. It tests the core, rim and outside of larger tree crowns for green vegetation. The silhouette can contract by up to 1 m or expand by up to 0.6 m. Trunks, heights and collision boundaries stay fixed. Imagery never changes slope calculations or walkability.

### Roof and ground reconstruction

In **Satellite** with **Buildings and trees** enabled, the ground starts blending into reconstructed surfaces below 620 m from the camera. Walking uses the same materials regardless of the selected aerial layer. Streets and names controls the cartographic overlay. Physical ground surfaces come from the local city cells even with that overlay hidden.

- A sample inside the largest triangulated roof face supplies a colour for the entire building. Nearby bright samples can support a light flat roof. Staggered slate courses and flat roof panels follow the building axis. The data includes roof tags for 5,579 polygons. Flat and pitched profiles are simplified, including pitched approximations for hips. The seams, panels and tiles are illustrative.
- OpenStreetMap contributes carriageways, separate footways, side-specific pavements, pedestrian areas, parks, steps and water. Widths use tagged metric widths, estimates, lane counts or class defaults. A pavement tagged on the road is offset from its centreline. A separately mapped pavement follows its own geometry. Explicit two-lane asphalt roads receive illustrative dash marks and tagged zebra ways receive stripes. Kerbs and steps are shaded details, with no extra collision barriers. Overlapping levels can share a surface pattern on bridges.
- The renderer redraws a local texture from these vectors at changes of location or detail. A second 48 m view around the walker gives about 4.7 cm per texture sample. The underlying coordinates are rounded to decimetres. Unmapped areas use satellite greenery cues and estimated ground materials. The 1 m cover grid still supplies shading, collision data and fallback colours.

The 2 m spacing describes image samples. Captures vary in date, viewing angle and sharpness. Registration errors, shadows, seasonal colour and overhanging trees can affect the estimates. The projection test in `tests/imagery.test.ts` measures numerical agreement with the full coordinate transform, not the absolute position of objects. The offline rebuild below does not depend on this live service.

## Rebuild the assets

Git keeps the generator, credits, coverage report and [SHA-256 checksums](../public/city/v1/manifest.json). The 960 `.bin` cells and 20 `.mesh` landmarks stay on disk in `public/city/v1` and ship as static assets. From the repository root, run `npm ci` with Node 24 or 26, then choose either method below.

### Generate from public sources

For the first deployment or a data refresh, install Python 3.14 and curl and allow about 12 GB of temporary space. This method makes no requests to the hosted copy of EdinMap.

```sh
npm run city:generate
```

The command creates a virtual environment, installs pinned dependencies, downloads missing inputs, extracts OpenStreetMap features and builds all 15 survey tiles. It adds streets, roof details and landmarks, validates the geometry, then installs the files and updates the coverage report and checksums. Failed downloads or validation leave the existing map in place.

Run `npm run city:generate -- --fresh` to download all inputs again. Without `--fresh`, the generator rebuilds from cached inputs in `.city-cache/`. Set `CITY_CACHE` to relocate the input cache and virtual environment, or `PYTHON` to select the interpreter when creating the environment.

Keep a copy of the raw inputs for repeatable builds. Council records can change and Geofabrik rotates dated extracts. If the Scottish extract in `scripts/city/fetch.py` expires, set `CITY_OSM_URL` to a replacement Scotland PBF URL and run with `--fresh`. For a new release, check landmark area IDs in `build.py`, review the coverage and checksum changes, and update the source credits.

### Restore a published release

Replace the example origin with a site serving this checkout's version of `/city/v1/`.

```sh
npm run city:download -- https://your-map-host
```

Only missing or mismatched files are requested. Each download must match the checksum in this checkout. If the host serves a different release, use the generator or a matching host.

`npm run dev`, `npm test` and `npm run build` run `npm run city:ensure` first. This checks local files without contacting the host. Set `CITY_ASSET_HOST` to the site origin to allow automatic repairs, including on a clean CI runner. For CI without host downloads, restore a build cache of `public/city/v1/*.bin` and `*.mesh` keyed by the manifest, or generate before building. `npm run deploy` builds the site before publishing it.

## Runtime and file format

The layer uses the same British National Grid origin as the map. Local x increases east from 322500, z increases south from 672500, and y is elevation in metres. Cell IDs run from 0 to 959, west to east in 40 columns, then north to south. Each cell spans 625 m and groups four 312.5 m patches. Building centroids, trunk locations and segment midpoints determine ownership. A worker constructs geometry for the current detail level. Navigation checks loaded neighbours and uses the same obstacles at either level.

The files contain gzip data. Serve them as binary files without adding a gzip content encoding for the inner stream. The decoder is in [data.ts](../src/map/city/data.ts).

- A `.bin` expands to a 4-byte little-endian JSON byte length, the UTF-8 object and 625 × 625 bytes of ground cover. Each byte holds a surface index in the bottom three bits and a baked shadow level in the upper bits.
- The JSON stores version `v`, buildings `b`, trees `t`, walls `w`, passages `p` and bridge segments `d`. Coordinates and lengths are decimetres. Each polygon starts with the exterior ring and then its holes. The optional `s` array stores street kind, finish, width, lanes and coordinate paths. A zero width indicates polygon rings. The optional final building field stores roof shape, material and colour. The building source field is 1 for LiDAR, 2 for mapped attributes and 0 for a size estimate. Tree ID 0 denotes an inferred location.
- Each `.mesh` contains little-endian float32 positions followed by attributes. For N vertices the first 3N floats give xyz in metres. The next 5N give anchor height, packed RGB, material style and two façade coordinates. A mesh adds to or replaces the mapped shell as defined in [mesh.ts](../src/map/city/mesh.ts).
- At camera distances of 4.3 km or more the existing surface layer serves as the overview. Nearer cells hide the raised surface only after geometry arrives. When a detailed landmark is unavailable, a shell or simplified shape remains. Retry loads failed assets again.

Publish the client, cell files and landmark files together. For incompatible changes bump the data path and format version together. The previous bundle and client must be restored together on rollback.

## Checks

Run `npm run check`, `npm run test:survey` and `npm run test:e2e`. The latter two use live data. `node scripts/city/check.ts` additionally builds all 960 cells at both detail levels and checks every vertex. The Python comparison reports the differences between LiDAR roof estimates and mapped heights, and how often a council location has a nearby crown. This checks consistency between sources. It is not an independent accuracy survey.

In release 1, the median absolute difference between LiDAR roof estimates and numeric OpenStreetMap height tags was 0.7 m for 129 small residential buildings and 2.65 m for 66 tenements. It reached 5.4 m for 41 large or commercial buildings and 7.0 m for 15 religious buildings. These samples exclude custom landmarks. The roof estimator can miss narrow peaks such as spires. After matching the tree records, 23,346 of 50,114 council locations were within 5 m of an estimated crown centre. This count measures overlap after matching and cannot establish detection accuracy.

For a repeatable local timing check, run `CITY_BENCHMARK=1 npm run test:e2e -- tests/city.spec.ts --grep desktop`. After landing, the test holds forward for 30 seconds and backward for 30 seconds, twice. It measures animation frame intervals in Chrome. These timings exclude initial downloads. Touch emulation exercises controls. Test again on a physical phone to assess memory, thermal throttling and frame rate.
