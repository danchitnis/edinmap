# Blender detail for Edinburgh

Both viewers use the same offline Blender assets. The web and Mac builds start on Ultra for new users. Existing settings are preserved. Materials apply to the 3D city, walking and flight. Terrain analysis and satellite views keep their own colours.

| Profile | Web materials | Additional compressed transfer | Mac materials |
| --- | --- | --- | --- |
| Performance | Procedural | None | Procedural |
| Ultra | 256 × 256 | 5.77 MB | 512 × 512 |
| Cinematic | 512 × 512 | 17.47 MB above Ultra | 512 × 512 |
| High | 512 × 512 | Same as Cinematic | Web only |

In Custom, Materials 2 selects Ultra detail and Materials 3 selects Cinematic detail. Leaf clusters also require Foliage 2 or higher. Close surface detail fades by 72 m on Ultra and 120 m on Cinematic. Foliage returns to the underlying tree mesh by 117 m and 165 m respectively. Automatic graphics can reduce detail during motion.

## Build and restore

The [web release restore](city.md#restore-a-published-release) reads the two files in the archive's `blender/` folder alongside `v1/` and saves them under `data/edinburgh/blender/`. The [desktop archive](desktop.md#install-from-matching-source-and-data) extracts its copy into `build/desktop/blender/`. The Mac installer prefers the shared data folder, then the desktop archive, then the pair embedded in the previous app. It signs the app after copying the files. Blender is only needed to regenerate them.

A live website serves compressed WebGPU assets. Use an extracted release for the original files. Older archives and source checkouts without the bakes use procedural graphics. Keep the original files outside the public directory and Git. The release script checks both against [blender.json](../cities/edinburgh/pipeline/blender.json).

### Regenerate

Run each script in its own background Blender process with a fresh output directory. The current files were built with Blender 5.3.1 and Cycles. Replace `blender` with the path to the executable if needed.

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/bake-city.py -- build/artwork
blender --background --factory-startup --python-exit-code 1 --python tools/bake-landmarks.py -- build/artwork
shasum -a 256 build/artwork/materials.bin build/artwork/landmarks.bin
```

Review the foliage and joinery sheets, `sections.blend`, `landmarks.blend` and the landmark inventory. Cycles versions and devices can produce different bytes. Review any differences before updating the checksums and replacing the pair in `data/edinburgh/blender/`. Run `npm run build` and `npm run build:desktop` to include the updated assets.

### Asset formats

- `materials.bin` holds an EMT4 header, 24 RGBA8 layers with mipmaps down to one pixel, and six KIT1 profiles. Materials cover walls, roofs, glass, interiors, weathering, vegetation, roads, paths, rails, rock and water. The profiles form cornices, gutters, coping, bands, sills and pipes. Only complete compatible wall rectangles receive trim. The base geometry controls collision.
- `landmarks.bin` holds an ELM1 header, the source city revision, and 22 site meshes grouped by owner cell. The web build checks the city geometry digest independently of public transport overlays. The Mac loader accepts the original revision and the reviewed public edition with identical geometry. Recheck the footprints and anchors when revising the city.
- The browser downloads the smaller mip levels first, then the extra resolution for Cinematic and High. It verifies each compressed file before use. Landmark downloads follow nearby tiles. Switching to Performance frees the extra GPU allocations. On Mac the material array stays resident when profiles change.

## Trees and buildings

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
