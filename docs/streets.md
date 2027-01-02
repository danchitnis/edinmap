# Edinburgh streets and public layers

Open **Edinmap.app** in the repository root. In **Layers**, use **Stops** for the opposite Shrubhill shelters, **Signals** for Nicolson Street, **Cycle** for the advisory lanes at St Patrick Street, and **Pylons** for transmission towers by the bypass. Street symbols start off and shortcuts preserve the choice. Enable **Show street symbols** and zoom in on the buildings map to inspect a source record. The models and road markings remain visible with symbols off. Selecting a public layer replaces the overview symbols until you select **Off**.

For the original three walks, open **Layers** and select **Princes St**, **Leith Walk** or **Fleshmarket**. Select Walk to descend. In map view, open **Measure** and place two points. Switch between **Terrain**, **Street surface** and **Lower street** to compare the same line. On Mac, use the lower street checkbox. A gap in the profile means the model cannot establish a continuous surface. A post affects a walker but leaves the pavement height available to Measure.

In **Layers → Public data**, choose a dataset. Search a place or reference, select a result or click a marker. Try **Bus stops** and search for **Shrubhill**. The two results have different directions and destinations. For trams, choose **Tram platforms and times** and search for **McDonald Road**. Upcoming times use the real Edinburgh clock, including when the scene clock is paused. They are scheduled services. A stop stays on the map after its timetable expires.

The viewer reads public layers from the installed map edition. The data is refreshed when compiling a new map. No viewer polls the council, NaPTAN or timetable provider for updates. The web viewer retains its existing external terrain and imagery services.

## Seat placement

Run `node tools/check-seats.ts build/checks/benches.csv` to check every loaded street section against the current edition. The report records each OpenStreetMap node, its British National Grid position, height, rendering decision and reason. Set `CITY_STREET_STAGE` to check a staged web edition.

The renderer checks the centre, ends and front and back edges of each rotated bench against road and cycle surfaces and nearby bridge decks at the same height. Street paint supplies a fallback where 3D surfaces are missing. Raised pavement takes precedence over road paint. Filtering a seat also removes its walking obstruction and keeps the original record available for deduplication.

The current edition contains 2,438 bench records. The 27 identified level 0 seats inside Edinburgh Waverley (OpenStreetMap way 5208866) would otherwise rise onto the glass roof or North Bridge because the compiled street layer omits the station floor. A further 66 overlap modelled roads, eight overlap cycle tracks and 29 overlap painted streets. These are rendering conflicts. They do not imply incorrect real-world seat locations. Recheck the station node IDs when refreshing the source extract.

## What the local street edition contains

The compiler visited all 960 cells in the 25 km by 15 km survey. It added road, pavement, cycle or stair faces in 598 cells. Including furniture brings the count to 641 cells. A further 73 cells have power infrastructure only. Water, missing measurements and gaps in the source network remain possible anywhere.

| Layer group | Layers | Records | Examples |
| --- | ---: | ---: | --- |
| Transport | 29 | 246,686 | Bus and tram departures, road widths, pavement materials, parking bays, speed limits, signals, cycle provision, columns, bins |
| Energy | 5 | 3,156 | Towers, poles, line connections, charging, generation |
| Heritage | 9 | 46,605 | Listed building references, conservation areas, five shop surveys |
| Planning | 8 | 228 | Vacant land, former landfill, development areas, green belt |
| Environment | 11 | 10,258 | Parks, protected habitats, rivers, air quality management areas |
| Services | 22 | 2,539 | Schools, catchments, health facilities, electoral areas and polling places |

The 309,472 records in these 84 layers include historical editions and multiple observations at one place. Of the [69 reviewed council entries](../cities/edinburgh/pipeline/public_layers.json), 61 supply new layers, five already contribute to the original map, two are duplicate school catchment editions and Wetlands had no local records. The original council sources also provide five additional street detail layers. Three layers use [DfT NaPTAN](https://beta-naptan.dft.gov.uk/download/la) and 14 use the pinned [OpenStreetMap extract](https://www.openstreetmap.org/copyright). The tram platform layer comes from the Scottish timetable. Dates labelled “retrieved” describe the snapshot. They do not establish the date of a field survey. Area labels are representative points and long outlines are simplified for display.

The council detail layers show 46,058 road records, 64,352 pavements, 15,163 verges, 221 shared paths and 7,062 parking bays, including 1,104 Blue Badge bays. Four pavement records lacked usable local geometry. Try **Road widths and materials** with reference **104295**, **Pavements and materials** with **Princes Street**, or **Parking bay types** with **Blue Badge**.

The local Scottish GTFS preview has 2,499 boarding points with departures out of 2,832 active bus stops and bus station records. A further 44 tram boarding points across 23 stops have departures. The separate council tram inventory contains 25 records and includes older locations. The feed covers 24 December 2026 to 9 May 2028. Individual services may end earlier. ATCO identifiers link the [bus timetable](https://data.bus-data.dft.gov.uk/downloads/) to NaPTAN. The Shrubhill records 6200206920 and 6200242660 agree on direction with the mapped stops, with position differences of 7.49 m and 7.22 m respectively. The [stop placement pass](../cities/edinburgh/pipeline/align_stops.py) fits the roof on pavement, clear of the carriageway and cycle tracks. A shelter opens towards the road, with its bench or leaning rail behind the boarding area. If its position or bearing is ambiguous, a flag can stand alone. A model may move up to 5.5 m from its original position. The south-westbound Shrubhill model moved 2.6 m onto the pavement. It uses a shallow canopy between the kerb and the cycle track. Model locations and directions remain estimates.

There are 2,731 modelled flags, including 1,138 with a shelter. Of the shelters, 182 use the shallow canopy. The 2,832 NaPTAN records are a separate count. Some official stops have no matched model and some mapped flags lack a corresponding active code. The overview anchors 2,396 stop symbols to nearby models matched by code. Blue pointers indicate travel direction where the bearing is known. The searchable layer keeps the original NaPTAN coordinates and timetable IDs.

The release script blocks packaging this local schedule while redistribution terms for the Scotland archive remain under review. A build without the archive keeps the stops. Rail timetables, roadworks, casualty data, planning decisions, title parcels, flood and noise scenarios, population and connectivity remain outside this snapshot.

## What is measured and what is estimated

- The [street compiler](../cities/edinburgh/pipeline/street_model.py) takes council rings in British National Grid metres before the existing painter rounds the coordinates. It rejects missing or zero widths. South St David Street record 104295 has a zero width and an outline spanning about 23.5 m along the crossing. The two flush kerb observations are about 21 m apart. Both observations are retained. The exact current edges still need independent survey confirmation.
- LiDAR supplies starting heights. A 25 mm road offset, 120 mm kerb rise, ramp lengths, hump shapes, missing cycle widths and stair profiles are estimates. The cycle layer contains 2,094 observations. The [detail pass](../cities/edinburgh/pipeline/street_detail.py) renders 704 on-road lane sections and 937 track sections from 795 distinct mapped ways. A road boundary can split a way into several sections. Painted lanes must fit the adopted carriageway, and separate tracks stop clear of that surface. Tagged cycle widths take precedence over combined path widths. Mapped crossings and unsegregated shared paths do not receive a dedicated strip. Red paint and white bicycle symbols are a visual convention. Shared bus lanes, unclear alignments and some crossings remain informational.
- The [street finishing pass](../cities/edinburgh/pipeline/street_finish.py) measures two-lane asphalt roads at intervals of up to 2 m. It uses the connected carriageway under the mapped line, excludes detached pavements and verges, and bridges short gaps at junctions. The fitted dashed stripe affects paint only. Where measurements are insufficient the original line remains. The same pass looks for isolated height errors larger than 11 cm on street surfaces. Opposite neighbours must agree on the local grade. Corrections affect the street mesh and underlying half-metre samples, preserving the modelled kerb rise. The stage records counts and edits in `street-finish.json`.
- [Traffic calming](../cities/edinburgh/pipeline/traffic_calming.py) uses mapped observations and the available asphalt on both sides of each point. The model adds a 75 mm rise to the sloping road, with a 1.8 m cosine ramp in each direction. Tables have a 4.4 m level section between ramps. A flat strip of at least 25 cm follows each kerb, with a gradual transition up to 65 cm wide. The flat strip can widen at bends. The mesh resolves the ramps at 20 cm intervals and supplies wheel contact in both viewers. Yellow cross-hatching identifies these modelled features. Dimensions and paint are illustrative. Overlapping observations and sites without a clear footprint remain unraised and are listed in `calming-report.json`. The native snapshot views `Alnwickhill markings` and `Alnwickhill hump` cover the verge and the approach.
- Each 150 m pilot uses a 5 m grid with edges subdivided at 2.5 m. Beyond the pilots the [city pass](../cities/edinburgh/pipeline/street_city.py) simplifies outlines by 8 cm and uses a 25 m grid with 8 m subdivisions. These are limits on mesh density. They do not express measured accuracy. Existing bridge, tunnel and castle walking levels take precedence. The four modelled underpasses use the arch geometry inside their cutouts. A 3 m transition at each join reduces abrupt changes where the coarse street mesh approaches a bridge deck. A rendered ground surface can still need review under a bridge or near a retaining wall.
- All 77 steps across the three test flights at Fleshmarket Close use mapped counts. At Gordon Terrace, the compiler fits nine treads to the steepest part of the route between the two carriageways. The city report records 368 inconsistent stair dimensions, 48 unusable footprints and one missing endpoint height. It also flags 53 skipped triangles, six edges and 18 fixture observations without usable heights. The wider pass can record a feature in more than one cell.
- The City of Edinburgh Council **Lighting columns** layer supplies the lamp IDs and reference coordinates. Coincident observations share one fitting. Clear off-path positions stay in place. The fitter limits shifts to 5.5 m for a lamp and 4 m for a litter bin. It checks neighbouring surfaces, bridge decks and the council coordinates again after fitting.
- With open ground behind the pavement, a roadside column goes at the back. A building or mapped masonry wall within 45 cm of the back edge switches the post to the road side. The base centre stays at least 42 cm from traffic, with a metre of clear pavement behind the collar. The fitter can move along the same continuous pavement to find space. It distinguishes walls from hedges and fences using the original OSM barrier tags. The final clearance probes use 37 cm for these kerbside posts and 80 cm for other lamp bases. Detached paths use the nearer margin.
- A narrow pavement can receive a wall bracket where a tall external building face backs an adopted pavement and the projecting arm is clear. This is an inference about a street-facing wall. The council records identify posts and do not establish bracket locations or wall ownership. Low walls do not support a bracket. Both viewers use the same lamp head, mounting plate and brace, with no ground obstruction beneath a bracket. Unfit sites remain in the report. In `fixture-report.json` each placement gives the ID, kind, name, council or mapped coordinates, fitted coordinates and placement type. A null fit means the site was omitted. The native `--snapshot` views `William Street bracket` and `India Place column` illustrate the two treatments.
- Walking allows 18 cm around solid parts and compares the supporting level. Estimated shelter walls remain passable. The traffic layer lists 778 signal observations. Of the 224 with an explicit type, 178 are labelled simply “signal”. The viewer shows the recorded direction where available. Forward and backward refer to the mapped road's direction. Search **Traffic signals** for **pedestrian crossing**. The E and N values are British National Grid metres rounded for display. The map shows 668 illustrative signal posts, including 22 with pedestrian controls. The remaining 110 observations have map markers only. A junction node alone cannot locate an individual signal head or post. Road signals face the estimated left-hand approach and run an illustrative 40-second cycle. They do not report live traffic conditions. Lamp columns use surveyed pavement edges or mapped footpath widths where available. The street pack exports the matching lamp heads and building visibility masks for the browser. The stage check compares these against a fresh native export.
- The [power pass](../cities/edinburgh/pipeline/street_stream.py) fits 269 towers and 1,668 poles to the terrain. The detail pass suppresses 167 likely duplicate canopy models at least 20 m tall within 5 m of a tower. There are 1,698 drawn spans between consecutive mapped supports. Orientation, cross-arms, height and cable sag are illustrative. A centreline test checks the lowest wire against terrain at intervals of up to 2 m. The report lists rejected spans. Some source ways extend outside the map. There has been no independent OS line reconciliation or electrical clearance survey. The model is unsuitable for engineering or accessibility decisions.

## Reproduce an edition

Use the root launcher for the installed map. To inspect the matching local web build, run `npm run dev`. The sample below prepares a fresh edition.

The release database includes the compiled streets. To compile streets again, keep the unsplit survey in `data/edinburgh/prepared/street-base/public/`. Use the original base inputs from before street compilation, including the web credits, previews and lamps. Compiling on top of an existing street edition would duplicate the fixtures. When `public/` still contains the unsplit survey the compiler uses it directly.

Start with a working local map, the cached Phase 5 and vector inputs, the Python environment described in [reconstruction](reconstruction.md), a prepared relief cache, Node and the offline Rust toolchain. Run from the checkout root. Use a fresh name for each snapshot and output. The fetch step contacts the council and NaPTAN. Refresh the pinned survey, adopted roads, bays and OSM inputs through the usual city data process before compiling a new release. Use a new snapshot name and a current local GTFS archive each time. Review the resulting catalogue against the previous edition for missing layers, significant count changes and expired departures.

```sh
npm run streets -- fetch december
export CITY_PUBLIC_INPUTS=build/staging/inputs/december
npm run streets -- stage december
npm run streets -- pack december
npm run streets -- check december
npm run streets -- web december
```

To test a local timetable, append the path to a Scottish BODS GTFS ZIP to the **stage** command. The parser reads calendar exceptions and pickup restrictions, and keeps trips whose times exceed 24 hours on their original service day. Times are converted from local noon minus 12 hours. The raw archive, complete attribute tables and build reports stay outside public assets.

Run `npm run streets -- bundle december` to update the single **Edinmap.app** launcher after the checks. The installer clones the map into the app, prepares matching lighting on capable Macs, signs the bundle and verifies the embedded edition before switching. The previous bundle moves to `backups/retired-builds/` with a non-launchable extension. Quit and reopen Edinmap after installing a new edition. Local `npm run dev` checks the corresponding web stage against the installed revision. Keep the installed web stage for local development. Production web builds use the release inputs under `public/` so provisional timetables stay local.

After verifying the installation, the matching desktop staging copy can be retired. The **mac**, **walk** and **check** actions then use the installed pack for that stage. The **pack** and **bundle** actions always use a separate staging destination. A source verification failure after changing geometry or survey records means the installed pack needs rebuilding before it can pass the updated checks.

The two viewers share one set of triangles and solid footprints. The tree check combines fitted street faces, adopted outlines, painted roads and cycle lanes across neighbouring cells. It allows for trunk width, the 30 cm collision margin and coordinate rounding. Canopies may overhang a road. Suppressed trees retain their survey records and lose both their visible geometry and their collision footprints. See `tree-clearance.json` and `tree-edge-conflicts.json` in the stage. Run `node tools/fixture-edges.ts build/staging/web/NAME --audit` to recheck every tile against the viewer's surfaces without modifying the stage. The native replay `--check-map DIRECTORY howden` drives past the two former obstructions on Howden Hall Drive.

Walking uses a 192 m wide detail texture on Mac and up to 192 m on the web. The texture grid stays aligned to world coordinates as the camera moves. The web worker loads 125 m sections near the camera. It checks each section against the hash in its owning cell. The desktop builder joins all sections in each cell. Public datasets have independent checksums. Four datasets load for the overview symbols. Other datasets load when selected. The web manifest digest becomes the desktop revision. The pack check rejects mismatched editions, incomplete calendars and unexpected files.

Run `Edinmap.app/Contents/MacOS/Edinmap --check-map build/staging/streets-review infrastructure` with a fresh output directory to capture all four shortcuts and the Layers panel from the installed app. Run the offline suite with the matching paths to check the build.

```sh
CITY_STREET_STAGE=build/staging/web/december CITY_PACK=build/staging/desktop/december \
  CITY_STREET_TEST=1 CITY_PREVIEW=december npm run ci:offline -- full
```

The [cross-section check](../tools/street-audit.ts) saves `profiles.svg`, `evidence.json` and a `catalogue.csv` listing each layer, count, source, snapshot date, usage terms and checksum beside the staged public directory. Read these with `street-report.json`, `city-street-report.json`, `power-report.json`, `detail-report.json` and `stop-report.json`. Compare the areas with a recent independent observation before promotion.

## Preview checks

The Mac viewer checks the five return walks plus a separate return walk through the Merchant Street arch. The replay includes 7,525 web samples plus 26 strides. Maximum height disagreement was 2.7 mm and maximum pace factor disagreement was 0.0006. These measure agreement between viewers. The terrain comparison checked 7,622 grid samples and 1,018 voids. The five cross-sections had no missing samples.

| Chrome route | Original city assets | With sections | Change | Median cold display | 95th percentile frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Princes Street | 2,216,682 B | 2,362,775 B | +6.6% | 2.64 → 2.79 s | 16.8 → 16.8 ms |
| Leith Walk | 2,439,117 B | 2,593,688 B | +6.3% | 2.15 → 2.38 s | 16.7 → 16.8 ms |
| Fleshmarket Close | 2,044,254 B | 2,204,942 B | +7.9% | 2.13 → 2.68 s | 16.7 → 16.8 ms |

Each column reports the median of three local Chrome trials with the offline test fixtures before the tram and council detail expansion. Bytes count distinct city binary, mesh and data files requested on the walk. Page assets and external services are excluded. Fleshmarket Close took longer to load despite meeting the transfer and frame thresholds. Dense overlays and long walks need further profiling.

### Check bridge approaches across the map

Run the survey after preparing the complete street feature cache and tracks. The fitter follows the lower way and searches both sides for supported ground up to 65 m away. It can join the grades across parallel decks and split a curved corridor into shorter overlapping sections. Generic road, pavement and terrain repairs share these sections. Bespoke arches and station ramps keep their own height rules.

```sh
mkdir -p build/checks/bridges
.city-cache/venv/bin/python cities/edinburgh/pipeline/underpasses.py build/checks/bridges/levels.csv --check
node tools/check-crossings.ts build/staging/desktop/NAME build/checks/bridges/levels.routes.json build/checks/bridges/NAME
```

Replace `NAME` with the stage. To regenerate the survey, omit `--check`, then run `cities/edinburgh/pipeline/access.py` with the same Python environment before packing. Passage inference joins split ways at building entrances on lower routes.

The CSV covers all mapped intersections. The screen uses the packed street surface or bilinear terrain at one-metre intervals up to 20 m on either side. It writes replay paths for steps above 0.5 m with at least 5 m of approach on both sides and a crossing more than 1 m from the end of the upper way. Lower railway lines are included in the inventory and excluded from walking probes. Inspect partial coverage near the map edge separately.

Replay a flagged path with `build/desktop/target/release/edinmap build/staging/desktop/NAME --walk-route build/checks/bridges/NAME/INDEX.json`. For comparisons run the same JSON on both packs. Check both directions and the upper deck. Count records separately from bridges, as divided roads and parallel tracks can share a structure. Stairs, trees, entrances, and a start directly above another route can affect a walk. Dedicated bridge geometry takes precedence over the underlying raster.

Run `node tools/walk-crossings.ts build/staging/desktop/NAME build/checks/bridges/NAME` to walk each flagged lower route out and back in a single continuous native simulation. Append a baseline report directory from the same survey to include previously flagged approaches even after their height changes are resolved. The command records the starting end in `walks.csv`, saves route files and logs under `walks/`, and fails if neither starting end completes a round trip.

### Check bridge surfaces and markings

Run `CITY_STREET_STAGE=build/staging/web/NAME node tools/check-bridge-paint.ts` for the staged street edition. The check decodes every cell, applies the same custom bridge replacements as the viewers, then inspects ordinary deck meshes for ground texture sampling. It also probes the ground plan at three points per section for parallel road strokes. The JSON lists unmatched strips for review. Wide unmatched decks, invalid geometry and repeated road strokes fail the check.

Both viewers split the survey paths before painting the ground. Raised surfaces carry their own material and lane markings. Where two nearby carriageways follow the same grade, the shoulders meet across the narrow gap. Adjoining footways move the guardrail to the outer edge. The inferred rails are visual details. Surveyed parapets retain their own material and collision geometry. Regenerate the proposed-way exclusion list with the span survey in `cities/edinburgh/pipeline/spans.py`.

Compare the Biggar Road oblique, deck and lower views in `tests/underpasses.spec.ts`. Check that the lower median continues between the two bypass carriageways and that road markings follow only their own level. Inspect Gogar for broad junction polygons and Murrayburn for the position of the rail relative to the pavement.

### Check ground contact across the map

The street check runs `tools/check-grounding.ts` after the height check. It reads the packed half-metre ground, including neighbouring cells and fitted cuttings. It compares the resulting adjustments with `cities/edinburgh/survey/grounding.json`, checks each cell's grounding digest and compares the shared footway heights with native deck records. The native walking checks include both directions on the Calton courtyard and West Approach Road stairs.

After changing terrain or survey inputs, generate the sparse adjustments from a matching, height-checked pack. Use a fresh build for the result.

```sh
CITY_STREET_STAGE=build/staging/web/NAME node tools/check-grounding.ts build/staging/desktop/NAME --write
```

The survey records decimetres. It samples along boundaries at intervals of at most 60 cm and moves a façade baseline only when the middle half of a face has a consistent lower grade. A supported upper level and a dedicated retaining structure take precedence. The model infers the placement of piers at raised ends and bends, excluding mapped traffic corridors. Rails and piers are visual details. The stair slab supplies continuous walking contact beneath the visible treads. For visual checks use the native review views `Calton courtyard`, `Calton walkway` and `Cutting fence`.
