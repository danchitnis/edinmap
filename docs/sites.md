# Courtyard passages and landmark studies

## Rebuild the access survey

Use the same Edinburgh outline, Scottish OSM extract and base edition as the map. Run from the project root after rebuilding the base tiles.

```sh
mkdir -p build/checks/access
.city-cache/venv/bin/python cities/edinburgh/pipeline/access.py --report build/checks/access/passages.csv
node --test tests/courtyards.test.ts
```

The generator writes [access.json](../cities/edinburgh/survey/access.json). Use `--output` for a separate comparison. The optional CSV lists candidate way IDs, host buildings, cells and OS grid coordinates at the building centroid. Review these before accepting inferred openings on a new edition. A way can cross multiple buildings and several ways can form a single opening.

- Mapped building passages take precedence. For untagged ways require a short, direct ground-level crossing through the interior with open ground beyond both edges. Reject indoor, elevated and underground alternatives and paths ending at a door. The six bespoke Royal Mile closes keep their existing shells.
- Missing widths default to 2.4 m on paths and 3.8 m on service roads. Missing overhead clearance defaults to 3.05 m and 3.6 m respectively. Use available physical limits, terrain samples and the roof to constrain the opening. A bend or an obstacle can still stop the car. Physical access in the simulation says nothing about real driving permission.
- [Access geometry](../cities/edinburgh/access.ts) uses local decimetres. The per-cell record contains the original barrier count, signed barrier runs and openings keyed by footprint index and building ID. Each opening has a clipped ring, entrance edge indices, ceiling elevation and an arch flag. The same rings and ceilings go to both collision systems. Positive barrier heights represent ironwork and negative ones represent hedges. Unclassified barriers retain the base material.
- The current scan produced 998 cutouts in 924 footprints from 1,054 tagged and 51 inferred intersections. Another 1,684 unconfirmed intersections and one enclosed piece did not justify new openings. These are counts of geometry and candidates, not a count of unique named closes.

After rebuilding the web stage and desktop pack, run `npm run streets -- check NAME`. The replay includes both directions of Raeburn Mews, a Stockbridge footway and Mount Grange. The web sampler checks the centre and sides of the vehicle. The native controller drives the routes, then walks each round trip. See [street builds](streets.md) for the full sequence.

## Architecture references

[Exterior models](../cities/edinburgh/survey/architecture.ts) use the mapped footprints. Heights, roof profiles, façade divisions, mouldings and graphics are visual estimates. The models use original geometry without photographic textures from these references.

| Site                             | Reference and features to compare                                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| National Museum of Scotland      | [Museum architecture trail](https://www.nms.ac.uk/national-museum-of-scotland/see-and-do/tours-and-trails/architecture-trail) and [Chambers Street tower](https://www.capitalcollections.org.uk/view-item?i=11151) for the glazed galleries, round tower and material change                                                                       |
| The Scotsman Hotel               | [Historic Environment Scotland listing](https://portal.historicenvironment.scot/apex/f?p=1505%3A300%3A%3A%3A%3A%3AVIEWTYPE%2CVIEWREF%3Adesignation%2CLB30143) for the former newspaper offices, roofscape and approaches at different levels                                                                                                       |
| Ashworth                         | [North wing](https://www.geograph.org.uk/photo/7727493), [listing](https://portal.historicenvironment.scot/designation/LB44230) and supplied entrance photos. Check the corner arch, date, Zoology lintel, flanking pairs of lights and curved ramps.                                                                                              |
| King's Buildings gate            | Supplied daytime and night photographs and the [pedestrian entrance](https://www.geograph.org.uk/photo/7727495). Check the inscribed ramp wall and two returns with stone seals.                                                                                                                                                                   |
| Older Engineering complex        | [Engineering yard](https://www.geograph.org.uk/photo/7911181), [Sanderson](https://www.geograph.org.uk/photo/7798071) and stop 16 of the campus tour. Check the recessed window, timber doors, globe lamps and centre rail. The rear tower follows the high point in the surface grid.                                                             |
| Murray Library                   | [South elevation](https://www.geograph.org.uk/photo/7435714), stop 9 of the tour and the supplied corner photograph. Look for four floors, cedar boarding, a recessed reading terrace, external shading and the adjacent energy centre flues.                                                                                                      |
| Engineering Forum                | [Architect’s project](https://www.bdp.com/uk/projects/school-of-engineering-university-of-edinburgh), [University project](https://estates.ed.ac.uk/campus-development/kings-buildings/current-projects/engineering) and [construction view](https://www.geograph.org.uk/photo/7911637). The five-storey model replaces the earlier survey height. |
| Scottish Microelectronics Centre | Supplied SMC photograph and [centre overview](https://www.smc.eng.ed.ac.uk/about-smc). Check the long low wing with groups of four windows, plaque, overhanging roof, taller south block and glazed stairwell.                                                                                                                                     |

Use the fixed cameras in [Mac inspection](../apps/desktop/src/inspect.rs) and [browser checks](../tests/courtyards.spec.ts) to compare both ends of each passage, each site and the forecourt stone at walking height.

## King's Buildings

The [University campus tour](https://science-engineering.ed.ac.uk/sites/default/files/2024-05/KB%20Online%20Tour.pdf) locates Ashworth at the main entrance, the library beside the Nucleus and Sanderson towards Mayfield Road. The four [Blender models](../tools/kings.py) use the mapped ground plans and the Scottish Phase 5 surface grid. The gate walls follow three linear features on that grid. The current ramp layout follows the later entrance photograph. Changes to the height field below the steps affect reconstructed walking surfaces only.

These exterior studies simplify the animal carvings, heraldry, lettering and minor roof plant. The opaque glass material stands in for interior views. The photographs inform geometry and do not ship in the game. See the [Blender build](landmark-audit.md) and [fourteen camera positions](../tests/kings.spec.ts).

The supplied aerial and ground photographs of Nucleus informed the chamfered six-bay frontage, bronze fins, full-height windows, raised teaching wings, colonnade, glazed recess, terrace and two rooftop solar arrays. Heights and plant layouts are approximate. See [the Blender inventory](landmark-audit.md).

## Boundary coverage

Run `cities/edinburgh/pipeline/access.py` with the pinned OSM and height inputs. The boundary table maps every segment of each base tile to a signed height and material. In 200-decimetre bands, −2 and −1 indicate inferred and mapped hedges, 0 metal, 1 garden timber, 2 specified wood, 3 protected or default stonework, 4 brick, 5 concrete, 6 specified stone and 7 masonry with planting. The absolute remainder is the height in decimetres.

A mapped hedge or a recognised construction material takes priority. A low, untyped garden boundary within 23 m of housing defaults to palings. Five cross sections sample the difference between the surface and ground models across the unclassified edges. A broad, uneven strip 0.58–2.65 m tall on at least four sections, with a clear shoulder and no tall return, suggests planting. A protected wall or a median ground step above 56 cm retains masonry below the hedge. The photographs of Bellenden, Prestonfield and Greenend Gardens show examples of the different treatments. The survey classifies likely cover without confirming every individual property. [Regression tests](../tests/underpasses.test.ts) scan every tile for missing assignments.

## Grade separation

Run `cities/edinburgh/pipeline/underpasses.py report.csv` against the prepared street and rail survey. The report records the disposition of each crossing, including oblique intersections, shared junctions, missing survey coverage and steep approaches. Only qualifying fits and the independently modelled Market Street terrace change the street and terrain heights. These counts refer to intersecting ways, so multiple tracks or paths at a bridge can produce several entries. The exported [profiles](../cities/edinburgh/survey/underpasses.json) feed both renderers. The Waverley ramps descend from the bridge footway to the station entrances. The indoor station circulation is outside the exterior model.
