# Forth GT · Broughton Street

Centre the map on a street and rotate it to face your intended direction. Choose the car icon or press the left face button on a gamepad in Chrome. The car keeps the map bearing and checks for space at the centre, then up to 12 metres away if needed. For the uphill Broughton Street demo, launch `?demo=car` or choose **Settings → Travel demos → Car** on Mac. You steer freely. It checks ground and obstacles but does not enforce lane rules or simulate traffic.

The car starts with the brakes and rear brake lights on. Apply forward or reverse to release the hold. If you were already panning or zooming with the gamepad, centre the stick and release the triggers first.

| Input | Action |
| --- | --- |
| W / ↑ | Drive forward |
| S / ↓ | Brake, then reverse |
| A / D or ← / → | Steer |
| Space | Brake to a stop |
| V | Switch between chase and right-hand driver views |
| Q / E | Look 90° left / right in the cabin or look back at the nose in chase view |
| [ / ] | Request a downshift / upshift |
| M | Return to the map |

With a [gamepad in Chrome or the Mac app](../../controllers/README.md), steer with the left stick and drive with the triggers. Use the bottom button to brake, the top button for the camera and the right stick to look around. The clock controls the street lighting. Try 23:00 in October.

In the cabin, hold Q or E or move the right stick to look through either side window. Release to face forward. The chase view looks straight along the centreline. Release the right stick to recentre after looking around. The steering keeps full lock at parking speeds and progressively reduces the available wheel angle at speed. Small analogue steering inputs have a softer response near centre.

On approaches to [courtyard passages](../../docs/sites.md), the car checks both bumpers as well as the wheel tracks. A mapped footpath can be wide enough to drive through. If a bend, low ceiling or post stops the car, reverse and adjust the approach.

### Handling and wind

In driving mode, use the settings sliders on the web or **Settings → Driving wind** on Mac. Speed ranges from calm to 30 m/s. The bearing is where the wind comes from, measured clockwise from north. For example, 270° pushes the car east. The wind is steady and simulated. It starts at zero. The desktop viewer remembers your selection.

The [shared Rust simulation](dynamics.rs) advances in steps of at most 1/120 second. The fictional GT weighs 1,420 kg and drives its rear wheels. It uses a single slip angle per axle, with separate grip limits for all four tyres. Brake force follows the load on each tyre as weight moves forwards. Heavy braking leaves some grip for steering and for damping small sideways movements. At parking speeds the model blends into a rolling constraint so that small steering inputs remain predictable.

Four road heights position the wheels. A damped spring model moves the body vertically, pitches it under acceleration and braking and rolls it in corners. Bumps affect the load on the tyres. The cockpit follows the body. The chase view stays centred and moves closer where mapped obstacles block the camera.

Air speed relative to the car determines drag, lateral wind force and downforce. The model assumes dry tyres and continuous road contact. It omits tyre temperature, independent wheel lock, airborne motion and crash deformation. The mass, torque curve, stiffnesses and aerodynamic coefficients are tuning choices for this car.

### Automatic gearbox

The [six-speed gearbox](transmission.rs) converts an RPM-dependent torque curve into wheel force through the selected ratio and final drive. Lifting off the accelerator adds engine braking above idle. The gearbox changes ratios automatically. Accelerating hard or climbing a hill holds each gear longer. The two simulated clutches trade load over 140 ms. The engine pitch and the rev counter follow the same RPM, including the drop during upshifts. The dashboard and speed readout show the selected gear. Hold the brake/reverse input until the car stops to engage reverse.

Tap LB to shift down or RB to shift up. The gearbox holds the request for three seconds, then resumes automatic selection. It ignores requests that would over-rev or lug the engine. At very low speed or near the rev limit the gearbox can intervene early.

The car has no forward speed cap or posted-limit enforcement. Tractive force falls with each upshift and tapers near the 6,900 rpm redline. The balance with aerodynamic drag, rolling resistance and gradient sets the attainable speed. The speedometer is calibrated to 160 mph. The digital readout shows actual speed independently of the dial range.

The [Rust controller](mod.rs) sets the steering angle, wheel rotation, brake light, engine pitch and volume. Drive uphill and downhill at similar speeds to hear the load change. Both viewers use the same periodic waveform, with smoothing during playback.

## Artwork

[model.py](model.py) creates the editable Blender scene and exterior and cabin review renders. It also exports the indexed [mesh](forth.json) used by both viewers. The [shader](paint.wgsl) rotates the wheels, steering wheel and needles, shades the body and draws a soft contact shadow. The bonnet, flanks, bumpers and rolled arch lips share a welded shell. The split spokes spin around recessed brake discs. Part 23 steers the front calipers without spinning them. The cockpit includes baked vertex occlusion, leather and metal trim, a pitched steering column, fixed paddles, a gear window and a second digital speed and RPM display. The two offsets in the mesh’s `cabin` array delimit the interior index range. Chase view skips that range while retaining the exterior and window glass. Keep the wheel pivot, column angle and instrument centres in sync between Blender and the shader.

Both viewers refresh two faces of a 320 px cube map each frame for the clear coat and glass. In the cockpit they also draw one 1536 × 512 rear view every frame for all three mirrors. The rear camera faces local +Z with a horizontal half-angle tangent of 0.88. The centre mirror reflects the driver’s sight line about its angled glass. The convex side mirrors sample wider views offset to each side. The cameras omit the car and fine street props. Sharing a viewpoint gives approximate parallax for objects near the vehicle. The windscreen blends a faint reflection and an approximation of the dashboard over the road.

The shared city shader applies dipped headlight beams and tail light spill to street surfaces at night. The beams follow the vehicle pitch and heading and do not cast separate shadows.

Run Blender 5.3.1 with a fresh output directory.

```sh
blender --background --factory-startup --python-exit-code 1 --python modes/car/model.py -- build/car-art
```

Review `front.png`, `side.png`, `nose.png`, `chase.png` and `driver.png`, keep the editable `Forth.blend` and previews under `data/edinburgh/blender/car/`, and place the reviewed text export in this folder. No Blender installation is needed at runtime. Vertices contain position in millimetres, normal scaled by 127, RGB and the animated part number.

For a native check after building, pass `--snapshot build/checks/car.ppm "Car chase" 2` or `--snapshot build/checks/cabin.ppm "Car driver" 2` after the city directory. Each check also drives forward for two seconds on the loaded street and fails if the car is blocked.
