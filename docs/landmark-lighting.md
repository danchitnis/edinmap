# Edinburgh after dark

The [shared plan](../cities/edinburgh/floodlights.json) has 146 modelled beams across 12 landmarks. A beam can stand for several fixtures. The [existing survey](city.md) determines the receiving surfaces, their elevation, colour and finish. The city pack, geometry and street lamp inventory are unchanged.

## Evidence and limits

The pinned Geofabrik Scotland extract contains 2,134 lamp points in the centre sample (local x 1960–4700 m, z −2100 to −210 m). Most have a lamp type. The sample supplied no usable optical axes, candela distributions or floodlight aiming schedule. No site IES or LDT files were found in the local survey inputs. The shared plan estimates positions, aim, colour balance and relative output. It cannot predict measured lux, temporary switch-offs or tonight’s event schedule.

The project’s street survey and Royal Mile photo indexes helped identify night views of the gate, Academy, St Giles’, Hub and Forth Bridge. The links below credit the public references. No photos are shipped or projected on the mesh.

| Site | Evidence and interpretation |
| --- | --- |
| Edinburgh Castle | [Color Kinetics](https://www.colorkinetics.com/global/showcase/edinburgh-castle) and [Pharos](https://www.pharoscontrols.com/solutions/showcase/edinburgh-castle-edinburgh/) describe the installation. A warm white wash follows the outer contours. Aim 31 beams separately at the north and west walls, southern barracks and palace, gatehouse and Half Moon Battery. Use the [gate view](https://commons.wikimedia.org/wiki/File:Edinburgh_Castle_at_night.jpg) for coverage and [the dated report](https://www.edinburghnews.scotsman.com/news/people/st-andrews-day-edinburgh-castle-lights-up-blue-to-celebrate-scotlands-patron-saint-3053081) for blue on 30 November 2020. |
| St Giles’ Cathedral | [Cathedral news, p. 12](https://static1.squarespace.com/static/627bb98b7503e23c3b14b190/t/6704fef99efdd17c082c9f5b/1728380671907/St%2BGiles%27%2BNews_%2BOctober%2B2024.pdf#page=12) describes the lighting works. The [21 March 2025 photo](https://commons.wikimedia.org/wiki/File:The_Royal_Mile_and_St_Giles_Cathedral_at_night_-_21_March_2025.jpg) supports a violet-pink crown above a quieter warm west front. |
| Scott Monument | [KSLD](https://ksld.com/projects/2017/scott-monument) and the [night view](https://commons.wikimedia.org/wiki/File:Scott_Monument_at_night.jpg) informed the marble figure, vaulted openings, galleries and spire. Leave the outer piers darker. |
| Balmoral | The [clock and castle view](https://commons.wikimedia.org/wiki/File:Edinburgh_Night_castle_and_Balmoral_Clock_Tower.jpg) distinguishes a bright near-white clock from a warmer lantern. |
| The Hub | In the [view from the castle](https://commons.wikimedia.org/wiki/File:The_Hub_Festival_Centre_%28night_view_from_Edinburgh_Castle%29.jpg), the warm belfry sits below a dark spire. |
| Bank of Scotland, The Mound | [Installation account](https://www.arc-magazine.com/the-mound-edinburgh-uk/) describes projectors along the balcony. Use a pale wash on the north front. |
| Royal Scottish Academy | The [night photograph](https://commons.wikimedia.org/wiki/File:Royal_Scottish_Academy_at_night,_Edinburgh.jpg) shows distinct warm pools between portico columns. |
| Ross Fountain | [FOTO-MA’s design](https://www.scottishdesignawards.com/2019/lighting/the-ross-fountain-restoration-architectural-lighting-design/index.html) integrates submerged warm LEDs. The model starts beams just above the opaque pool and bowl surfaces to light the figures. |
| Scottish Parliament | [OVI’s project](https://oviinc.com/archtonic-features-ovi-lighting-designs-scottish-parliament/) informed restrained light along the Horse Wynd entrance. The spacing is inferred from the model. |
| Usher Hall | The [festival access guide, p. 34](https://edinburgh-festival.files.svdcdn.com/production/Documents/Brochures/2016-Edinburgh-International-Festival-Access-Guide.pdf#page=34) shows warm light on the upper stonework and a darker recessed entrance. [Speirs Major](https://www.smlightarchitecture.com/projects/680/usher-hall) documents the refurbishment. |
| Forth Bridge | The [illuminated trusses](https://commons.wikimedia.org/wiki/File:Forth_Bridge,_illuminated_%287989687008%29.jpg) and [Network Rail account](https://www.networkrailmediacentre.co.uk/news/forth-bridge-to-go-dark-for-wwfs-earth-hour) support a lit state for the three red cantilevers. |
| Queensferry Crossing | [BEAR Scotland](https://www.bearscot.com/queensferry-crossing-architectural-lighting-upgrade/) confirms architectural lights above and below the deck. The model uses cooler white on the three towers. |

The two recorded colours apply from dusk until local midnight on those dates only. Midnight is a modelling cutoff. Ordinary nights use the base colours. Other landmarks keep their existing city illumination. The [Calton Hill plan, p. 54](https://www.edinburgh.gov.uk/downloads/file/22613/calton-hill-management-plan-2018#page=54) discusses upgrades, and the [Nelson Monument photograph](https://edinphoto.org.uk/0_buildings_g/0_buildings_-_nelson_monument.htm) shows a torchlight procession. These sources alone do not establish a regular lighting pattern. Waverley’s [NHS tribute](https://www.networkrailmediacentre.co.uk/news/edinburgh-waverley-to-light-it-blue-in-support-of-nhs) also lacks enough detail to place individual beams on the station model.

## Optical model

Each group has a receiving box and linear RGB colour. An optional `rooms` multiplier reduces the standard residential window glow on public façades. Each beam gives source and target in local metres (east, elevation, south), full beam angle in degrees and relative on-axis intensity at the target. The half-intensity contour is at half the nominal beam angle. The angular factor is `2^(-q²)` where `q = tan(off-axis angle) / tan(half beam angle)`. Fade the tail between q = 2.5 and 3. Distance attenuation uses a softened inverse square, followed by a range taper and an incidence term.

As a check, integrate that angular factor against the sine of the polar angle over a hemisphere. The model puts 84.7% of the 43° beam inside 30° and 98.1% inside 40°. The [ColorReach RGBW 43° table, p. 3](https://www.docs.colorkinetics.com/specsheets/Reach_Color_v2/CK_SPEC12_ColorReachPC_RGBW_43deg_UL.pdf#page=3) gives 84.1% and 97.2%. Both the model and the [23° reference, p. 3](https://www.docs.colorkinetics.com/specsheets/Reach_Color_v2/CK_SPEC8_ColorReachPC_RGBW_23deg_UL.pdf#page=3) put over 99% inside 30°. These product examples constrain the beam shape. The installed lens at each position is unknown.

## Rendering and verification

- Both apps use the existing dusk transition and **Lamps** switch. The browser evaluates diffuse light inside the receiving boxes with a shorter throw to limit spill. Occlusion through nearby walls is approximate.
- On a ray-tracing Mac, `tools/local-app.sh` creates `build/desktop/edinburgh.flood.gz` and bundles it in the app. Metal traces 384 × 384 first hits per beam against static mesh triangles from the relevant EDM1 cells and the bridges. This excludes instanced foliage, moving objects and the terrain heightfield. The cache includes a digest of the city index, plan, compiled beam frames and Metal kernel. The viewer falls back to analytic beams if the cache is absent or incompatible.
- The desktop renderer filters visibility with 1, 5 or 9 depth comparisons at **Lamps** levels 1–3. It uses surface roughness and view direction for highlights. The distant mesh receives a softer visibility estimate to tolerate simplified walls. Two ray-traced views of the Forth rail bridge feed a rippled water reflection controlled by **Reflections**. Ray tracing runs at build time. Shading and reflection projection run each frame.
- Run `build/desktop/Edinmap.app/Contents/MacOS/Edinmap build/desktop/edinburgh --check-graphics` to compare the gate and a flight with no detailed cells, restore settings byte for byte and verify the bridge reflection when the field is installed. The browser check in [lighting.spec.ts](../tests/lighting.spec.ts) switches the gate from warm to blue and back.

For a local review, run the following from the repository root after building. Other inspection poses include `Castle north`, `Castle south`, `Castle air`, `Cathedral lights`, `Monument lights`, `Clock lights`, `Academy lights`, `Mound lights`, `Hub lights`, `Ross Fountain`, `Parliament lights`, `Usher lights` and `Crossing lights`.

```sh
viewer=build/desktop/Edinmap.app/Contents/MacOS/Edinmap
city=build/desktop/edinburgh
mkdir -p build/checks
EDINMAP_TIME=1797883200 "$viewer" "$city" --snapshot build/checks/gate.ppm 'Castle gate' 4
EDINMAP_TIME=1606766400 "$viewer" "$city" --snapshot build/checks/blue.ppm 'Castle gate' 4
EDINMAP_TIME=1742587200 "$viewer" "$city" --snapshot build/checks/crown.ppm 'Cathedral lights' 4
EDINMAP_TIME=1797883200 "$viewer" "$city" --snapshot build/checks/forth.ppm 'Forth reflection' 4
```
