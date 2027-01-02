# Edinburgh landmark models

The [site inventory](../cities/edinburgh/pipeline/landmark-inventory.json) covers the landmark photo register, the twenty named skyline models, the two additional buildings with original Blender details, the special survey buildings and the two registered fixtures. It includes the three vessels at The Shore and the six St James Quarter footprints. A site ID can identify a single wing or several connected properties. The Castle north wall has its own ID. The fourteen general Castle reference views share the Castle model.

## Results

Blender 5.3.1 reopened 156 mesh objects with 449,840 polygon faces across 86 site IDs in `cityLandmarks.blend`. Each ID has editable geometry. The [audit join](../tools/audit-landmarks.py) also matches the original 22 objects in `landmarks.blend` to those IDs. The Forth crossing uses the separate `Forth.blend` project and is outside the building count.

| Primary geometry | Sites | What the artist can edit                                                                                                                                  |
| ---------------- | ----: | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Survey           |    63 | Building studies, campus models, freestanding monuments, fountain and vessels, including the museum, Scotsman and King's Buildings studies                |
| Mapped shell     |    13 | Building envelopes paired with the original Blender detail layer, including the two ordinary footprints at Edinburgh Futures Institute and Surgeons' Hall |
| Skyline profile  |     3 | Dugald Stewart, National and Nelson monuments, each paired with its Blender detail layer                                                                  |
| St James Quarter |     6 | Glazed podiums, hotel, winding metal ribbon, galleria and upper wings                                                                                     |
| Airport grounds  |     1 | Runway, apron and taxiway plan, forecourt, parked planes and lamp fittings                                                                                |

The six survey sites that also have an original Blender overlay are Holyroodhouse, Parliament, St Giles, Scott Monument, the Royal Scottish Academy and the Scottish National Gallery. The older skyline profile remains available where the viewers need a fallback. Some models consist of several layers. Use the inventory’s `overlay` field to find their companion objects. The airport pavement plan uses a common reference height in Blender. In the game the terrain pass draws these surfaces on the actual ground.

The new scene includes editable copies of the existing survey meshes. Vertex positions use survey metres in Blender's Z-up system. Select an object and inspect its `site`, `cell` and `footprint` properties where applicable. The face attribute `Surface` and UV layer `Bays` preserve the city renderer's material references. Generic façade shaders and terrain are supplied by the game. These studies vary in architectural detail. The inventory verifies geometry coverage. Photographic accuracy and interiors are outside its checks.

## St James Quarter

[BDP's scheme](https://www.bdp.com/uk/projects/edinburgh-st-james) informed the four retail levels, crescent and connection to John Lewis. [Octatube's façade study](https://www.octatube.nl/en_GB/project-item.html/projectitem/227) informed W Edinburgh's continuous folded ribbon and roof flourish. The [quarter's own overview](https://www.westfield.com/en/united-kingdom/stjamesquarter/about) describes the open galleria. All geometry is created for this project.

The retail footprints, the paired sides of roof way 762653923 and the shop locations use the pinned OpenStreetMap extract. The 50 cm Phase 5 surface grid informed the roof setbacks and approximate heights. Construction equipment in the survey was excluded. Storefronts, the spacing of the seams, apartment balconies and signs are interpretations. The opaque city renderer uses blue-grey roof panels and an open central strip for daylight. The paths follow the existing sloping terrain. Upper galleries are visual geometry.

The shared [quarter model](../cities/edinburgh/survey/quarter.ts) checks the cell, footprint and building index before replacing the shell. Both viewers load the same indexed Blender triangles for the exterior ribbon, roof and upper wings. The project retains the live survey generators for podium detailing, older building studies and collision. Editing a saved Blender file alone does not change the compiled map.

## King's Buildings

Ashworth, Sanderson, the Noreen and Kenneth Murray Library, SMC and Nucleus use 21 editable objects in the King’s Buildings collection. The [Blender generator](../tools/kings.py) reads the five mapped outlines and the gate wall coordinates from the inventory inputs. It builds the new meshes directly and never re-imports their previous exports. Both viewers read [the resulting triangles](../cities/edinburgh/survey/kings.json) at the two near detail levels. The same gate coordinates define collision in each viewer. The source photographs and approximations are described in [the campus notes](sites.md#kings-buildings).

Nucleus also has a standalone `Nucleus.blend`. Its five editable meshes contain 3,612 faces. The standalone and city files use the same campus coordinates. The generator reopens both files to check the export.

## Reproduce

Use the matching public tiles and the existing artist assets under `data/edinburgh/blender/`. Use a fresh output folder.

```sh
node tools/landmark-inventory.ts
blender --background --factory-startup --disable-autoexec --python-exit-code 1 --python tools/bake-survey.py -- build/landmark-review
python3 tools/audit-landmarks.py build/landmark-review/inventory.json
cmp build/landmark-review/quarter.json cities/edinburgh/survey/quarter.json
cmp build/landmark-review/kings.json cities/edinburgh/survey/kings.json
node --test tests/kings.test.ts tests/quarter.test.ts tests/webLandmarks.test.ts
```

The inventory reads every cell and checks the photo register before exporting interchange data under `.survey-input/`. The Blender build checks the original project triangle counts and the bridge, constructs the new [lofts and wings](../tools/quarter.py), then saves, reopens and tessellates the model. See [the editable archive workflow](blender-materials.md) before replacing a reviewed scene or its SHA-256 entry. Regeneration overwrites edits in generated objects. Preserve artist changes separately first.

Use `tests/quarter.spec.ts` for the ten browser cameras. The matching Mac cameras include `St James Square`, `Galleria curve`, `St James roof` and `Ribbon`. The staged street checks traverse the crescent, Cathedral Lane branch and square in both directions.
