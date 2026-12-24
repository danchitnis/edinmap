# Royal Mile desktop pilot

Start at **Holyrood** under **Settings → Jump to a view**. Follow Abbey Strand and Canongate uphill to High Street, Lawnmarket and Castlehill. Cross the esplanade to the drawbridge. The [route](../cities/edinburgh/mile/route.json) starts just outside the palace gate and ends at the castle entrance. It uses the mapped street centreline with the roundabout, esplanade and drawbridge approaches simplified for walking. The line is a simulation test and does not give pedestrian directions.

## What the building detail represents

This is a guided reconstruction. Six street-level photographs informed seven manually identified walls. The [survey](../cities/edinburgh/mile/survey.json) links each observation to a footprint ID, edge, author, source, licence and reference file digest. The two Abbey Strand frontages share a photograph. Window centres are manually estimated fractions of each wall. They are approximate, especially in oblique views. LiDAR and outlines supply the building envelope. No continuous street panorama, photographic texture or trained model is required.

| View            | Observations to inspect                                                                            | Estimated details                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Holyrood        | Three gables on Abbey Strand and adjoining pale upper floors                                       | Dormer profiles and shop windows                                                                           |
| Canongate       | Museum of Edinburgh’s light upper storey, Tolbooth Tavern window pairs and Old Moray House balcony | Heights of storeys, arches, balcony depth and materials                                                    |
| John Knox House | Projecting pale wall and grouped openings                                                          | Corner geometry, gable and glazing                                                                         |
| Lawnmarket      | Twin arches and upper window spacing at Gladstone’s Land                                           | Recesses and framing. The arches represent the appearance of the front and do not add a walkable interior. |
| Castlehill      | Continuity of neighbouring tenements and the castle approach                                       | No direct street photograph matched here                                                                   |

The earlier pilot enhanced 103 walls, including 96 estimates. The expanded pilot considers **617 footprint parts** with 615 distinct building IDs across six cells. The 100 m buffer has rounded ends. It includes the entire outline of each of the 92 parts crossing the boundary.

| Exterior outline segments                                 | Count |
| --------------------------------------------------------- | ----: |
| Linked to a street photograph                             |     7 |
| Estimated using nearby examples                           |   733 |
| Left as supplied by the base scene                        | 5,153 |
| All outer edges, including short returns and shared walls | 5,893 |

The 740 selected walls belong to 327 parts with 325 distinct building IDs. Additional city enhancements include four procedural buildings and one independently fitted castle wall. Counts of segments do not measure the percentage of visible frontage or confirm a street survey. The 287 trees use mapped positions. The 24 lamps and nine bollards are illustrative, placed on pavement with clearance checks. Trunks and fixtures participate in ground collisions.

## How estimates work

The [corridor code](../shared/corridor.ts) tests complete rings against the route. For each candidate it looks for a road or path facing the wall, checks visibility through neighbouring footprints and rejects likely shared walls. It can select several sides of a building. The [Edinburgh rules](../cities/edinburgh/mile/index.ts) exclude special models and unsuitable shapes. The building and roof remain visible from every direction, including the sides without extra detail.

Only directly observed examples of the same building class within 230 metres along the route can influence an estimate. Up to three of the closest examples contribute spacing. Closer observations receive higher weight. Local width, envelope, available storey counts and doors determine the rest. There is no propagation from estimates. Where evidence is insufficient the existing base model remains. Window frames, stone courses and recesses are illustrative. Generic storefronts do not identify businesses. The pilot preserves the route and base building footprints.

Inspect `city.json` in the desktop data directory. Each `mile` entry records the cell, footprint part, building ID, edge, distance in metres from the start, source category, contributing neighbours and number of bays per row. Rebuilds verify the inventory against the current web cells. The city exporter keeps these additions out of the web build.

## Independent checks

The optional [second views](../cities/edinburgh/mile/reference.json) have different file hashes from the input survey. Keep these originals in the same ignored cache. Run `node tools/check-views.ts` to reproduce the comparison. It checks each digest, rectifies the annotated quadrilateral, samples a horizontal strip and matches predictions one-to-one within 0.75 m of manually marked centres. The [detector](../shared/window-fit.ts) includes a deterministic classifier fitted to artificial examples. Its parameters and sampling rules are in source control.

Across two rows with eight labelled openings, the manual model matched six with four extras, gradient detection matched seven with one extra, and the classifier matched three with nine extras. Gradient matches averaged 0.19 m error at Huntly House and 0.32 m at John Knox House. The images were matched to these buildings by hand. This small comparison cannot establish automatic building identification, door accuracy or citywide reliability. Both detectors remain review tools. The pack uses the original surveyed observations and carries no photographs or model weights.

## Reproduce or extend the pilot

1. Follow the [desktop setup](desktop.md). Full detailed builds include the pilot and [citywide detail](districts.md). Use `--no-districts` to isolate the pilot, `--no-mile` to omit both layers or `--base` to omit all extra façades.
2. Keep original reference files in an ignored local cache. Use the exact reviewed JPEG bytes named by the survey under `data/edinburgh/inputs/mile/`. A thumbnail and the original may have different hashes. The geometry build reads the reviewed observations only. If the originals are available, `node tools/audit-inputs.ts --mile --castle-photo` checks all source hashes. The ordinary offline suite needs no photographs.
3. For an additional street, survey a separate route, choose representative street-facing photographs with documented permissions, and record only architectural observations. Check the direction of each footprint edge from its first point to its second. Validate an independent view when possible. Separate direct observations, uncertain features and estimates. Retain source notices and exclude image files from the release.
4. Register affected cells, provide an accessible walking route and views, then compare a detailed and a base build. Check that ground openings stay clear, neighbourhood statistics are local and the web manifest is unchanged. Review the output before widening coverage.

Run these checks from the repository root after building the Rust viewer.

```sh
node --test tests/contracts.test.ts tests/mile.test.ts tests/corridor.test.ts
npm run city:verify
build/desktop/target/release/edinmap build/desktop/edinburgh --walk-route cities/edinburgh/mile/route.json
build/desktop/target/release/edinmap build/desktop/edinburgh --snapshot build/checks/lawnmarket.ppm Lawnmarket
```

The walking replay runs the native collision and pace code continuously. A blocked leg stops the test. A pass does not guarantee that every side street, doorway or roof is accurate.

## Data and reference rights

The desktop and web downloads include the machine-readable derived databases, original attribution, source records and [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) notice. Distribute the credits, database archives and matching source instructions together. The software licence covers code. It does not replace data licences. See [data credits](../public/city/credits.txt) and the [source register](../cities/edinburgh/sources.json).

The references listed below are credited street observations under [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/). This pilot describes buildings visible from the street. It contains no source pixels, traced image planes, photo textures or copies of the compositions. Do not assume the same rights analysis applies to an image-based adaptation or to publishing the photographs.

- [Abbey Strand Centre and Abbey Strand west](https://commons.wikimedia.org/wiki/File:Abbey_Strand_buildings_-_geograph.org.uk_-_2619071.jpg) by kim traynor
- [Museum of Edinburgh](https://commons.wikimedia.org/wiki/File:Huntly_House_Museum,_Canongate_-_geograph.org.uk_-_2150895.jpg) by kim traynor
- [Tolbooth Tavern](https://commons.wikimedia.org/wiki/File:Tolbooth_Tavern_-_geograph.org.uk_-_2335545.jpg) by N Chadwick
- [Old Moray House](https://commons.wikimedia.org/wiki/File:Moray_House,_Canongate_-_geograph.org.uk_-_1343565.jpg) by kim traynor
- [John Knox House](https://commons.wikimedia.org/wiki/File:John_Knox_House,_The_Royal_Mile_-_geograph.org.uk_-_2299174.jpg) by N Chadwick
- [Gladstone’s Land](https://commons.wikimedia.org/wiki/File:Gladstone%27s_Land_-_geograph.org.uk_-_977997.jpg) by Steve M

The two independent checks use [Huntly House Museum](https://commons.wikimedia.org/wiki/File:Huntly_House_Museum_-_geograph.org.uk_-_1341300.jpg) by kim traynor and [Edinburgh – John Knox House](https://commons.wikimedia.org/wiki/File:Edinburgh_-_John_Knox_House.jpg) by Roger Wollstadt, both under [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/). These images are used locally for comparison only.
