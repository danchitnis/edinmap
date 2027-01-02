#[derive(Default)]
pub struct Adapter {
    pub connected: bool,
    armed: bool,
    buttons: i32,
    pub feedback: edinmap_travel::haptics::Feedback,
    rumbling: bool,
}
#[derive(Default)]
pub struct Controls {
    pub forward: f32,
    pub lift: f32,
    pub pitch: f32,
    pub fast: bool,
    pub select: Option<crate::interface::TravelChoice>,
    pub steer: f32,
    pub look: f32,
    pub brake: bool,
    pub view: bool,
    pub map: bool,
    pub shift: i8,
}

#[cfg(target_os = "macos")]
extern "C" {
    fn edinmap_gamepad(axes: *mut f32) -> i32;
    fn edinmap_rumble(strong: f32, weak: f32, seconds: f32, preview: bool);
    fn edinmap_set_rumble_enabled(allow: bool);
    fn edinmap_has_rumble() -> bool;
}
pub fn set_enabled(allow: bool) {
    #[cfg(target_os = "macos")]
    unsafe {
        edinmap_set_rumble_enabled(allow);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = allow;
}

#[cfg(any(test, target_os = "macos"))]
fn levels(strong: u8, weak: u8, strength: u8) -> [f32; 2] {
    [strong, weak].map(|v| f32::from(v.min(100)) * f32::from(strength.min(100)) / 10000.)
}

#[cfg(target_os = "macos")]
pub fn strength_control(ui: &mut egui::Ui, percent: &mut u8) {
    ui.horizontal(|ui| {
        ui.spacing_mut().slider_width = (ui.available_width() - 175.).clamp(65., 355.);
        ui.add(
            egui::Slider::new(percent, 0..=100)
                .suffix("%")
                .text("Strength"),
        );
        let available = unsafe { edinmap_has_rumble() };
        if ui
            .add_enabled(available && *percent > 0, egui::Button::new("Test"))
            .on_disabled_hover_text(if *percent == 0 {
                "Increase strength to test vibration"
            } else {
                "Connect a controller that supports vibration"
            })
            .clicked()
        {
            let [left, right] = levels(100, 67, *percent);
            unsafe { edinmap_rumble(left, right, 0.16, true) };
        }
    });
}

impl Drop for Adapter {
    fn drop(&mut self) {
        // Replacing the adapter on focus loss, disconnect or mode changes
        // also invalidates any pending engine startup.
        #[cfg(target_os = "macos")]
        if self.rumbling {
            unsafe { edinmap_rumble(0., 0., 0., false) };
        }
    }
}
impl Adapter {
    pub fn play(&mut self, pulse: edinmap_travel::haptics::Output, percent: u8) {
        self.rumbling = pulse.ms > 0;
        #[cfg(target_os = "macos")]
        unsafe {
            let [left, right] = levels(pulse.strong, pulse.weak, percent);
            edinmap_rumble(left, right, pulse.ms as f32 / 1000., false);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (pulse, percent);
    }
    #[cfg(target_os = "macos")]
    pub fn poll(&mut self) -> Controls {
        let mut axes = [0.; 8];
        // The bridge fills eight f32 channels, or returns -1 on disconnect.
        let buttons = unsafe { edinmap_gamepad(axes.as_mut_ptr()) };
        self.read(axes, buttons)
    }
    #[cfg(not(target_os = "macos"))]
    pub fn poll(&mut self) -> Controls {
        Controls::default()
    }

    pub(super) fn read(&mut self, axes: [f32; 8], buttons: i32) -> Controls {
        if buttons < 0 {
            *self = Self::default();
            return Controls::default();
        }
        self.connected = true;
        let [x, y, look, rt, lt, dx, dy, pitch] = axes;
        let dead = |v: f32| v.signum() * ((v.abs() - 0.16) / 0.84).clamp(0., 1.);
        let trigger = |v: f32| ((v - 0.04) / 0.96).clamp(0., 1.);
        let throttle = trigger(rt) - trigger(lt);
        let steer = if dx != 0. { dx } else { dead(x) };
        let forward = if dy != 0. { dy } else { dead(y) };
        let pressed = buttons & !self.buttons;
        self.buttons = buttons;
        if !self.armed {
            self.armed = buttons == 0
                && steer == 0.
                && forward == 0.
                && dead(look) == 0.
                && dead(pitch) == 0.
                && dead(x) == 0.
                && dead(y) == 0.
                && trigger(rt) == 0.
                && trigger(lt) == 0.;
            return Controls::default();
        }
        use crate::interface::TravelChoice::*;
        Controls {
            forward,
            lift: throttle,
            pitch: dead(pitch),
            fast: buttons & (8 | 16 | 64) != 0,
            select: match pressed {
                1 => Some(Walk),
                4 => Some(Drone),
                32 => Some(Car),
                16 => Some(Motorbike),
                _ => None,
            },
            steer,
            look: dead(look),
            brake: buttons & 1 != 0,
            map: pressed & 2 != 0,
            view: pressed & 4 != 0,
            shift: if buttons & 24 == 24 {
                0
            } else {
                ((pressed & 16 != 0) as i8) - ((pressed & 8 != 0) as i8)
            },
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strength_caps_preview_and_motion_and_zero_is_silent() {
        assert_eq!(levels(100, 67, 0), [0., 0.]);
        assert_eq!(levels(100, 0, 57), [0.57, 0.]);
        assert_eq!(levels(50, 20, 40), [0.2, 0.08]);
        for strength in 0..=100 {
            for motor in 0..=100 {
                let [left, right] = levels(motor, 100 - motor, strength);
                assert!(left.max(right) <= f32::from(strength) / 100.);
            }
        }
    }
    #[test]
    fn independent_flight_and_walking_axes() {
        let mut pad = Adapter::default();
        let axes = [-0.5, 0.58, 0.58, 0., 1., 0., 0., -0.58];
        assert_eq!(pad.read(axes, 8).lift, 0.);
        pad.read([0.; 8], 0);
        let c = pad.read(axes, 8);
        assert!(
            c.fast && c.forward > 0. && c.lift < 0. && c.pitch < 0. && c.look > 0. && c.steer < 0.
        );
        pad.read([0.; 8], -1);
        assert!(!pad.read(axes, 8).fast);
    }
    #[test]
    fn controls_require_neutral_and_switch_once_per_press() {
        let mut pad = Adapter::default();
        let axes = [0.04, 0., 0.5, 0.72, 0., 0., 0., 0.];
        assert_eq!(pad.read(axes, 4).lift, 0.);
        pad.read([0.; 8], 0);
        let state = pad.read(axes, 21);
        assert!(
            state.view
                && state.brake
                && state.shift == 1
                && state.steer == 0.
                && state.lift > 0.6
                && state.forward == 0.
                && state.look > 0.
        );
        let held = pad.read(axes, 21);
        assert!(!held.view && held.brake && held.shift == 0);
        assert!(pad.read(axes, 2).map);
        pad.read([0.; 8], -1);
        assert!(!pad.connected && pad.read(axes, 0).lift == 0.);
    }
}
