# Edinburgh streets beyond the Royal Mile

The web and desktop apps share 57 modelled building parts, the Ross Fountain, St Andrew Square garden details, the airport terminal and airfield, and 48 petrol stations. On the web, turn on **Layers → Buildings and trees**. The [web worker](../apps/web/map/city/model.worker.ts) builds the models from the existing city tiles. Walking, drone and distant camera views use the same building designs. The web app still starts on Slope.

The desktop package compiles the models offline and adds [Royal Mile façade relief](royal-mile.md), citywide housing styles, trees and street furniture. The web app streams [fitted district finishes](blender-materials.md#trees-and-buildings) by location. Three mapped houseboats along The Shore have separate hulls and cabins. The full photographic register stays out of the web renderer. The survey dialog loads its own camera and credit list.

## Petrol stations

The [forecourt models](../cities/edinburgh/survey/fuel.ts) use the 48 fuel sites in the local OpenStreetMap snapshot. These include the private facility near the airport. Five overhead structures were originally solid building footprints. They now have full-width openings up to the canopy soffit. The collision geometry follows the kerbed islands and bollards, preserving the surrounding shops, kiosks and walls.

Rebuild the [site data](../cities/edinburgh/survey/fuel.json) from the pinned map extract and the Phase 5 terrain sheets with `.city-cache/venv/bin/python cities/edinburgh/pipeline/fuel.py`. The layout table identifies the mapped fuel feature and roof source at each site. Two sites without a distinct canopy way use estimated footprints beside the kiosk or commercial building. The pump rows, clearances, signage and colours are illustrative. The stations support driving through the islands. Fuel purchases and consumption are outside this model.

The [street checks](../tools/streets.ts) exercise a car in both directions at each station through [the browser runtime and Mac replay](../tools/fuel-routes.ts). They check placement, movement and arrival, including forecourts near terrain-sheet and city-cell boundaries. The [browser checks](../tests/fuel.spec.ts) also enter driver view at four sites and compare the final car position with the far edge of the canopy.

## What the viewer shows

Use **Settings → Jump to a view** and select a district. Each view starts on foot. Look along one side of the street, cross the road and turn back. Switch to the drone to check the roofs and transitions between blocks.

| Compare                                        | Look for                                                                                             |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| New Town and Stockbridge                       | Dressed stone, tall sash windows, lanterns, iron benches and the different scales of the two streets |
| Marchmont, Morningside and Gorgie              | Stone colour, projecting bays, entrances and shop canopies                                           |
| The Shore in Leith, Leith docks and Portobello | Render, brick, modern glazing and the design of quayside lamps and seats                             |
| Liberton, Wester Hailes and Sighthill          | Low-rise housing, brick and harling, flat roofs, path lamps and industrial streets                   |
| Queensferry                                    | Painted façades, shutters and the relationship between entrances, kerbs and steep terrain            |

The 31 [camera positions](../cities/edinburgh/district-views.json) are repeatable. Search by district or street name on the map to explore around each one. For a reproducible screenshot run the following command with the matching package installed.

```sh
build/desktop/target/release/edinmap build/desktop/edinburgh --snapshot build/checks/marchmont.ppm Marchmont 12
```

### Photo survey and image credits

In either app, open map information and choose **Photo survey and image credits**. On desktop, press **P** or use the **P** button on the map. Pan, zoom, search by subject or photographer, and filter by feature. Select a record to see its credit and licence. **Explore camera location** goes to the recorded viewpoint on the main map.

Pins show approximate camera positions only. References without usable camera coordinates remain in the list with their credits and no jump action. The web endpoint and [desktop index](../tools/survey.ts) share a [field allowlist](../cities/edinburgh/survey/register.ts). Neither exposes subject locations, house outlines, building identifiers or matching counts. A separate set of 16 evaluation photos stays outside the index. Original titles and linked external pages can still identify the subject.

The [desktop index](../tools/survey.ts) travels with the city package. Older packages without it can still open. Source links open online only when selected. The app ships no source photographs.

### Evidence and limits

- Positions, footprints, known roofs, entrances and heights use the existing survey. The [street survey](../cities/edinburgh/survey/observations.json) contributes measurements to a subset of façades. Most of the city still uses mapped and procedural detail. The Royal Mile retains its observed and estimated wall plans, and specific landmark models take precedence.
- For eligible building parts, a mapped colour or material takes precedence. A directly matched frontage then takes priority over nearby colours. Otherwise two distinct mapped buildings of the same type within 95 m and less than 4 m of the target height must agree before their colour is reused. The lookup spans cell boundaries. A date-derived historic tint is not counted as a mapped colour.
- Without that evidence, [local rules](../cities/edinburgh/districts.ts) select a family from the building type, height, age hints, roof, nearest weighted area and a stable block and building variation. The areas are hand-placed design guides. Their edges can be visible. They do not identify historical boundaries or determine the real material of an individual building.
- The street-facing details use [fitted wall bays](../cities/edinburgh/streetscape.ts). Many small outbuildings, churches, special structures and complex multipart models retain the existing appearance. A building can contribute multiple parts. The manifest counts styled parts separately from individually enhanced walls.
- The [furniture extraction](../cities/edinburgh/pipeline/furniture.py) checks the SHA-256 of the credited OpenStreetMap input. Fixtures are filtered for steep ground, some road surfaces, proximity to buildings, passages, decks and other objects. The checks use local cell geometry. Exact clearances at seams, waterfronts, kerbs and multi-level crossings still need inspection. Incomplete mapping leaves some streets sparse. Tree positions derive from the existing survey. Species, fixture design, height and facing are estimates.

## Photographic measurements

The survey contains 2,036 street photographs, six additional Royal Mile references and 14 [Edinburgh Castle references](../cities/edinburgh/survey/castle.json). Desktop packages with the north wall relief add one more Castle reference. The [façade register](../cities/edinburgh/survey/observations.json) has 1,190 material samples. The [street register](../cities/edinburgh/survey/streets.json) adds 846 photographs and records 1,589 street observations across both registers. The 29 [landmark studies](../cities/edinburgh/survey/studies.json) use 162 of these views. A separate register holds 16 evaluation images. The source register includes the page, author, CC BY-SA 2.0 notice, exact JPEG URL, file digest, projected coordinates and, where applicable, a feature and material sample. The photographs stay in an ignored local cache. There is no online service, texture atlas made from photographs, or trained model in the game. See the [Geograph API](https://www.geograph.org.uk/article/Geograph-Image-APIs) and [licence](https://creativecommons.org/licenses/by-sa/2.0/). Keep the credits with the package and check permissions for any new use.

1. Review the street, subject, footprint, viewing direction and any available address or second view. Camera and subject coordinates in local metres are approximate. The listed subject for 17 Heriot Row is over 100 m from the mapped entrance. The address and a second view of the door and lamp identify the selected frontage. A matching coordinate alone is insufficient.
2. Record a wall only where there is a plausible individual match. Pin the cell, part, building ID, edge and midpoint. Record visible storeys and a bay count where readable. Zero bays requests a width-based estimate. The selected edge uses the observed rows. Entrances are recorded by zero-based bay along that edge at 17 Heriot Row and Maritime House. Their paint is hand classified. Existing mapped doors take priority. No entrance coordinates transfer to neighbouring buildings. Other sides reuse the building material and use normal spacing. Colour samples from repeated photographs are combined. These are visual interpretations, with possible identification errors. They provide no independent measurement of camera pose, depth or physical albedo.
3. Annotate an unobstructed patch in thousandths of the original image, measured from the top left. The [sampler](../shared/photometry.ts) takes a channel median in a small square and limits lighting variation against a material prior. Mapped paint remains authoritative. The geometry generator can apply iron guards, projected bays, shopfronts and balconies subject to space, wall orientation and clearance.
4. For the general neighbourhood model, use only original observations as [local evidence](../cities/edinburgh/survey/index.ts). A compatible single subject may tint its own family within 95 m. To change family, at least two distinct, compatible examples must agree, with a leading score at least 25% above the next family and the strongest contributor within 155 m. The outer cutoff is 260 m. Duplicate views cannot supply both votes. Local estimates never become new samples. Mapped and procedural appearance remains available outside supported streets.

The compiler computes the source and housing matches in memory and exports only a per-cell digest of those assignments. Verification recomputes the matches and checks the digest. The source repository retains the build annotations, including precise locations. This privacy change concerns the survey interfaces and compiled data. Counts are by footprint part and exclude the separate Royal Mile inventory. The `colours` breakdown tracks the winning tint independently. A photo may influence style even when the tint comes from a map. Credits include unused records for traceability. To extend the survey, verify the licence and hash first. Put the exact original at `data/edinburgh/inputs/frontages/<id>.jpg`, add the annotation, then run the following commands.

```sh
node tools/check-survey.ts --measure
node tools/check-survey.ts
node --test tests/survey.test.ts tests/housing.test.ts
```

The first command rewrites the recorded samples after checking every hash. The second checks the measurements without modifying the register. Normal pack builds and offline CI need only the checked-in observations. The verifier recomputes every reference and checks that all pinned walls survived compilation.

### Window and door evidence

The [opening register](../cities/edinburgh/survey/openings.json) uses the original façade photo IDs. The visual review distinguished window divisions, frame or width in 763 images and marked 427 unclear. Only 96 images supported a door colour or shutter reading. Shadow, distance and occlusion limit what can be inferred. The classes describe visible appearance. They do not establish window operation, exact pane counts or current paint. The additional street photographs and the 16 validation images are outside this register.

[Matching](../cities/edinburgh/survey/joinery.ts) applies direct details to the identified wall only. A fitted housing group can supply a window estimate from compatible views within 115 m and a door palette within 35 m. Elsewhere, local windows require two agreeing views within 95 m. Conflicting readings leave the corresponding detail unchanged. A local palette never places an entrance. Heriot Row and Maritime House have a recorded door bay and paint. Four Square has a red roller shutter. Mapped entrances retain priority.

Run `node tools/check-openings.ts` with the web tiles and reviewed Blender export. It verifies the encoded designs against the photo matches. It writes `build/checks/opening-coverage.csv` for all 960 cells (625 m wide, British National Grid centre coordinates) and `build/checks/opening-sources.csv` with the readings and credits. Counts cover fitted building parts in the web export. Multiple parts can belong to one property. A local estimate is no substitute for a photograph of that property.

### Check against hidden observations

Run `node tools/check-neighbours.ts` with the full web data. It withholds all views of each target building and examples within 14 m, then repeats the style estimate. Of the 21 matched façades, eight had enough remaining evidence. The local model agreed with six of those eight hand labels. The previous model agreed with five. Queensferry High Street and Broughton Place were misclassified by the local model. The shipped model uses the observed style at those addresses. The other 13 lacked support and kept the baseline in this check. This small comparison measures agreement on broad architectural families only. It cannot establish citywide accuracy, exact openings or material colours.

The first street survey used 90 of 104 photographs for 21 frontages and 1,852 nearby estimates. The southern study below adds a separate matching rule. A footprint can qualify for both, so recompute the matches with the compiler for totals.

### South Edinburgh housing

The [housing classifier](../cities/edinburgh/survey/housing.ts) uses 1,077 photographs of residential streets across seven studies. A group describes a particular repeated form on a street or estate. Give different names to adjacent terraces with different roof finishes, wall materials or storey counts. For example, a low row near Dinmont Drive can have a different roof and window rhythm from a block of flats on the same road. Use the same group name across views only when these features agree. An optional brick base marks a contrasting ground storey. A painted parapet reuses the fascia on flat roofs.

The classifier checks the building kind, footprint area, height, known storeys, roof and historic status. Compatible subjects within 90–240 m are scored by distance. A single subject may support a group within at most 115 m. The leading group must score at least 17% higher than the runner-up. Each building must qualify on its own. The compiler connects compatible matches across tile boundaries within 39 m for houses or 62 m for flats and towers. It drops isolated matches and groups without a photograph within 55 m of a member (90 m for towers). A pinned wall takes priority. Known map paint and roof material take priority over colour estimates.

The first southern pass matched 2,318 parts in 106 clusters using 98 of the 105 additional street views. Of these parts, 742 have support from more than one view. Repeated houses remain estimates. Inspect groups with only a single reference and large connected estates before extending their reach.

Run `node tools/check-housing.ts` with the prepared web tiles to compare broad wall materials against [16 withheld photographs](../cities/edinburgh/survey/validation.json). They never enter the classifier. The checker selects the nearest plausible residential centroid within 32 m using height and visible storeys before checking either prediction. It groups the ashlar, villa, tenement and redstone palettes as stone. It found 15 plausible targets. Six used the new matches. The broad material agreed in 14 cases, up from 10 for the same footprints. One Dinmont Drive fallback disagreed and one Minto Street photo lacked a suitable centroid. The same streets can feature in both sets. This small test measures neither geometric accuracy nor generalisation to unseen neighbourhoods.

### From Cameron Toll to the Meadows

The second pass follows Prestonfield and the King’s Buildings through Newington, the Grange and Blackford to Morningside and Marchmont. It continues along the Meadows, around the Commonwealth Pool and into the Southside. The 76 additional housing examples contribute to local estimates. A group can change or split when a more suitable example appears. Recompute the matches when comparing coverage.

For each view, check the building form, wall finish, roof, road material, trees, lamps, benches and bins together. Record only visible features in the [field notes](../cities/edinburgh/survey/streets.json). A housing view reuses its existing ID. Other sources go in `sources` with their own attribution and file digest. Check the source title and viewing direction against the street layout before assigning a landmark. Old photographs can show features that have since changed.

- The [street matcher](../cities/edinburgh/survey/streets.ts) uses the nearest observation for each feature independently. It follows the camera-to-subject line for at most 72 m. The perpendicular limits are 23 m for surface tone, 32 m for fixtures and 42 m for trees. Nearby parallel streets can still be affected. These are local estimates.
- Surface changes fade over the outer 10 m and only affect opaque pixels with the matching material. The Middle Meadow Walk divider follows a specific mapped path. The collision surface and road network do not change. The [scene generator](../cities/edinburgh/streetscape.ts) varies the existing models at mapped positions. It leaves conifers alone. Tree crown shape and lamp design are approximations.
- A `campus` entry references the building ID in the [shared site list](../cities/edinburgh/survey/campus.json), which pins its cell, part, façade and floor count. The [building generator](../cities/edinburgh/survey/campus.ts) reuses window bands, framed openings and cladding on 19 selected buildings. The [university tour](https://edwebcontent.ed.ac.uk/sites/default/files/atoms/files/kbselfguidedtouronline2020.pdf) helps distinguish the campus buildings. For [St Leonard’s Hall](https://portal.historicenvironment.scot/designation/LB28619), the mapped hall and listing take priority over the displaced subject coordinates. The turrets are approximate. A single view gives no direct evidence about hidden sides.
- Each optional `streetscape` row in a compiled cell contains the photo ID, changed surface texels, adjusted trees, lamps, benches, bins and special buildings, in that order. The divider is a separate path detail. A photograph may have effects in several cells or none. Keep the raw images in the ignored cache and ship credits with the data.

### Beyond the southern districts

The third pass adds 69 housing references and 82 street observations, with some overlap. These cover selected streets from Dalry and Gorgie to Stockbridge, Granton, Newhaven, Leith, Abbeyhill and Portobello. The new housing references inform 739 building parts in 58 groups. Each group represents a local estimate. Gaps between streets remain.

### The Mound and Princes Street Gardens

The fourth pass adds observations in Dean, the West End, Fountainbridge, Bruntsfield and Roseburn and along the gardens. The [gallery models](../cities/edinburgh/survey/galleries.ts) distinguish the [Royal Scottish Academy](https://portal.historicenvironment.scot/designation/LB27744) from the [Scottish National Gallery](https://portal.historicenvironment.scot/designation/LB27679). They share a local coordinate frame and column generator. The garden entrance is an approximation of the [lower galleries](https://www.nationalgalleries.org/art-and-artists/features/scottish-national-gallery-project). The [Ross Fountain model](../cities/edinburgh/survey/gardens.ts) uses the mapped centre, LiDAR elevation and the surrounding water mask to size its pool. The [sculptures](https://portal.historicenvironment.scot/designation/LB27911) are simplified and the water jets are static. A collision circle in each app keeps walkers outside the basin.

The two [George IV Bridge libraries](../cities/edinburgh/survey/libraries.ts) use the height of the bridge for their front doors. The [Central Library](https://portal.historicenvironment.scot/designation/LB27587) has three entrance arches and the [National Library](https://portal.historicenvironment.scot/designation/LB27684) has a blind upper elevation with seven carved figures.

### The New Town and Stockbridge

Seven saved walks cover **Charlotte Square**, **Bute House**, **Dundas House**, **St Andrew Square**, **The Dome**, **New Town Church** and **St Stephen’s Church**. The [New Town models](../cities/edinburgh/survey/newtown.ts) use 53 views for nine studies. Survey heights are approximate. A LiDAR return may come from a flagpole or pinnacle. The stone figures, horses, capitals, arms and rear elevations are simplified.

- In Charlotte Square, check the copper dome of West Register House above the Albert Memorial. The [north terrace](https://portal.historicenvironment.scot/designation/LB28502) uses one pavement level across nine mapped parts. The central portico marks Bute House.
- Look east from the [Melville Monument](https://portal.historicenvironment.scot/designation/LB27816) to the five bays of [Dundas House](https://portal.historicenvironment.scot/designation/LB29705) behind the Hopetoun memorial. Fly up to see the low banking hall dome. The [garden details](../cities/edinburgh/survey/square.ts) use the mapped pond, telephone kiosks and iron railings. The pond is static and its walking boundary uses overlapping circles.
- On George Street, compare the six columns of The Dome with the four-column porch and clock spire of [St Andrew’s and St George’s](https://portal.historicenvironment.scot/designation/LB27283). In Stockbridge, St Stephen’s has a square tower with a recessed belfry and four corner pinnacles.

The fifth pass also samples the West End, Moray Place, Ainslie Place, Stockbridge, Cumberland Street, Albany Street, York Place and Broughton. The 27 new wall samples use the existing neighbourhood classifier. The townhouse rule admits both single and subdivided homes with pitched roofs, heights of 13–23 m and footprints of 85–540 m². Each match must have a reference within 125 m. Of the 27 samples, 24 contributed to 378 compatible parts across 23 groups. The others did not find a compatible local target. Street notes can adjust the appearance of mapped trees, lamps and road surfaces. Both apps include the garden railings, pond, telephone boxes and walking barriers. Both apps show the same source credits and camera positions.

### Citywide coverage and Edinburgh Airport

The sixth pass follows the main residential corridors out to Kirkliston, Ratho, West Clifton, the Pentlands, Bonnyrigg, Dalkeith and Musselburgh. The 11 new saved walks are **Edinburgh Airport**, **Kirkliston**, **Ratho**, **Clermiston**, **Baberton**, **Bonnyrigg**, **Dalkeith**, **Stoneyhill**, **The Jewel**, **Pilton** and **Inveresk**. The survey also covers the Forth islands, Cramond, the north coast, the Gyle and the eastern bypass.

Run `node tools/check-coverage.ts build/desktop/edinburgh` to audit the installed pack, or pass multiple directories to compare them. The checker validates the survey hash, reads all 960 tiles and measures straight-line grid distances to the closest credited camera. It reports cell centres separately for the whole grid, cells with streets or buildings, and cells with buildings. It also checks the mean outer-ring vertex position of each building part. The results show the distribution of references. Only the smaller matching radii above control where material, roof and streetscape observations apply.

All 707 building-containing cell centres are within 899 m of a camera in this pass. Of 177,924 building parts, 164,025 are within 500 m and 177,861 within 1 km. The furthest is about 1,067 m away. Five of the 804 cells with streets or buildings have centres further than 1 km from a camera. Most of the other 156 cells are over water or open ground.

Of 133 new housing photographs, 94 contributed local estimates to 2,424 compatible building parts across 108 groups. Of 352 new streetscape observations, 333 changed the compiled city. Unmatched references remain credited. The 359 changed cells include 115 over 10 km from the centre near Princes Street. The survey omits individual house annotations in both viewers.

- [Airport](../cities/edinburgh/survey/airport.ts) uses the mapped tower height of 56.7 m to the cab roof, with separate equipment and mast. The [Smithsonian tower photographs](https://airandspace.si.edu/multimedia-gallery/image/11159hjpg) and the credited Geograph views show the flared shape. Phase 5 returns from NT1473 constrain the lower profile. The terminal uses the mapped footprint, inset courts, glazed entrance and a simplified window band. The car park uses open deck edges. Interiors and moving aircraft are outside this model.
- [Airfield geometry](../cities/edinburgh/survey/airfield.json) is in local decimetres. Rebuild with `.city-cache/venv/bin/python cities/edinburgh/pipeline/airfield.py` using the pinned OpenStreetMap extract. The script verifies the source hash and the three runway sections. The desktop packer paints the runway, 55 taxiway lines and six aprons before road markings. Taxiway widths and runway paint are visual approximations. The ground model retains its surveyed elevations.
- [Airfield lights](../cities/edinburgh/survey/airfieldLights.json) follow the painted axes. Run `.city-cache/venv/bin/python cities/edinburgh/pipeline/airfield_lights.py` after rebuilding the surface layer. Each record holds east and south offsets in decimetres, terrain elevation in centimetres and a colour index. The two viewers share the same light placement and [daylight response](../shared/shaders/city.wgsl). Spacing, colours and threshold bars are illustrative.
- [Gate aircraft](../cities/edinburgh/survey/aircraft.ts) use the direction and end points of OSM parking positions 2, 3, 11, 16, 20 and 22. The liveries, vehicles and gate occupancy are static artistic choices. The [forecourt](../cities/edinburgh/survey/forecourt.ts) follows Jubilee Road, mapped bus stops, the East Terminus taxi approach and surface parking aisles. See the airport’s [pickup guide](https://www.edinburghairport.com/transport-links/pickup-and-dropoff-zones) and [coach information](https://www.edinburghairport.com/transport-links/buses-and-coaches/coaches). Shelters, parking layouts and signage are approximate.
- [Airport tests](../tests/airfield.test.ts) check approach clearance, stand spacing and light ownership across cell boundaries. Run the [browser views](../tests/airport.spec.ts) to compare ground and aerial views, including both terminal passages and the active lights at night.
- [Inveresk](../cities/edinburgh/survey/inveresk.ts) uses the tower return from NT3472 above the southern bay of St Michael’s Kirk. [Inchgarvie](../cities/edinburgh/survey/royal.ts) uses the two higher sections of the island masonry in NT1379. The Gyle, Maybury and Drum Brae use existing façade styles.

### Inside the city bypass

The seventh pass adds 986 credited photographs. It prioritises gaps in built-up areas inside the A720. The [audit boundary](../cities/edinburgh/survey/bypass.json) follows the city-facing carriageway between Gogar and Old Craighall, joins the arms at Sheriffhall and extends the ends north into the Forth. This is a survey area. The city package still covers all 960 cells, including the outlying towns.

Rebuild the boundary from the pinned OpenStreetMap snapshot with `.city-cache/venv/bin/python cities/edinburgh/pipeline/bypass.py`. Run `node tools/check-coverage.ts build/desktop/edinburgh` to reproduce the aggregate figures. The `bypass` section counts distinct positions inside the boundary, then measures distances from the 149,594 building parts inside it to the closest recorded camera anywhere in the package. This avoids a discontinuity along the road.

| Survey measure | Previous | Seventh pass |
| --- | ---: | ---: |
| Distinct camera positions | 794 | 1,780 |
| Building parts within 150 m | 27.8% | 83.3% |
| Median distance | 236 m | 95 m |
| 90th percentile distance | 464 m | 173 m |

The matching rules and distance limits are unchanged. Of the 648 additional housing samples, 525 contributed estimates for 14,676 compatible parts in 669 groups across 246 cells. The other 123 remain credited. Of 909 new street observations, 873 affected the compiled map. The new observations informed the appearance of 7,005 trees, 1,101 lamps and two bins at their existing positions. The terrain, collisions and railways are unchanged. A photograph can support both layers. Camera proximity alone says nothing about viewing direction, obstructions or how recently the view was taken.

- Search **EICC** in the photo survey to inspect the nine views used for the [Edinburgh International Conference Centre](../cities/edinburgh/survey/conference.ts). The circular part of the footprint sets the auditorium radius. The model uses staggered openings, a projecting steel rim, flanking wings and a curved entrance canopy. The service elevation and roof finish are approximations.
- Search **Muirhouse Mansion** for the two lawn views behind the [mansion study](../cities/edinburgh/survey/muirhouse.ts). These show the higher square tower, lower corner tower and gabled south elevation. The roof, parapet heights and unseen walls are estimated. Both landmarks reuse the mapped footprints and existing collision data.

### Scott Monument

Choose **Settings → Jump to a view → Scott Monument** on desktop, or search for **Scott Monument** in the photo survey in either app. Seven photographs have camera positions. Two have only a 100 m grid reference and appear without a pin.

The [shared model](../cities/edinburgh/survey/scott.ts) uses the mapped footprint and the [Historic Environment Scotland listing](https://portal.historicenvironment.scot/designation/LB27829) for the 61 m height and five tiers. Compare the [north elevation](https://www.geograph.org.uk/photo/2294379), [garden skyline](https://www.geograph.org.uk/photo/7046999), [galleries](https://www.geograph.org.uk/photo/6251499), [pier and flying buttress profiles](https://www.geograph.org.uk/photo/3504108), [steps](https://www.geograph.org.uk/photo/7772050) and [marble group](https://www.geograph.org.uk/photo/2248168). Each photograph is credited in the survey. The platform, stair dimensions, stained glass, pinnacles and figures are visual approximations. The small carved characters and museum interior are omitted.

The [local walking surface](../cities/edinburgh/survey/scottSite.ts) levels the interpolated ground beneath the structure and blends the four stair approaches back into the LiDAR terrain. The centre plinth and paired corner piers block walking. Check the open arches from Princes Street, walk up to the statue and look back through the galleries from the gardens.

### Royal Mile architecture

The [six Royal Mile models](../cities/edinburgh/survey/royal.ts) replace individual mapped parts. They add Holyroodhouse’s stone window surrounds and turrets, Scottish Parliament roof and façade details, [Dynamic Earth’s canopy](https://www.hopkins.co.uk/projects/civic-and-culture/dynamic-earth-edinburgh/), the City Chambers arcade, the [Mercat Cross and unicorn](https://blog.historicenvironment.scot/2022/09/edinburghs-mercat-cross/) and the crown of St Giles’ Cathedral. The [geometry test](../tests/royal.test.ts) checks the footprint identities, finite vertices and a limit of 45,000 triangles for the Royal Mile and library models together, 18,000 for the two galleries and 6,000 for the fountain. Hidden elevations, ornament, openings and roof profiles are approximations. These models do not change walking surfaces.

### Landmark exceptions

[Three individual corrections](../cities/edinburgh/survey/landmarks.ts) address visible errors in the generic silhouettes. Liberton Tower has a low parapet, end stacks and a raised entrance. Liberton Kirk has corner pinnacles, gabled entrances and tall openings. Inch House has separate roof sections and a rounded entrance turret. Nine credited reference photographs are keyed by building ID. They never vote on nearby housing. Dimensions, openings, stairs and roof details are visual approximations. Terrain, walking collision, street plans and the web tiles retain their survey geometry.

Use a shared feature for a repeated difference. Reserve a new exception for a distinctive structure with a reliable footprint and corroborating views. Confirm that ordinary footprints still use the normal generator, check the triangle budget in [the regression test](../tests/housing.test.ts), and compare the final city archive size. The three replacements together emit 1,343 triangles. No photograph is packaged as a material.

## Rebuild and verify offline

After [desktop setup](desktop.md#build-city-data), use matching prepared inputs in the ignored cache. Without the two environment variables below the packer calls the Python extractors directly. Precomputing these inputs allows reuse on a machine with the same locked Node dependencies and ground rasters.

```sh
set -e
mkdir -p data/edinburgh/prepared
.city-cache/venv/bin/python cities/edinburgh/pipeline/furniture.py > data/edinburgh/prepared/furniture.json
node tools/navigation.ts data/edinburgh/prepared/navigation
export CITY_NAVIGATION=data/edinburgh/prepared/navigation
export CITY_FURNITURE=data/edinburgh/prepared/furniture.json
node tools/pack.ts build/staging/desktop/clean --relief=data/edinburgh/prepared/relief
node tools/verify.ts build/staging/desktop/clean
CITY_BASE_PACK=build/staging/desktop/clean node tools/pack.ts build/staging/desktop/incremental --relief=data/edinburgh/prepared/relief
diff -qr build/staging/desktop/clean build/staging/desktop/incremental
CITY_PACK=build/staging/desktop/clean npm run ci:offline
```

Use fresh output paths. The packer works in batches of 64 cells per survey raster. It checks each reused tile hash, rebuilds the corridor, castle and special bridges, and compares a digest of each cell’s fixture records. Changes to the district generator or model library invalidate every district tile. A new web manifest, including changes to mapped neighbours, requires a clean export. Use a clean build after changing other dependencies or inputs. Use `--no-districts` for a Royal Mile comparison with the same underlying city.

The manifest records the source extract digest and candidate count, algorithm digest, per-cell summaries and city totals. The geometry library uses fixed catalogue indices. Keep [KIT1](../cities/edinburgh/kit.ts) in sync with [native instance grouping](../apps/desktop/src/render/instances.rs). Entries 0–2 are trees, 12–17 and 24 are façade details and the remainder are physical fixtures. The viewer stores one transform per placement and culls nearby trim in smaller groups than street furniture. Run the offline checks after changing these ranges. The checks compare model data, transforms, collision counts, survey coverage, saved walks and the original Royal Mile route.
