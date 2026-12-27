# Edinmap travel modes

Start with a demo in Edinburgh. Each folder contains the Rust controller and a `demo.json` starting pose. In the Mac app open Settings → Travel demos. For the web viewer start the [local map](../README.md) and add the query below to its URL.

| Folder | Web query | Start | Try it |
| --- | --- | --- | --- |
| [Walking](walking/) | `?demo=walk` | South Bridge | Walk with WASD, run with Shift and check the gradient. C opens the phone. |
| [Drone](drone/) | `?demo=drone` | Above Old Town | Fly with WASD, change altitude with Q/E and turn with the arrow keys. Drag to look around and press F to face forward. |
| [Car](car/) | `?demo=car` | Broughton Street | Accelerate with W, reverse with S, steer with A/D and brake with Space. V switches cameras. The gearbox shifts automatically. Tap [ or ] to shift down or up. |

Chrome also accepts [gamepad controls](../controllers/README.md) for the map and all three demos. Press M to return to the map. The map rail starts travel at the selected location. The car button and gamepad drive shortcut use the map bearing. Only the explicit car demo starts on Broughton Street. An initial click, key or pad gesture may be needed for browser audio.

## Build once for each target

Install Rust with the `wasm32-unknown-unknown` target. For a standard rustup installation use `rustup target add wasm32-unknown-unknown`. If the checkout already uses a private toolchain, install the target there from the repository root.

```sh
RUSTUP_HOME="$PWD/.city-cache/rustup" CARGO_HOME="$PWD/.city-cache/cargo" \
  .city-cache/cargo/bin/rustup target add wasm32-unknown-unknown
npm run travel
tools/cargo.sh build --locked --release
```

The web dev, test and build commands compile the Rust library automatically. During live editing, run `npm run travel` after changing Rust. The generated module under `build/travel/` stays out of Git. Both viewers need [city data](../docs/city.md). The [desktop build](../docs/desktop.md) uses the same map edition and plays audio through Core Audio on macOS.

## Ownership

The standalone [API crate](api/lib.rs) has no viewer or city dependency. A mode implements `TravelMode`. The [registry](lib.rs) creates the controller. Dropping it discards its state. The desktop app calls Rust directly and the browser uses [a WebAssembly adapter](runtime.ts).

| Owner | Responsibilities |
| --- | --- |
| Map and API | Stream city data using the shared visibility distance, own the current pose, answer surface queries, check ground contact and return height and grade. Apply the new pose and keep the camera in the supported world. |
| Mode | Interpret input, compute movement, choose camera offsets and animation, and supply model data, shading and sound behaviour. |
| Viewer | Collect keyboard, pointer and stick events, show controls, execute GPU draws, play audio and release resources on exit. |

One example is the car climbing Broughton Street. The controller integrates acceleration and steering in small steps. For each proposed position it calls `Footprint::contact` with its own dimensions. The map checks the road beneath the centre and both axles. A missing surface stops the move. The height difference gives a signed slope which changes acceleration, model pitch, camera and engine load.

Coordinates are local metres with X east, Y up and Z south. Yaw is clockwise from north, pitch is positive uphill and both use radians. Input time is in seconds. The optional wind velocity defaults to zero and uses east and south components in metres per second. The car returns suspension and wheel offsets separately from its ground pose so that visual body motion cannot change the floor selected on bridges. The demo format is `[x, y, z, yaw, pitch]`. Flight uses absolute altitude. Walking supplies the intended level at a crossing. The car resolves the ground on entry.

## Contribute a mode

1. Add `modes/<id>/mod.rs` and `demo.json`. Use the API crate and keep imports of app and Edinburgh code out of the controller. A future separate crate can use a path dependency on `edinmap-travel-api`.
2. Implement `tick` and optionally `change_view` or `shift`. Use the previous floor height when probing a bridge. Return a frame with the accepted body pose, camera, speed and other outputs. [Walking](walking/mod.rs) shows sliding around obstacles. [Driving](car/mod.rs) shows a persistent controller.
3. Register the mode in `lib.rs`, the WebAssembly entry table in `wasm.rs` and the matching names in `runtime.ts`. The browser consumes a borrowed frame valid until the next tick. Keep the layout in sync on each side of this boundary.
4. Add artwork and a label to `shared/icons.json` and `shared/interface.json`. Connect the entry, exit and demo to the [web controller](../apps/web/map/travel.ts) and the [desktop navigation](../apps/desktop/src/navigation.rs), event loop and controls. New visual or audio capabilities need adapters in each viewer. Modes are compiled into the apps.
5. Add Rust tests beside the mode. Extend [the native trace](examples/trace.rs) and [browser replay](../tools/travel-check.ts), then check the actual Edinburgh demo in both viewers. Switch away with a key held and check for stale input, camera state and sounds.

## Verify

```sh
npm run test:fixtures
node tools/travel-check.ts
tools/cargo.sh test --manifest-path ../../modes/Cargo.toml --workspace --locked --release
PUBLIC_CITY_PILOT=1 npm run test:e2e -- tests/travel.spec.ts tests/interface.spec.ts tests/phone.spec.ts tests/walkProfile.spec.ts tests/share.spec.ts
```

The trace compares body and eye coordinates, heading, speed, slope, gear, RPM and engine controls every second for two seconds on foot and in flight and seven seconds in the car. Each numeric field must differ by less than 0.01 in its own units. The city replay in `tools/ci-offline.sh` separately checks real surface samples.
