# Input controllers

## Mac app

Pair the controller with macOS and select the car or motorbike. The app reads extended gamepads through GameController while the driving window has focus. Centre both sticks and release the buttons and triggers to start. The driving controls follow the positions in the table below.

## Google Chrome

Gamepad input is available in a top-level Google Chrome tab. Embedded previews use keyboard, mouse and on-screen controls. Edinmap never opens USB devices directly.

Open the Edinburgh viewer in Chrome on localhost or HTTPS. Connect a gamepad, focus the page and press a button. Chrome may wait for that first interaction before exposing the pad. The map shows shortcuts and each travel mode shows its controls. Click the page once if Chrome has suspended audio.

Buttons follow Chrome's standard layout. The position is the same on different controllers even when the printed letters differ.

| Control              | Map                                               | Walk          | Drone           | Car and motorbike                                                |
| -------------------- | ------------------------------------------------- | ------------- | --------------- | ---------------------------------------------------------------- |
| Left stick or D-pad  | Pan                                               | Move          | Fly             | Steer, push forward or back to drive without triggers            |
| Right stick          | Orbit and tilt                                    | Look          | Turn and pitch  | Orbit in chase view or look around in the cockpit                |
| Right / left trigger | Zoom in / out                                     |               | Climb / descend | Accelerate / slow and reverse                                    |
| Bottom (A / ×)       | Walk South Bridge                                 |               |                 | Brake                                                            |
| Left (X / □)         | Drive from the map centre, facing the map bearing |               |                 |                                                                  |
| Top (Y / △)          | Fly over Old Town                                 |               | Face forward    | Change camera                                                    |
| Right (B / ○)        |                                                   | Return to map | Return to map   | Return to map                                                    |
| Left / right bumper  |                                                   | Run           | Boost           | Shift down / up, automatic selection resumes after three seconds |
| Left stick click     |                                                   | Run           | Boost           |                                                                  |

The [gamepad adapter](gamepad.ts) polls the current device by index, applies radial stick dead zones, and passes current and previous inputs to the viewer. It prefers standard mapping on initial connection. An unmapped controller uses the same numeric layout on a best-effort basis. Return the sticks to centre after switching tabs or closing a dialog. When disconnected, a focused page checks once per second for missed device events.

The [keyboard adapter](keyboard.ts) combines keys with analogue movement. The web map and travel controller assign actions to the input state and forward movement to the shared Rust modes. A new hardware adapter can emit the same control values without generating keyboard events.
