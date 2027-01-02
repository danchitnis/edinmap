# Input controllers

## Controller vibration

While driving a car or riding a motorbike, open **Settings** on Mac or **Driving settings** on the web. Use **Expand** for more room and **Restore** to return to the previous size. On Mac you can also drag a corner.

**Controller vibration** is on by default at **100% Strength** on Mac and web. The slider limits both motors from 0% to 100%. **Test** plays one 160 ms effect at the selected strength. Changing strength cancels the current effect. Setting it to zero or clearing **Controller vibration** silences both gameplay and Test. Each viewer remembers its own settings. Resetting a travel mode on the web leaves the controller preference alone.

If **Test** is disabled, check that strength is above zero and connect a controller that supports vibration. In a browser, focus the page and press a controller button to make it visible to the browser. Some browsers support input only.

| Mode                            | Feedback                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| Car and Motorbike               | Brief gear changes, hard braking, loss of grip, kerbs, entering rough ground and collisions |
| Walking, Drone, Map and Cycling | No vibration                                                                                |

The [driving simulation](../modes/haptics.rs) uses the change in shaft speed during an accepted shift, braking deceleration and tyre force demand. Wheel travel and mapped surface changes trigger impacts. Sustained throttle, cruising, coasting and staying on rough ground are quiet between events. Driving effects last 70–145 ms.

Mac uses separate grip players when supported. A one-sided kerb strike can activate just that grip. The browser requests dual rumble when available. Controllers with a single output receive the stronger channel. Motor response varies by device, and low settings can be below the motor’s starting threshold.

Each effect has a finite duration capped at 200 ms. Mac also schedules an explicit stop, cancels queued effects and requests engine shutdown on focus loss or exit. The web viewer requests a reset on blur or page hide. Controller input remains available without vibration.

## Mac app

Pair a Bluetooth Xbox controller or another compatible gamepad with macOS. The focused viewer reads extended gamepads through Apple's GameController framework. Centre both sticks and release buttons and triggers after connecting or changing mode.

Pan with the **left stick or D-pad**, orbit and tilt with the **right stick**, and zoom in or out with **RT/LT**. Aim the centre marker at your starting point. Press **A** to walk, **X** to drive, **Y** to fly or **RB** to ride a motorbike. The car and motorbike start facing the map bearing. **B** returns to the map. Cycling keeps its own route editor and trainer controls.

## Web

Use a top-level browser tab with WebGPU and the Gamepad API. The viewer recognises Chrome, Edge, Safari and Firefox when those APIs are available. Embedded previews use keyboard, mouse and on-screen controls. Edinmap never opens USB devices directly.

Open the Edinburgh viewer on localhost or HTTPS. Connect a gamepad, focus the page and press a button. Chrome may wait for that first interaction before exposing the pad. The map shows shortcuts and each travel mode shows its controls. Click the page once if Chrome has suspended audio.

Both apps use the standard Xbox button positions. The map column below describes the web shortcuts. The position is the same on different controllers even when the printed letters differ.

| Control              | Map                                               | Walk          | Drone           | Car and motorbike                                                |
| -------------------- | ------------------------------------------------- | ------------- | --------------- | ---------------------------------------------------------------- |
| Left stick or D-pad  | Pan                                               | Move          | Fly             | Steer, push forward or back to drive without triggers            |
| Right stick          | Orbit and tilt                                    | Look          | Turn and pitch  | Orbit in chase view or look around in the cockpit                |
| Right / left trigger | Zoom in / out                                     |               | Climb / descend | Accelerate / slow and reverse                                    |
| Bottom (A / ×)       | Walk South Bridge                                 |               |                 | Brake                                                            |
| Left (X / □)         | Drive from the map centre, facing the map bearing |               |                 |                                                                  |
| Top (Y / △)          | Fly over Old Town                                 |               | Face forward    | Change camera                                                    |
| Right (B / ○)        |                                                   | Return to map | Return to map   | Return to map                                                    |
| Left / right bumper  | Right bumper starts the motorbike                 | Run           | Boost           | Shift down / up, automatic selection resumes after three seconds |
| Left stick click     |                                                   | Run           | Boost           |                                                                  |

The [gamepad adapter](gamepad.ts) polls the current device by index, applies radial stick dead zones, and passes current and previous inputs to the viewer. It prefers standard mapping on initial connection. An unmapped controller uses the same numeric layout on a best-effort basis. Return the sticks to centre after switching tabs or closing a dialog. When disconnected, a focused page checks once per second for missed device events.

The [keyboard adapter](keyboard.ts) combines keys with analogue movement. The web map and travel controller assign actions to the input state and forward movement to the shared Rust modes. A new hardware adapter can emit the same control values without generating keyboard events.
