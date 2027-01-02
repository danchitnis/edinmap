# Blender detail for Edinburgh

Both viewers use the same offline Blender assets. The web build starts on Balanced for touch devices with a coarse primary pointer. Other browsers and the Mac viewer start on Ultra. Existing settings are preserved. Materials apply to the 3D city, walking and flight. Terrain analysis and satellite views keep their own colours.

| Profile | Web materials | Compressed material transfer | Mac materials |
| --- | --- | --- | --- |
| Performance | Procedural | None | Procedural |
| Balanced | 256 × 256 | 5.88 MB | 512 × 512 |
| Ultra | 256 × 256 | 5.88 MB | 512 × 512 |
| Cinematic | 512 × 512 | 17.67 MB above Ultra | 512 × 512 |
| High | 512 × 512 | Same as Cinematic | Web only |

In Custom, Materials 2 selects Ultra detail and Materials 3 selects Cinematic detail. Leaf clusters also require Foliage 2 or higher. Close surface detail fades by 72 m on Balanced and Ultra and 120 m on Cinematic. Foliage returns to the underlying tree mesh by 117 m and 165 m respectively. On the web, automatic adjustments preserve enabled Blender landmarks and leaf clusters in nearby cells. Cinematic and High hold fixed quality.

## Build and restore

The [web release restore](city.md#restore-a-published-release) reads the three runtime files in the archive's `blender/` folder alongside `v1/` and saves them under `data/edinburgh/blender/`. The [desktop archive](desktop.md#install-from-matching-source-and-data) extracts its copy into `build/desktop/blender/`. The Mac installer prefers the shared data folder, then the desktop archive, then the pair embedded in the previous app. It signs the app after copying the files. Blender is only needed to regenerate them.

A live website serves compressed WebGPU assets. Use an extracted release for the original files. Older archives and source checkouts without the bakes use procedural graphics. Keep the original files outside the public directory and Git. The release script checks the runtime files against [blender.json](../cities/edinburgh/pipeline/blender.json).

The separate `blender-sources.zip` holds the six original city projects, [`cityLandmarks.blend`](landmark-audit.md), [`Nucleus.blend`](landmark-audit.md#kings-buildings), `Forth.blend`, `Cyclist.blend`, `Motorbike.blend` and credits. Extract all eleven .blend files into `data/edinburgh/blender/`. The web and Mac viewers use the exported models. Git tracks their generators, text meshes and reviewed scene hashes. The editable files stay in the artist archive.

### Regenerate

Run each script in its own background Blender process with a fresh output directory. The current files were built with Blender 5.3.1 and Cycles. Replace `blender` with the path to the executable if needed.

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/bake-city.py -- build/artwork
blender --background --factory-startup --python-exit-code 1 --python tools/bake-landmarks.py -- build/artwork
node tools/facades.ts build/shells.bin
blender --background --factory-startup --python-exit-code 1 --python tools/bake-facades.py -- build/artwork build/shells.bin
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender-sources.py -- build/artwork build/editable
shasum -a 256 build/artwork/*.bin build/editable/*.blend
```

For travel models, generate the three scenes using [the car](../modes/car/model.py), [cyclist](../tools/cyclist/model.py) and [motorbike](../tools/motorbike/model.py) scripts. Collect the three reviewed scenes in a fresh folder and run the final Blender command above with that folder, a new output directory and `--vehicles` after the two paths. Keep the matching JSON exports in Git. Check that saved render and file browser paths contain no workstation details before updating the reviewed hashes.

Review the foliage and joinery sheets, landmark inventory, fitted walls and roof colours. The shells input and editable directory must be new paths. The final step loads each scene without the workstation layout, resets output paths and verifies the object inventory after reopening. Cycles versions and devices can produce different bytes. After review, update `blender.json` and [blender-sources.json](../cities/edinburgh/pipeline/blender-sources.json) and copy the runtime binaries and cleaned scenes into `data/edinburgh/blender/`. To build just the optional archive, run `node tools/blender-sources.ts build/blender-sources.zip`.

In `facades.blend`, each occupied cell is a mesh. The face attributes `Part` and `Surface` identify the footprint and finish. The `Paint` corner colours drive the material, `Bays` holds wall coordinates and the object property `frontages` holds the fitted layout. Repaint a whole principal wall or roof group. Export reads the first matching face per part and finish. To export edits, run `blender --background build/editable/facades.blend --python-exit-code 1 --python tools/bake-facades.py -- build/repaint`. Geometry changes require rebuilding the source map. Web rendering keeps the map's collision and shape data. The Mac pack compiles its own district finishes from the same survey.

### Asset formats

- `materials.bin` holds an EMT5 header, 28 RGBA8 layers with mipmaps down to one pixel, and six KIT1 profiles. Materials cover walls, roofs, glass, interiors, weathering, vegetation, roads, paths, rails, rock and water. The profiles form cornices, gutters, coping, bands, sills and pipes. Only complete compatible wall rectangles receive trim. The base geometry controls collision.
- `landmarks.bin` holds an ELM1 header, the source city revision, and 22 site meshes grouped by owner cell. The web build checks the city geometry digest independently of public transport overlays. The Mac loader accepts the original revision and the reviewed public edition with identical geometry. Recheck the footprints and anchors when revising the city.
- `facades.bin` holds an EFA1 header and per-cell arrays of finishes, rows, bays and entrance details. All web profiles share these layouts. Only matching city geometry can load them. Fifteen compressed groups total 1.40 MB for the city and load by location.
- The browser downloads the smaller mip levels first, then the extra resolution for Cinematic and High. It verifies each compressed file before use. Landmark downloads follow nearby tiles. Switching to Performance frees the extra GPU allocations. On Mac the material array stays resident when profiles change.

## Trees and buildings

The façade export covers 135,792 building parts across 688 cells. The [district rules](districts.md) classified 1,344 finishes as mapped, 19 as directly observed, 22,454 as supported by local evidence, 1,341 as inferred from nearby mapped finishes and 110,634 as estimates. These counts refer to the principal finish. They say nothing about the certainty of an individual door.

The [opening register](../cities/edinburgh/survey/openings.json) records a reading or an uncertain result for each of the 1,190 façade photographs. In the web export, 19 parts have direct window evidence and 12,894 use a local estimate. Eight parts have direct door or shutter evidence and 297 use a local door estimate. Other parts retain mapped or procedural details. The [matching rules and coverage check](districts.md#window-and-door-evidence) distinguish visual estimates from identified entrances. The desktop pack uses its own geometry and material encoding.

At The Shore, three mapped houseboats have their own silhouettes. The [Ocean Mist hotel](https://www.oceanmistleith.com/) at 14 Shore uses [exterior photographs](https://uk.hotels.com/ho2683501504/ocean-mist-leith-edinburgh-united-kingdom/) for the hull, white upper decks and mast. Cabins, port spacing and rail details are approximations. Tangible and La Belle Esperance use simpler shapes derived from the mapped outlines. [Gangway corrections](../cities/edinburgh/survey/shore.ts) join the estimated decks to the quay where the elevation samples intersect upper structures. These procedural models are separate from the Blender landmark library.

Lower branches and the spread of mature crowns vary by location. Foliage planes stay square in world space even when the tree has a narrow or elongated crown. Shadow geometry is simpler than the close foliage and can differ at the edges.

The [Middle Meadow Walk photograph](https://www.geograph.org.uk/photo/5812330) and [council landscape assessment, page 67](https://www.edinburgh.gov.uk/downloads/file/39293/landscape-character-assessment#page=67) informed the mature avenue and smaller spreading trees. The [Gardens tree guide](https://www.edinburghoutdoors.org.uk/trees-story/trees-princes-street-gardens) and [Ross Fountain view](https://www.geograph.org.uk/photo/6232939) informed the lower hillside crowns. These are area-based shapes. Individual trees have no new species assignments.

### Landmark coverage

The pack adds detail to all 20 named landmark meshes. It also gives two ordinary building footprints dedicated models. The artist estimates include sizes, ornament, clock faces with fixed hands and roof profiles. The models use the existing ground and building shells, so some generic walls and windows remain. They do not change navigation, collision, the web catalogue or baked horizon geometry. The reference photos are not included.

- [Edinburgh Futures Institute](https://www.scottishdesignawards.com/the-scoop/building-study-edinburgh-futures-institute/) on Lauriston Place gets a clock tower, a raised entrance, paired turrets and conical roofs on the old infirmary wards. [Surgeons’ Hall](https://www.edinburgharchitecture.co.uk/surgeons-hall-edinburgh) gets steps, fluted Ionic columns, scroll capitals, cornices and a pediment.
- [McEwan Hall](https://www.uoecollection.com/conferences-events/venue-hubs/old-town-campus/mcewan-hall/) gets a curved stone arcade with fanlights, towers and dome ribs. [Old College](https://commons.wikimedia.org/wiki/File%3AOld_College%2C_South_Bridge_-_geograph.org.uk_-_3061221.jpg) gets a detailed portico, entrance grille, balustrade and gilded torchbearer.
- Edinburgh Castle and its Gatehouse have new oriel trim, chimney pots, arch stones and lamps. St Giles, St Mary’s, the Hub and Scott Monument have new details on the belfries, spires and pinnacles.
- The Royal Scottish Academy and Scottish National Gallery have new roof glazing and cornice details. The National Monument and Dugald Stewart Monument have fluted columns. The City Observatory, Nelson Monument, Balmoral and Usher Hall have dome, tower or clock details.
- Holyroodhouse has new entrance and turret details. Parliament has timber ribs and mullions. Waverley has pitched glass ridges and ironwork. Murrayfield has trusses and floodlight banks.

## Verification

Run `npm test` and `npm run test:e2e -- tests/gpu.spec.ts tests/lighting.spec.ts` with the assets installed. The tests cover the material mip chains, landmark triangle counts, profile changes, device recovery and lighting. To check the full native grid, run the following from the checkout root.

```sh
EDINMAP_TEST_CITY="$PWD/build/desktop/edinburgh" tools/cargo.sh test --release --locked --offline check_city_coverage -- --ignored
```

The Edinburgh edition has 960 tiles, including open water. The native scan fitted trim on 688 tiles. The browser fits the same profiles to its own streamed walls, so placement counts can differ.
