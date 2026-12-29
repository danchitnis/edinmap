# Cycling

Choose **Bike** in the map rail to look straight down. The editor keeps the current location and bearing. When you switch from another travel mode, it brings a distant overview within 180 m so you can place points. Zoom in until street detail loads. The visibility slider is available in the editor and during the ride. Click in travel order, drag a numbered point to move it and Shift-click to remove it. **Undo** reverses one addition, deletion or complete drag. Dragging empty space pans the map.

**Snap to roads and paths** starts on. The editor uses roads, cycle lanes, cycle tracks, footpaths and off-road paths. A point placed on a mapped pavement can stay on the slab. Turn snapping off to place or move a point freely, then turn it back on for the next one. Existing points stay put.

Road clicks snap midway between the mapped kerbs of the selected carriageway. A median splits the two sides. The editor uses the street alignment where kerbs are missing or a junction opens into a cross street. The trace follows connected road bends and rounds turns. On fully snapped routes, the preview checks rider clearance and tries a small detour around short obstructions such as posts. The line shows slope in riding order. Green marks descents, blue marks level ground, and orange deepens to red on steeper climbs. Grey marks missing elevation data. Direct links across gaps are valid for confirmation. Add points around obstacles and avoid doubling straight back. The editor does not check traffic restrictions. The ride still stops at blocked or missing ground.

**Confirm route** locks the trace and places the camera behind the rider. Select **Ride demo** to set cadence with a slider. Alternatively, select **Connect KICKR**, choose a trainer, wait for fresh speed and cadence, then select **Start live**. Pairing alone sends no load. Web Bluetooth needs a compatible browser such as Chrome on localhost or HTTPS. The macOS app uses Core Bluetooth and requires Bluetooth permission.

The dashboard shows road speed in km/h, cadence, power, progress and signed grade. The slope chart samples the route at half-metre intervals up to five metres behind and ahead. Its centre dot marks the rider. Live watts come from the trainer. Demo watts are estimated. Road speed includes virtual gearing, inertia, freewheeling and braking before bends. The dashboard keeps the current gear ratio, chain and crank visible when the settings are closed. Crank motion follows cadence, the rear sprocket follows the selected ratio and wheel rotation follows distance.

- **ERG** is the default and starts at 30 W. Use the minus and plus buttons or **[** and **]** to change the target in 5 W steps up to 100 W. The trainer targets the selected power. Live road speed uses actual watts, including any excess at minimum resistance, with gravity, inertia, wind, rolling resistance and cornering limits. Demo rides use the target as estimated power. The displayed gear follows speed and smoothed cadence without limiting speed. Hills and gear changes do not send new power targets. Below 40 rpm the trainer returns to minimum resistance.
- **Virtual shifting** keeps the selected gear until you shift with **[** and **]**, the minus and plus buttons, or the gear panel. If the grade eases and the gear falls below the trainer minimum, the dashboard shows the minimum load. Lower ratios that would give no further relief are unavailable while pedalling under load. You can preselect a climbing gear while coasting.
- In Virtual shifting, toggle **Always select easiest gear** in the gear panel to follow the easiest available pair. The controller filters cadence over 1.1 seconds and smooths grade separately for shifting over roughly ten metres of travel. It waits for the same candidate for 1.5 seconds. After settling, it takes an easier gear with 4 W of headroom or moves to a harder gear when the current demand falls 3 W below the floor. It holds through descents and freewheeling. Returning to manual keeps the current gear.
- Open the gear panel for direct ring and cog selection and load diagnostics. The default 3×12 drivetrain uses 22, 36 and 52T rings and an 11–54T cassette. All 36 pairs are available for ERG speed matching. The 1×9 preset provides a 40T ring and an 11–38T cassette with estimated middle sprockets. Wheel circumference starts at 1,515 mm for 47-406 tyres. Pause to enter 9–12 distinct sprockets and a measured wheel circumference, or change the front rings, total mass, wind, drag, rolling resistance or virtual shifting inertia.
- Pause before disconnecting. Wait for the release indication to clear. If a load is unconfirmed, check the trainer. Press **M** to return to the map.

## Shared controller

The Rust crate depends only on [edinmap-travel-api](../api/lib.rs). It needs no city files, Bluetooth libraries, renderer or network. Both hosts use the same controller.

1. Feed local X/Z centre lines and full widths in metres through `Route::street` for roads and `Route::pathway` for other paths. Supply road and pavement polygon rings along the route with `Route::carriageway` and `Route::pavement`. Include holes for traffic islands. Use `add`, `remove`, `begin_drag`, `drag_to`, `end_drag` and `undo` to edit. Call `shade` with the floor sampler after edits. Read `pins()`, `path`, `colours` and `valid()` to draw and confirm.
2. Call `Ride::confirm` on a valid route. Keep the pins fixed until exit. Set `demo_rpm` or connect a transport and call `resume` with the live flag.
3. Call `tick` with frame duration, monotonic time in seconds, initial ground height and an API floor callback. It returns body and eye poses, grade, speed, cadence and four animation values in radians (crank, wheel, lean and steer). Missing ground pauses the ride. The camera and grade are smoothed independently of wheel contact. The slope estimate takes the median of two-metre gradients over the surrounding ten metres. A 0.55-second time constant smooths transitions while preserving sustained grades.
4. Feed timestamped FTMS and optional Cycling Power packets to `Trainer::packet`. If available, pass the read-only User Data weight characteristic (0x2A98, in units of 5 g) on connection. Service `poll` independently of rendering and write each returned command with response. Forward control point indications. Keep polling after `pause` until release is acknowledged or a warning appears. Call `lost` on unexpected disconnection.

[web](web/) contains the browser controls, Web Bluetooth adapter and WASM client. [macos](macos/) contains the egui panel and Objective-C transport. The parent hosts supply map projection, floor queries, rendering and lifecycle events. The travel facade re-exports the crate, exposes [WASM bindings](../wasm.rs) and links the native adapter via the desktop build script.

Virtual shifting and equivalent brake grade follow the KICKR CORE Gears demo under [its MIT licence](LICENSE-kickrcore). There is no runtime dependency on that checkout. The default combined bike and rider mass is 70 kg. With no wind, a rolling resistance coefficient of 0.004 and a wind resistance coefficient of 0.51 kg/m, holding 20 km/h takes about 59 W on level ground and 249 W on a 5% climb. Live motion uses the measured watts once. Only virtual shifting limits pedalling speed by the selected ratio.

In Virtual shifting the FTMS grade represents equivalent power at measured flywheel speed and can differ from the displayed slope. The controller estimates the trainer's braking force using its reported profile weight when available. Otherwise it assumes the selected system mass. The gear panel shows this assumption and compares requested torque with crank torque estimated from live watts and cadence. The app leaves the device profile unchanged.

Virtual shifting starts flat. At 40 rpm and above, the fixed-cog profile estimates minimum load as 5 N·m × 2π × rpm / 60. This is about 42 W at 80 rpm. The controller requests minimum resistance when virtual road demand reaches that floor and waits for 2 W of headroom before re-engaging simulation. Below 40 rpm it requests neutral simulation. The floor adds no extra force to the road model. In ERG, the selected target stays fixed even if it falls below the estimated minimum.

The controller skips identical commands and ignores changes under 0.10 percentage points from the last acknowledged trainer grade. It coalesces changes during pending writes and waits at least 100 ms after acknowledgement for routine changes. A shift meeting that threshold or an unload can go through immediately. A stale speed or cadence reading, a stalled ride, pause or finish requests the advertised minimum resistance when control is available. A dropped connection or missing acknowledgement can prevent confirmation.

## Core artwork

Edinmap owns the [Blender source](../../tools/cyclist/model.py), [exported mesh](../../shared/models/cycling/) and [shared shader](../../shared/shaders/cycling.wgsl). Blender exports an editable scene with a pedal cycle, two renders and the runtime mesh. The shader solves the knees and ankles and adds weight transfer in real time. Rebuild into a fresh output directory with Blender 5.3 and review the renders before replacing the mesh.

```sh
blender --background --factory-startup --python-exit-code 1 --python tools/cyclist/model.py -- build/checks/cyclist-export
```

## Checks

From the checkout root with the local toolchain and city pack installed, use a fresh directory for each native map check.

```sh
tools/cargo.sh test --release --offline --locked --manifest-path ../../modes/Cargo.toml --workspace
npm run travel
node tools/travel-check.ts
npm run test:e2e -- tests/cycling.spec.ts --project=chrome --headed --workers=1
tools/cargo.sh build --release --offline --locked
build/desktop/target/release/edinmap build/desktop/edinburgh --check-map build/checks/bike-run cycling
```

Live ERG requires the FTMS target power feature and a supported power range covering every 5 W target between 30 W and 100 W. The browser test simulates the trainer. It checks command ordering, live metrics and minimum resistance on pause. Physical pairing and brake response require a real trainer.
