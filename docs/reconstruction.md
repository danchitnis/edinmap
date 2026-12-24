# Edinburgh reconstruction results

The updated [city layer](city.md) covers the same 375 km². The source data was available by self-service download for £0. The build uses the Scottish Phase 5 surface, terrain and point products, the dated Scotland OpenStreetMap extract, Edinburgh Council records and the existing canopy layer. See the [inventory](../public/city/v1/sources.json) and [attribution](../public/city/credits.txt). The code and the derived database have different licences. The database remains under ODbL 1.0.

## What changed

Of 177,924 building polygons, 53,086 selected a 50 cm grid fit and 12,412 selected a laser point fit. Another 154 used multiple parts and 40 used mapped roof dimensions. The rest kept the previous roof or a custom landmark. The single-profile replacements include 7,084 hips, 32,784 gables and 25,670 flat roofs. Four churches also have a compact raised section supported by both survey products.

The renderer uses 8,748 mapped entrance positions, 39,010 storey counts and 1,464 mapped colours or materials. These counts describe available records. For example, a doorway near a passage may be omitted to keep the opening clear. Council lines and crossing strokes are clipped to cells with a margin. The [coverage counts](../public/city/v1/coverage.json) describe stored segments and can include both sides of a boundary.

## Survey consistency

For eligible roofs the fitter sets aside every fifth sample. For footprints with 60 or more usable target samples, alternating samples from this subset select the model and check the result separately. The target is the point cloud when dense enough and the native grid otherwise. The numbers below summarise each polygon’s median absolute vertical difference to its check samples. Both products come from one survey. The previous height estimate can also include information from these samples. These results measure consistency with that survey, not accuracy against an independent ground truth.

| Area | Polygons | Grid fits | Point fits | Checked | Median before → after (m) | 90th percentile before → after (m) | Worse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Liberton | 2,742 | 664 | 178 | 1,735 | 0.642 → 0.555 | 1.076 → 1.052 | 33 |
| Old Town | 1,625 | 309 | 80 | 1,427 | 1.032 → 0.922 | 2.989 → 2.884 | 7 |
| New Town | 5,202 | 1,239 | 330 | 4,394 | 0.837 → 0.720 | 1.970 → 1.871 | 45 |
| Leith | 1,922 | 638 | 154 | 1,713 | 0.808 → 0.489 | 1.523 → 1.409 | 19 |
| Morningside | 4,533 | 1,269 | 287 | 2,360 | 0.702 → 0.560 | 1.212 → 1.138 | 28 |
| **Whole map** | **177,924** | **53,086** | **12,412** | **130,186** | **0.656 → 0.511** | **1.146 → 1.099** | **2,652** |

The pilot windows can overlap. The citywide figure counts each owner once. It includes 81,241 checked polygons where the original profile won. Parts, towers as separate features, mapped fallbacks and custom models are outside the roof comparison. In the point-selected subset the median fell from 0.551 m to 0.143 m. This subset was selected for having a good fit.

A separate check against numeric OpenStreetMap heights gives median absolute differences of 0.7 m for 129 small residential polygons, 2.8 m for 64 tenements, 5.6 m for 38 larger or commercial buildings and 7.0 m for 15 religious buildings. It excludes landmarks and split polygons. Those sparse reference tags do not demonstrate a general improvement in absolute heights. Narrow spires, complex rooflines, vegetation and construction since the survey remain sources of error.

## Walking and downloads

The [pilot test](../tests/pilot.spec.ts) opens a fresh local Chrome page for each run. It captures the same aerial and street views, walks forward and back for four seconds and records frame times. Times below are medians of three runs per area per version. Cell bytes count unique compressed binary responses, excluding live imagery, landmark meshes and client code. Cold time measures navigation through layer selection until the status clears. It includes network variance.

| Area | Cell bytes before → after | Cold time before → after (s) | 95th percentile frame before → after (ms) |
| --- | ---: | ---: | ---: |
| Liberton | 575,762 → 587,830 | 5.51 → 4.01 | 16.7 → 16.7 |
| Old Town | 560,009 → 584,553 | 6.03 → 4.01 | 16.7 → 16.7 |
| New Town | 456,121 → 472,354 | 5.01 → 3.51 | 16.7 → 16.7 |
| Leith | 364,856 → 377,136 | 3.53 → 2.51 | 16.7 → 16.7 |
| Morningside | 746,404 → 764,517 | 4.02 → 3.52 | 16.8 → 16.7 |

Two additional one-minute desktop walks both had a median of 59.9 fps, a 95th percentile frame time of 16.7 ms and no frame over 100 ms.

The largest transfer increase was 4.4% in Old Town. No route crossed the 15% transfer or 10% frame-time review thresholds. The largest sampled page JavaScript heap in the final runs was 26.4 MiB. Sampling after load, landing and walking excludes workers, GPU allocations and short peaks. No physical phone was tested.

All 25 final pilot cells matched the full output. A complete build from cached sources and a second refinement of the archived base cells with regenerated landmarks produced byte-identical geometry assets. The original ground cover, collision data and custom meshes matched. The largest detailed cell used 35,881,536 bytes of vertex buffers.

## Repeating the analysis

After generation, the local reports are in the stage folder or under `build/staging/web` for an installed build. From a stage directory, use `CITY_CACHE="$PWD/../../../../data/edinburgh/inputs" ../../../../.city-cache/venv/bin/python ../../../../cities/edinburgh/pipeline/report.py` with the default virtual environment. Each row of `fits.jsonl` starts with cell, local index, OSM area ID and decision. Scored rows continue with original, grid, point and selected losses, point and grid counts, then the two check errors where available. A null candidate loss indicates no admissible fit. The reasons for retaining simple geometry include sparse, narrow, oversized or invalid footprints. The live app uses only the compact cell records.
