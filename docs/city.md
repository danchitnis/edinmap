# Edinburgh 3D layer

See [3D streets and public data](streets.md) for the optional reconstructed streets, public datasets, walking checks and preview commands.

Turn on **Buildings and trees** to explore from above. Select the walking figure to descend near the current focus. The walker tries the centre first, then nearby open ground within 60 m. If the area is unavailable, return to the map and choose a new location. Leaving a walk restores the aerial layer choice, zoom and terrain scale around the new position.

## Coast, water and railways

The info button switches between **Slope**, **Terrain** and **Buildings & walk**. The third view enables the 3D layer over satellite imagery. Select the walking figure to descend. The layers panel still allows individual combinations.

[network.py](../cities/edinburgh/pipeline/network.py) runs during `npm run city:generate`. It uses the same Scottish OpenStreetMap extract and Phase 5 ground grid as the other city assets. The release archive includes two gzip files for water and railways.

- `water.dat` stores 6,250 × 4,100 unsigned bytes at 4 m spacing, west to east from E310000 and south from N681400. Polygonising the coastline against the map boundary keeps islands and harbour walls on the land side. Values 208–255 mark the Forth and vary with distance from shore. The sea uses a fixed 0 m datum with no tidal or depth model. Inland water uses code 128 and follows the terrain. Mapped water polygons are supplemented with approximate widths for open rivers, canals and streams. Narrow channels can be lost at this resolution.
- `tracks.dat` contains JSON arrays of a bridge flag followed by repeated local x and z in decimetres and elevation in centimetres. The current extract yields 818 above-ground railway sections, including sidings. Each mapped rail way is sampled at intervals up to 3 m. Tagged tunnels are omitted. Ordinary railway bridges interpolate between endpoint heights. A median filter and a 5.5% maximum grade along connected tracks suppress false climbs at overhead roads. The two southern rail approaches meet at a common estimated deck level of 50.5 m. The two tracks on the Forth Bridge are part of its own model. The renderer adds ballast, regular sleepers and paired rails at close range. Track gauge, sleepers and deck details are illustrative.

### Queensferry

The three crossing models use paired OSM ways for alignment, the southern LiDAR surface for deck and tower placement, and published structural dimensions. The [Queensferry Crossing](https://www.theforthbridges.org/about-the-forth-bridges/queensferry-crossing/queensferry-crossing-facts-figures/) has three cable-stayed towers. The [Forth Road Bridge](https://www.theforthbridges.org/about-the-forth-bridges/forth-road-bridge/forth-road-bridge-facts-figures/) has a suspended main span and a walkable deck. The [Forth Bridge](https://www.theforthbridges.org/about-the-forth-bridges/forth-bridge/forth-bridge-facts-figures/) carries the railway on three red cantilevers.

The ground survey ends at N680000. The additional 1.4 km strip uses the mapped shoreline and estimated banks rising to the northern abutments. Values 0–52 encode the display heights there. This strip has no surveyed walking terrain. Walking can continue along the road bridge, including beyond the survey boundary. **Terrain** in Measure reports the original surveyed ground where available. **Street surface** can read modelled decks. The estimated north bank has no surveyed ground measurements.

Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/network.spec.ts` for fixed camera checks of the three crossings, a bridge walk, railway detail, Duddingston Loch and the mode picker.

## Council roads and pavements

Copyright City of Edinburgh Council, contains Ordnance Survey data © Crown copyright and database right 2026

[Adopted Roads](https://www.arcgis.com/home/item.html?id=d0adba74ef7441f68324a604a8dada7b) and [Parking Bays](https://www.data.gov.uk/dataset/82368b29-c047-4cfa-9770-9bcfa251ef9b/parking-bays-city-of-edinburgh) are available under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The [extractor](../cities/edinburgh/pipeline/adopted.py) pages through the council's vector services in British National Grid coordinates. It reads 125,798 adopted road, pavement, shared path and verge records and 7,062 parking records within the map envelope. It drops degenerate rings and clips elevated surfaces away from the ground. Parking outlines are illustrative. Consult street signs for restrictions.

Each of the 60 gzip JSON files named `streets-0.dat` through `streets-59.dat` covers four by four city cells. Each dictionary maps cell IDs to street tuples with decimetre polygon rings. The worker shares recent areas and skips the download for distant skyline cells. Council polygons refine mapped surfaces, including asphalt, stone flags and setts. OSM supplies private roads, missing links, paths, steps and crossing details. Council surface boundaries describe horizontal extent. Elevations come from LiDAR and estimated profiles. These additions are local static assets. Visitors make no requests to the council.

### Dean Village and the Water of Leith

[Dean Village fitting](../cities/edinburgh/pipeline/dean.py) takes the median across a narrow strip along each mapped centreline, removes isolated height spikes, smooths the longitudinal grade and tapers the correction outside the adopted outlines. The two sides of the retaining wall keep separate levels. Bell's Brae still rises about 20 m. In the first 90 m of its upper section the largest height change over 0.5 m fell from 0.157 m to 0.081 m in the fitted grid. The patch also covers Belford Road, Dean Path, Hawthornbank Lane, Miller Row, the Water of Leith Walkway, West Mill Lane and Queensferry Street. The `dean.dat` file contains the local half-metre grid as sparse runs, using the housing grade encoding below, with wall anchors and a separate metal walkway alignment in decimetres. Under Belford Bridge, OSM way 1009344401 follows the level of the open approaches at about 34.6 m. The surface raster there included the overhead road and tree crowns at 42–57 m. Measurements retain the source survey.

- The [Dean Bridge report, page 8](https://www.edinburgh.gov.uk/downloads/file/37895/rp04a-dean-bridge-structures-report-final#page=8) gives four main spans of 27.4 m and a rise of 9.1 m. A single deck joins the 7 m road to two 2.4 m pavements. The walkway and river remain below it.
- The [Dean Path crossing](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB27952) and [Belford Bridge](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB51337) each have a single river opening. [St Bernard’s Bridge](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB27948) also has a smaller land arch. Local ground beneath these decks is interpolated from the exposed banks and river. The hidden profiles, arch dimensions and masonry details are estimates.

### Waverley, Calton Road and smaller crossings

[North Bridge](https://www.edinburgh.gov.uk/downloads/file/37902/rp04b-north-bridge-structures-report-final#page=8) has three 53 m spans with six arched girders per span. The model uses the council's 16.1 m carriageway and a 23 m overall width. The road rises from about 67.7 m to 74 m. North Bridge and Waverley Bridge have separate deck and station heights. Two station roof footprints previously included returns from North Bridge. They now follow the station roof. Waverley Bridge supports and bracing are illustrative. The station interior is outside the walking model.

The [Regent Bridge listing](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB27945) describes a single semicircular arch. The lower route along Calton Road is about 53.8 m above sea level with Waterloo Place at 68.4 m. On [South Bridge](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB27950), only the exposed Cowgate arch is modelled. The other vaults remain concealed. The two carriageways are 11.6 m and 6.2 m respectively.

[The wider bridge pass](../cities/edinburgh/pipeline/spans.py) processes 1,061 OSM ways. These can be parts of a single crossing. It samples three transverse sections and accepts consistent council widths for 249 ways. Another 111 use explicit mapped widths and 701 use estimates. For 685 ways up to 75 m long the fit uses the approach heights or a robust surface trend. Uncertain profiles keep their existing surface samples. The gzip JSON `spans.dat` rows hold both endpoints, optional replacement heights and half width in local decimetres. Adjacent pieces share mitred ends at simple bends. This pass does not establish the exact structure of every bridge.

Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/dean.spec.ts tests/oldTown.spec.ts` for fixed views including the Middle Footbridge. [Continuity tests](../tests/dean.test.ts) trace both pavements and the carriageways across the detailed decks and check the levels underneath. When refreshing OSM, review the mapped feature IDs, level estimates and crossings in cells 382, 383, 385, 424 and 425.

## Walking speed and gradient

The [walking profile](../modes/walking/walkProfile.ts) follows the same walkable surface as the camera. It samples every 0.5 m for 5 m either side of the walker, carrying the last height along each side to keep bridge decks separate from streets underneath. Gaps, obstacles and sudden drops end the line. It follows the direction of travel when moving and the camera heading when stationary. The horizontal scale stays fixed and the vertical scale adjusts to the local relief.

**Gradient** is the signed percentage rise along this line. A median of slopes over distances of at least 1.5 m within 2 m of the centre limits the impact of noisy samples. A dash indicates insufficient data. **Speed** shows horizontal movement per second, including the effects of touch input, sprinting and collisions.

The speed slider sets the pace on level ground. The simulated pace falls to about 70% on a 10% climb, peaks at 115% on a 7.5% descent and falls again on steeper descents. On very steep ground the minimum multiplier is 32% uphill and 40% downhill. These are navigation settings. The walking overlay uses reconstructed surfaces, and **Measure** offers the original terrain or a reconstructed street profile.

## Walking visibility

Open **Walk settings → Visibility** to change the distance at which terrain, trees and buildings fade completely into fog. The range is 200 m to 10 km in 100 m steps. Start at 500 m for a street, 5 km for the city skyline or 10 km to see hills beyond it. Longer views transfer more data. Reset restores 500 m. The value lasts until the page reloads.

Nearby cells stay available in all directions for movement and collision checks. The worker loads more distant cells inside the camera view, prioritising those near the centre. It keeps the roof shapes and landmark meshes, simplifies the tree crowns and packs most vertices into eight bytes each. Walls with façade detail use 14 bytes per vertex in transit and 16 bytes after GPU alignment to retain the building style and wall coordinates for zooming. The skyline has a separate geometry budget of 112 MiB, reduced to 48 MiB on narrow screens or when rendering slows. Distant buildings may stop short of the selected range near the survey edge or when that budget fills.

Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/visibility.spec.ts` to compare the three ranges from Arthur’s Seat and check that turning north loads different cells.

## Walking camera

[The camera](../apps/web/map/city/phone.ts) moves the existing WebGPU canvas into the phone and sets its projection to the viewfinder dimensions. Lens magnification scales the focal length at the same eye position. The field of view narrows as zoom increases. No device camera permission is needed.

The phone streams terrain, city cells and tracks within its viewing frustum. Tile boundaries include a margin for buildings that cross cells. The walking collision data stays cached, and only the viewfinder is rendered. Visibility increases with magnification up to 10 km. At 3× and above, the castle cell uses the detailed model when in view. Distant façades use the same window, door and masonry patterns as nearby buildings. The renderer measures how much wall each pixel covers, fading the patterns in as you zoom. A wall seen edge-on shows less detail than one facing the camera. A higher-resolution JPEG can resolve more windows than the live preview. These patterns are estimates informed by building type, mapped entrances and storey counts where available. Zoom cannot recover the exact appearance of an individual façade.

The map, walk and camera share a reversed 32-bit floating-point depth buffer for buildings, terrain and water. This keeps windows and their frames distinct at long range without writing fragment depth.

The shutter waits up to four seconds for pending city and terrain data, then renders the same framing at 2400 pixels on the long edge. The JPEG includes the sky and a source credit. Live drawing pauses during review. Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/phone.spec.ts` for desktop and portrait captures from Arthur’s Seat.

## New housing

Some streets and homes on the current map were still earthworks when the survey was flown. In **Buildings and trees** and walking mode, nearby terrain follows an estimated finished surface around [these groups of homes](housing.md). Switch off the layer to see the original ground. The **Terrain** option in Measure reads the survey heights. Estimated road levels should not be used for engineering or accessibility decisions.

During generation, [estates.py](../cities/edinburgh/pipeline/estates.py) checks samples inside mapped homes and house-sized footprints within 32 m of residential roads. It requires at least 12 valid interior probes, with 85% showing less than 1.25 m of surface above ground. It rejects areas where the surface and ground grids appear to be copies. A cluster starts with at least six candidates and a 60% majority within 45 m. The scan includes nearby rows of homes and retains groups of eight or more. This can miss smaller developments and mistake gaps in the survey for new housing.

The fit uses a 2.5 m lattice and a robust local trend with a smoothing radius that shrinks towards the edges. It fades around existing homes, water, major roads, mapped steps, bridges and tunnels. The renderer uses the same surface for the ground, walking height, building foundations, entrances, trees and walls. It preserves the original grid for measurement. In each affected cell, optional field `g` holds runs of grid nodes. The first entry is a row-major offset in a 251 × 251 grid. The remaining entries encode signed centimetres multiplied by 128 plus a blend percentage. Adjacent cells share their outermost nodes.

The [area inventory](../public/city/v1/estates.json) lists candidate counts, street names and British National Grid bounds in west, south, east, north order. Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/estates.spec.ts` for the Lochiel Avenue views.

## Coverage and limits

The [coverage report](../public/city/v1/coverage.json) covers all 15 survey tiles. NT37NW has no usable building or tree observations. The dataset has 177,924 building polygons and 364,411 trees. A building can have several polygons. Of the tree locations, 50,114 come from council records and 314,297 are estimates. The 980 geometry files total 58.86 MB. The renderer suppresses 197 coincident tree records visually. The browser requests only nearby cells.

The layer is a visual reconstruction. Roof shapes, windows, doors, construction styles and branch clearance are estimates. The renderer uses surveyed heights and mapped footprints with procedural materials. The City Art Centre and Fruitmarket have individual window patterns. The 20 separate landmark meshes add details such as spires, domes, colonnades and castle towers. Several meshes can represent parts of a single landmark. Photos inform selected details. The renderer does not download or project street photographs.

- Ground and surface heights come from the Scottish Phase 5 LiDAR survey. The initial build resamples the 50 cm grids at 1 m. A second pass uses the native grids and individual laser returns. The existing slope tool still reads actual ground samples. The walker uses the available ground grid and estimates bridge heights separately.
- Footprints, building tags, walls, passages and road masks come from the same OpenStreetMap extract. Identical polygons are deduplicated. Heights use the 80th percentile of exposed roof samples, then mapped height or storey count, then an estimate by size. The classifier combines use, height, size and approximate Old Town and New Town boundaries. Seven residential and civic categories plus outbuildings and retail are defined in `style()`.
- The tree detector looks for peaks in LiDAR height above ground that also have satellite canopy evidence. It excludes mapped roofs as trunk locations. It retains council points where possible, matching nearby crown peaks and estimating widths and offsets independently. Branches can reach over roofs and pavements. The grids cannot resolve individual hidden branches, and adjoining crowns can merge. Survey and imagery dates differ.
- Mapped walls, buildings, water and tree trunks block movement. Some passage widths, bridge decks and stairs are approximate. North Bridge uses a fitted gradient between the two approaches to avoid vehicle spikes. The model does not establish public access or safe routes.

See [source credits and licences](../public/city/credits.txt) for the data and image references. The derived map database is available under ODbL 1.0. Keep its credits with redistributed data.

## Reconstruction

The offline pass reads [343 one-kilometre point files](../public/city/v1/sources.json) covering parts of the 375 km² map. They occupy 12.18 GB compressed. The inventory lists 32 squares absent from the archive, file sizes, checksums, cache times, coordinate systems and licences. The council checksums refer to the cached query results. A missing listed file fails the build. An unlisted square uses the grid. The browser receives compact geometry parameters. It never fetches LAZ.

1. **Roofs.** The importer checks bounds against British National Grid filenames, checks embedded projection data where present and compares sampled ground returns to the 50 cm DTM. It indexes single, non-withheld class 1 returns in ten-metre bins. Each footprint uses absolute elevations relative to a common base, omits courtyards and trims a 35 cm rim. This reduces contamination from adjacent structures. The fitter tries flat planes, gables and hips on the dominant and transverse axes and considers mapped directions. It rejects sparse, poorly supported and implausible solutions. A candidate must reduce mean vertical error on reserved samples by over 5.5 cm and score below 70 cm, with individual errors capped at 3 m. The grid gets first choice. Points have to improve on the current choice by the same margin.
2. **Parts and landmarks.** Mapped ground-level sections can split the parent shell. The importer clips overlapping parts, keeps the remainder and rejects ambiguous partitions. Raised parts with a nonzero minimum height are excluded. The four compact towers require clusters in both survey products. Liberton Kirk in cell 668 has an estimated 21.5 m tower above the base, with a roughly 5.6 × 5.9 m plan. Its openings and trim are illustrative. The custom landmark meshes take precedence except where the local castle model replaces them.
3. **Streets.** Mapped crossings and lowered kerbs are matched to roads. Council tramlines need nearby OpenStreetMap tracks. Single and double yellow restrictions need support near mapped road edges. Dates and street widths vary. These markings are illustrative and cannot establish current parking rules. The new strokes leave the walking grid untouched.
4. **Trees.** Each mapped tree point can support one nearby existing trunk across cell boundaries. A 9 × 9 grid of surface samples estimates the two crown widths. Nearby mapped trunks allow slightly sparser support. Unclear crowns keep the old silhouette. The existing canopy filter still governs new detections, so trees absent from older imagery can be missed. The citywide match found 15,337 trunks with an OpenStreetMap point within 2 m and adjusted 32,222 crowns. No collision positions moved.
5. **Architecture.** The map uses available material or colour tags and plausible storey counts. Some older residential buildings with a mapped construction date get an estimated sandstone palette. Mapped entrances anchor decorative doors where the wall allows them. Other windows and doors use repeatable patterns. The reconstruction adds no third-party street photographs or Google imagery.

The original footprint, ground raster, bridge, passage, wall and trunk data remain available to the existing navigation code. Each level of detail uses the same roof dimensions. The [comparison results](reconstruction.md) include the five pilot areas and limits of the evaluation.

## Edinburgh Castle

In **Buildings and trees** or walking mode, approach from the Esplanade. Cross the drawbridge, walk through the Gatehouse and turn right along the rising setts to the Portcullis Gate. Beyond the vault, the Lang Stairs lead up to the chapel path. The longer, winding approach climbs through Foog’s Gate towards Crown Square. The [castle’s access guide](https://www.edinburghcastle.scot/plan-your-visit/access-guide/) describes the gradients and surfaces.

[The generator](../cities/edinburgh/pipeline/castle.py) reads the same OpenStreetMap extract and Scottish Government Phase 5 half-metre ground and surface grids used by the rest of the city. The `castle.dat` contains gzip-compressed JSON. Each route station gives east and south offsets from E322500 N672500, elevation above datum and estimated half-width, all in metres. The road also has an index for the entrance to the Portcullis Gate. Foog’s Gate stores its position, ground level and wall top.

- The main line follows OSM ways 4301293, 290611921, 290611927, 204976576 and 204976575. The bridge rises from 109.84 to 111.20 m over a dry ditch estimated at 104 m. At both vaulted entrances the path interpolates between thresholds. At Foog’s Gate the surface rises to about 135 m over a road at 129.5 m.
- The stairs follow 23971310 and the flights and landings on 304973514, 304973506–512. The [Royal Route](https://www.edinburghcastle.scot/see-and-do/tours-guides-and-itineraries/royal-route/) confirms 70 steps. Their distribution across four flights and equal rise are estimates. The walking camera follows a smooth incline. Ways 23971309 and 23971359 provide the chapel and Crown Square paths. The last few metres into the square are interpolated.
- The [castle model](../cities/edinburgh/castleMesh.ts) uses mapped outlines, ground and roof samples and the [scheduled monument description](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CSM90130). Historic Environment Scotland’s archived descriptions inform the [Gatehouse](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB48218), [Portcullis Gate and Argyle Tower](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB48227), [Foog’s Gate](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB48217), [Lang Stairs](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB48221), [batteries](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB28010) and [Royal Palace](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB48226). The arches, bracket depths, gun openings, bronze figures and carved details are illustrative. Airborne survey cannot resolve the undersides of overhangs or the vault interiors.

The [Crown Square and barracks model](../cities/edinburgh/castleCourt.ts) follows the mapped building footprints and survey roof heights. The [aerial view by Andrew Shiva / Wikipedia](https://commons.wikimedia.org/wiki/File:Scotland-2016-Aerial-Edinburgh_Castle.jpg) informs the rampart line, the steps between yards and the roof shapes. [Kim Traynor’s view from Heriot’s](https://www.geograph.org.uk/photo/1413021) shows the southern windows, twin palace gables and flag. The [reference list](../cities/edinburgh/survey/castle.json) includes the author, licence, link and observations for each photograph. Open **Photo survey and image credits** and search for **Edinburgh Castle**. Both apps include references without a reliable camera fix as unpinned credits.

The [rock generator](../cities/edinburgh/pipeline/crags.py) samples the Phase 5 half-metre ground survey from the ramparts towards the foot of the cliff. Run `.city-cache/venv/bin/python cities/edinburgh/pipeline/crags.py` from the repository root to regenerate [the rounded profiles](../cities/edinburgh/crags.json) from the cached NT27SW and NT27SE grids. Each row stores the local east and south coordinates at the two endpoints followed by eleven heights in metres. Rebuild the web bundle and repack the desktop city to pick up a change.

The [cliff mesh](../cities/edinburgh/castleRock.ts) uses fixed-seed facets, with fewer faces at a distance. The web and Mac materials use the distance along the cliff and elevation to keep the joints continuous around corners. Individual fractures, turf, masonry weathering, window details and the stationary flag are visual estimates. No photographic textures are loaded. The relief is visual only. Measurements and walking heights still use the underlying survey and existing path grades.

Cell 424 loads this supplement in place of the simplified castle meshes. The ordinary walking skyline and the fallback if the supplement fails to load retain the simpler models. The half-metre terrain adjustment is local to the 3D layer. **Measure** keeps the original survey. The model does not establish access rights or clearance for real visitors.

Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/castle.spec.ts` for fixed views. [The route tests](../tests/castle.test.ts) sample walking heights at intervals up to 25 cm and test the model triangles along each centreline at 35 cm and 1.7 m above the path.

## Old Town streets at different heights

Set **Terrain scale** to **1×** to compare the streets with their real proportions. Walking uses 1× automatically. Exaggeration increases the height difference between the roads and can make retaining walls look much taller than the buildings.

The survey grid records just one height per location. In the three crossings below it follows the upper road. The [Old Town model](../cities/edinburgh/oldTown.ts) uses mapped alignments and unobstructed samples on both approaches to estimate a separate lower level. The [bridge geometry](../cities/edinburgh/arches.ts) replaces the covered area of the terrain only while its city cell is loaded. The walking level follows the approach. Entering a walk directly above an arch starts on its deck. To walk underneath, start along the lower street.

| Crossing | Approximate lower elevation | Upper elevation |
| --- | ---: | ---: |
| Cowgate under George IV Bridge | 70.2 m | 85.0 m |
| Merchant Street under George IV Bridge | 76.0 m | 84.4 m |
| Cowgate under South Bridge | 64.0 m | 74.6 m |

The Victoria Terrace path follows the tops of the shop buildings and passes through two covered sections. The boardwalk near the castle uses a level surface at 83.3 m, consistent with the unobstructed part of the path. Tree and roof heights previously pulled short stretches up to 94 m. The gate approach now meets the mapped opening. The arches, masonry, paint, doors and shop windows are illustrative. The changes apply to the local reconstruction. **Measure** still reports the original ground survey, which can follow a bridge where the lower street is hidden.

The overrides are applied to cells 424 and 425 on decode. Review their path coordinates, OSM area IDs and wall joins when refreshing the source extract. Run `PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/oldTown.spec.ts` to capture the fixed views and traverse the three arches. The city unit tests check both levels, the gate passage, boardwalk heights and the terrace.

## Live 2 m imagery

Satellite, Buildings and trees, and walking share one live map image from the [2021 European true colour mosaic](https://land.copernicus.eu/en/products/european-image-mosaic/very-high-resolution-image-mosaic-2021-true-colour-2m). The overview uses 2025 Sentinel-2, so you may see changes in construction, shadows or foliage as you zoom. The high-resolution contribution starts below 4,300 m camera distance and reaches full strength by 3,200 m in the centre. The image edges fade to the underlying map.

The browser makes a WMS GetMap request directly to the European Environment Agency in EPSG:3035. Each response covers 1,024, 2,048 or 4,096 m per side at 2 m per pixel. A wider view is reused for closer zooms. The app keeps only the current image in memory, releases replaced textures and requests no persistent cache. There is no API key, login or bulk imagery download. Preserve the on-screen attribution and the [CLMS source information](https://land.copernicus.eu/en/faq/data-use-terms-and-conditions/how-do-i-cite-clms-data).

The shader samples the image in world coordinates. It tests the core, rim and outside of larger tree crowns for green vegetation. The silhouette can contract by up to 1 m or expand by up to 0.6 m. Trunks, heights and collision boundaries stay fixed. Imagery never changes slope calculations or walkability.

### Roof and ground reconstruction

In **Satellite** with **Buildings and trees** enabled, the ground starts blending into reconstructed surfaces below 620 m from the camera. Walking uses the same materials regardless of the selected aerial layer. Streets and names controls the cartographic overlay. Physical ground surfaces come from the local city cells even with that overlay hidden.

- A sample inside the largest triangulated roof face supplies a colour for the entire building. Nearby bright samples can support a light flat roof. Staggered slate courses and flat roof panels follow the building axis. The data includes roof tags for 5,579 polygons. Survey fits can specify flat, gabled or hipped planes. Unresolved hips use the simpler pitched model. The seams, panels and tiles are illustrative.
- OpenStreetMap contributes carriageways, separate footways, side-specific pavements, pedestrian areas, parks, steps and water. Widths use tagged metric widths, estimates, lane counts or class defaults. A pavement tagged on the road is offset from its centreline. A separately mapped pavement follows its own geometry. Explicit two-lane asphalt roads receive illustrative dash marks and tagged zebra ways receive stripes. Kerbs and steps are shaded details, with no extra collision barriers. Overlapping levels can share a surface pattern on bridges.
- The renderer redraws a local texture from these vectors at changes of location or detail. A second 48 m view around the walker gives about 4.7 cm per texture sample. The underlying coordinates are rounded to decimetres. Unmapped areas use satellite greenery cues and estimated ground materials. The 1 m cover grid still supplies shading, collision data and fallback colours.

The 2 m spacing describes image samples. Captures vary in date, viewing angle and sharpness. Registration errors, shadows, seasonal colour and overhanging trees can affect the estimates. The projection test in `tests/imagery.test.ts` measures numerical agreement with the full coordinate transform, not the absolute position of objects. The offline rebuild below does not depend on this live service.

## Rebuild the assets

Git keeps the generator, credits, coverage report and [SHA-256 checksums](../public/city/v1/manifest.json). The 960 `.bin` cells, 20 `.mesh` landmarks and `.dat` supplements, including the street sections and public layers, stay on disk in `public/city/v1` and ship as static assets. From the repository root, run `npm ci` with Node 24 or 26, then restore the matching web release. The three JPEG previews are separate from geometry generation and are checked against [their own hashes](../cities/edinburgh/pipeline/previews.json).

### Generate from public sources

For the first deployment or a data refresh, install Python 3.14 and curl and allow about 35 GB of temporary space. This method makes no requests to the hosted copy of EdinMap.

```sh
npm run city:generate
```

The command creates a virtual environment, installs pinned dependencies, downloads missing inputs, extracts OpenStreetMap features and builds all 15 survey tiles. It adds streets, roof details and landmarks, validates the geometry, then installs the files and updates the coverage report and checksums. Failed downloads or validation leave the existing map in place.

Run `npm run city:generate -- --fresh` to download all inputs again. Without `--fresh`, the generator rebuilds from inputs in `data/edinburgh/inputs/`. Set `CITY_CACHE` to relocate the input cache and virtual environment, or `PYTHON` to select the interpreter when creating the environment.

Keep a copy of the raw inputs for repeatable builds. Council records can change and Geofabrik rotates dated extracts. If the Scottish extract in `cities/edinburgh/pipeline/fetch.py` expires, set `CITY_OSM_URL` to a replacement Scotland PBF URL and run with `--fresh`. For a new release, check landmark area IDs in `build.py`, review the coverage and checksum changes, and update the source credits.

### Restore a published release

Download `web-v1.tar` and `SHA256SUMS` from the matching GitHub Release into `downloads/`. Use a fresh directory and keep the extracted `views/` folder beside `v1/`.

```sh
set -e
(cd downloads && grep '  web-v1\.tar$' SHA256SUMS | shasum -a 256 -c -)
mkdir -p build/staging
mkdir build/staging/web-restore
tar xf downloads/web-v1.tar -C build/staging/web-restore
npm run city:download -- build/staging/web-restore/v1
npm run city:ensure
```

Alternatively, replace the example origin with a site serving this checkout's versions of `/city/v1/` and `/views/`.

```sh
npm run city:download -- https://your-map-host
```

Only missing or mismatched files are requested. Each download must match the checksum in this checkout. If the host serves a different release, use the generator or a matching host.

`npm run dev`, `npm test` and `npm run build` run `npm run city:ensure` first. This checks local files without contacting the host. For an explicit online restore set `CITY_ASSET_HOST` to the site origin. The offline CI script clears this variable. Before offline checks, restore a build cache of `public/views/*.jpg`, `public/city/v1/*.bin`, `*.mesh` and `*.dat` keyed by the manifest, or generate before building.

### Deploy the web app to Cloudflare

From the repository root, run `npm run deploy:check` for a production build and a Cloudflare dry run. Inspect `build/web/` for the complete static site. It matches the checked assets in `.cloudflare/output/v1/workers/default/assets/`. When ready, `npm run deploy` builds once, checks that build and passes it to [Cloudflare with `--prebuilt`](https://developers.cloudflare.com/cf/projects/#deploy-a-prebuilt-build). The default Worker serves static assets. The prerender Worker runs at build time.

Git exclusions do not control deployment. Astro copies `public/` into the site. The [web checks](../tools/web-deploy.ts) run during Astro builds, including builds started by `cf deploy`. They allow the web city manifest and its verified data, credits, metadata, icons and view previews. The build adds the page, camera survey credits, hashed scripts, styles and fonts, and cache headers. Update the allowlist and tests when adding public files. Keep native packages, release archives, survey inputs and review files outside `public/`. Avoid running `cf deploy --prebuilt` by itself because that skips the build checks.

Use local deployment if Cloudflare must never read desktop source. A connected Git build can check out the repository even though the published site only serves web files.

### Stage a comparison

Run `npm run city:generate -- --pilot` to build the original city and refine 25 cells around [five fixed views](../cities/edinburgh/pipeline/pilots.json). It fetches only the pilot subset of LAZ files. Use `--stage` for a full rehearsal. Both commands keep the current release in place and print a unique folder under `build/staging/web`. Set `CITY_PREVIEW` to the last component of that folder when testing. Example commands for a Unix shell follow.

```sh
PUBLIC_CITY_PILOT=1 CITY_PREVIEW=pilot-XXXXXX CITY_TRIALS=3 npm run test:e2e -- tests/pilot.spec.ts
.city-cache/venv/bin/python cities/edinburgh/pipeline/test_reconstruction.py
.city-cache/venv/bin/python cities/edinburgh/pipeline/compare.py public/city/v1 build/staging/web/stage-XXXXXX/public/city/v1 --repeat build/staging/web/stage-YYYYYY/public/city/v1
```

The comparison expects the same base inputs. It fails if any original walking field, parent building or custom mesh changes. The optional repeat checks every compressed file byte for byte. Keep the previous client and `public/city` together before installing a new build. The preview hash is enabled only in builds with `PUBLIC_CITY_PILOT=1`.

## Runtime and file format

The layer uses the same British National Grid origin as the map. Local x increases east from 322500, z increases south from 672500, and y is elevation in metres. Cell IDs run from 0 to 959, west to east in 40 columns, then north to south. Each cell spans 625 m and groups four 312.5 m patches. Building centroids, trunk locations and segment midpoints determine ownership. A worker constructs geometry for the current detail level. Navigation checks loaded neighbours and uses the same obstacles at either level.

The files contain gzip data. Serve them as binary files without adding a gzip content encoding for the inner stream. The decoder is in [data.ts](../cities/edinburgh/data.ts).

- A `.bin` expands to a 4-byte little-endian JSON byte length, the UTF-8 object and 625 × 625 bytes of ground cover. Each byte holds a surface index in the bottom three bits and a baked shadow level in the upper bits.
- The JSON stores version `v`, buildings `b`, trees `t`, walls `w`, passages `p` and bridge segments `d`. Coordinates and lengths are decimetres. Each polygon starts with the exterior ring and then its holes. The optional `s` array stores street kind, finish, width, lanes and coordinate paths. A zero width indicates polygon rings. The optional final building field stores roof shape, material and colour. The building source field is 1 for LiDAR, 2 for mapped attributes and 0 for a size estimate. Tree ID 0 denotes an inferred location.
- Optional `f` maps a zero-based building index to its details. A roof `r` stores [method, top above base, rise, normal angle in local x/z degrees, hip inset]. Methods 1, 2 and 3 identify the native grid, laser returns and mapped dimensions. `parts` stores [rings, profile] pairs. `tower` stores [x, z, width, depth, rotation in degrees, height]. `c` is packed RGB, `historic` indicates an estimated period colour, `l` is levels and `d` stores [wall index, distance along wall] pairs. Tree field ten gives aspect in tenths, defaults to 10 and uses zero for a suppressed duplicate. New street kinds are rail, single, double, cross and kerb.
- Each `.mesh` contains little-endian float32 positions followed by attributes. For N vertices the first 3N floats give xyz in metres. The next 5N give anchor height, packed RGB, material style and two façade coordinates. A mesh adds to or replaces the mapped shell as defined in [mesh.ts](../cities/edinburgh/mesh.ts).
- At camera distances of 4.3 km or more the existing surface layer serves as the overview. Nearer cells hide the raised surface only after geometry arrives. When a detailed landmark is unavailable, a shell or simplified shape remains. Retry loads failed assets again.

Publish the client, cell files and landmark files together. For incompatible changes bump the data path and format version together. The previous bundle and client must be restored together on rollback.

## Checks

Run `npm run check`, `npm run test:survey` and `npm run test:e2e`. The latter two use live data. `node cities/edinburgh/pipeline/check.ts` additionally builds all 960 cells at both detail levels and checks every vertex. The Python comparison reports the differences between LiDAR roof estimates and mapped heights, and how often a council location has a nearby crown. This checks consistency between sources. It is not an independent accuracy survey.

In release 1, the median absolute difference between LiDAR roof estimates and numeric OpenStreetMap height tags was 0.7 m for 129 small residential buildings and 2.65 m for 66 tenements. It reached 5.4 m for 41 large or commercial buildings and 7.0 m for 15 religious buildings. These samples exclude custom landmarks. The roof estimator can miss narrow peaks such as spires. After matching the tree records, 23,346 of 50,114 council locations were within 5 m of an estimated crown centre. This count measures overlap after matching and cannot establish detection accuracy.

For a repeatable local timing check, run `CITY_BENCHMARK=1 npm run test:e2e -- tests/city.spec.ts --grep desktop`. After landing, the test holds forward for 30 seconds and backward for 30 seconds, twice. It measures animation frame intervals in Chrome. These timings exclude initial downloads. Touch emulation exercises controls. Test again on a physical phone to assess memory, thermal throttling and frame rate.
