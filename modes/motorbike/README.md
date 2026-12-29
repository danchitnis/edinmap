# Sport motorbike

Centre the map on a street and rotate it to face along the road. Choose **Ride a motorbike** between the car and the bicycle. For a quick ride, open **Settings → Travel demos** on Mac or use `?demo=motorbike` on the web.

| Action                                   | Keyboard       | Gamepad in Chrome and macOS |
| ---------------------------------------- | -------------- | --------------------------- |
| Accelerate                               | W              | Right trigger               |
| Slow down, then back up at walking speed | S              | Left trigger                |
| Brake and hold                           | Space          | Bottom button               |
| Steer and lean                           | A / D or ← / → | Left stick                  |
| Look around                              | Q / E          | Right stick                 |
| Shift down / up                          | [ / ]          | Left / right bumper         |
| Switch chase and cockpit                 | V              | Top button                  |
| Return to map                            | M              | Right button                |

The bike starts with the brake on. The six-speed gearbox shifts automatically. A manual shift holds the gear for three seconds, with over-rev protection and a return to first near a stop. The cockpit shows road speed in mph, selected gear, an RPM strip and shift lights. The left and right mirrors show separate sides of a live rear-facing view. Both sample one wide camera near the centre of the bike, so their views overlap near the middle of the road. The engine synthesizes four uneven firing pulses per two crank revolutions.

The [motorbike simulation](mod.rs) has its own steering, drive and braking model. At low speed it follows the front wheel. At speed the rider moves into a lean, with turn rate determined by lean angle and road speed. Braking and acceleration use the grip left after cornering. The rider shifts their shoulders into a bend as the chassis builds lean. The cockpit follows the rider’s head, which banks by 32% of the chassis angle. The chase camera keeps a level horizon. The front wheel and heading use the same turn radius, with the rear tyre tracking the road along the bike’s centreline. The 232 kg combined mass, 1.43 m wheelbase, torque curve, grip and gear ratios are tuning choices for a fictional race bike. The model assumes continuous tyre contact and rider balance. It does not simulate falls or airborne motion.

## ALBA R7 model

The [Blender source](../../tools/motorbike/model.py) exports the editable scene, three studio renders and an indexed mesh with baked ambient occlusion. To regenerate with Blender 5.3, run the following from the repository root.

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/motorbike/model.py -- build/checks/motorbike/model
```

Review the renders before updating [motorbike.json](../../shared/models/motorbike/motorbike.json). The [vehicle shader](../../shared/shaders/motorbike.wgsl) animates both wheels, steering, brake dive and lean. The rider shifts weight into the turn and counter-tilts the helmet. The paint, visor, carbon and metals sample the city around the bike. Both renderers use the same six-face reflection map and 1536 × 512 rear camera arrangement as the car.

The last vertex field packs the joint ID in bits 0–3, the surface finish in bits 4–7 and the ambient occlusion sample weight above bit 7. Keep the wheel pivots, mirror centres and instrument dimensions in sync with the shader. The transparent windscreen is exported last so that it blends over the assembled cockpit.
