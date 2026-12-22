# Royal Mile desktop pilot

Start at **Holyrood** under **Escape → Jump to a view**. Follow Abbey Strand and Canongate uphill to High Street, Lawnmarket and Castlehill. Cross the esplanade to the drawbridge. The [route](../cities/edinburgh/mile/route.json) starts just outside the palace gate and ends at the castle entrance. It uses the mapped street centreline with the roundabout, esplanade and drawbridge approaches simplified for walking. The line is a simulation test and does not give pedestrian directions.

## What the building detail represents

This is a guided reconstruction. Six street-level photographs informed seven manually identified walls. The [survey](../cities/edinburgh/mile/survey.json) links each observation to a footprint ID, edge, author, source, licence and reference file digest. The two Abbey Strand frontages share a photograph. Window centres are manually estimated fractions of each wall. They are approximate, especially in oblique views. LiDAR and outlines supply the building envelope. No continuous street panorama, photographic texture or trained model is required.

| View | Observations to inspect | Estimated details |
| --- | --- | --- |
| Holyrood | Three gables on Abbey Strand and adjoining pale upper floors | Dormer profiles and shop windows |
| Canongate | Museum of Edinburgh’s light upper storey, Tolbooth Tavern window pairs and Old Moray House balcony | Heights of storeys, arches, balcony depth and materials |
| John Knox House | Projecting pale wall and grouped openings | Corner geometry, gable and glazing |
| Lawnmarket | Twin arches and upper window spacing at Gladstone’s Land | Recesses and framing. The arches represent the appearance of the front and do not add a walkable interior. |
| Castlehill | Continuity of neighbouring tenements and the castle approach | No direct street photograph matched here |

The first detailed pack has 103 additional street-facing walls. Seven have direct visual references and 96 use nearby estimates. These counts describe selected frontages, not all buildings along the route. The original desktop enhancements include four procedural buildings and one independently fitted castle wall.

## How estimates work

The [shared code](../shared/frontages.ts) projects wall centres onto a route and checks direction and setback. The [Edinburgh rules](../cities/edinburgh/mile/index.ts) filter short, deeply set back and very wide edges, separate landmark models, multipart geometry and unsuitable building classes. Three lines from each candidate towards the street check for intervening footprints. The first eligible edge per building gets detail.

Only directly observed examples of the same building class within 230 metres along the route can influence an estimate. Up to three of the closest examples contribute spacing. Closer observations receive higher weight. Local width, envelope, available storey counts and doors determine the rest. There is no propagation from estimates. Where evidence is insufficient the existing base model remains. Window frames, stone courses and recesses are illustrative. Generic storefronts do not identify businesses. The route and ground collision data are unchanged.

Inspect `city.json` in the desktop data directory. Each `mile` entry records the building, edge, distance in metres from the start, source category, contributing neighbours and number of bays per row. Rebuilds verify the inventory against the current web cells. The city exporter keeps these additions out of the web build.

## Reproduce or extend the pilot

1. Follow the [desktop setup](desktop.md). Full detailed builds include the pilot. Add `--no-mile` for a comparison using the rest of the desktop detail, or `--base` to omit all extra façades.
2. Keep original reference files in an ignored local cache. Use the exact reviewed JPEG bytes named by the survey under `.city-cache/mile/`. A thumbnail and the original may have different hashes. The geometry build reads the reviewed observations only. If the originals are available, `node tools/audit-inputs.ts --mile --castle-photo` checks all source hashes. The ordinary offline suite needs no photographs.
3. For an additional street, survey a separate route, choose representative street-facing photographs with documented permissions, and record only architectural observations. Check the direction of each footprint edge from its first point to its second. Validate an independent view when possible. Separate direct observations, uncertain features and estimates. Retain source notices and exclude image files from the release.
4. Register affected cells, provide an accessible walking route and views, then compare a detailed and a base build. Check that ground openings stay clear, neighbourhood statistics are local and the web manifest is unchanged. Review the output before widening coverage.

Run these checks from the repository root after building the Rust viewer.

```sh
node --test tests/contracts.test.ts tests/mile.test.ts
npm run city:verify -- .review/edinburgh
apps/desktop/target/release/edinmap .review/edinburgh --walk-route cities/edinburgh/mile/route.json
apps/desktop/target/release/edinmap .review/edinburgh --snapshot .review/lawnmarket.ppm Lawnmarket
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
