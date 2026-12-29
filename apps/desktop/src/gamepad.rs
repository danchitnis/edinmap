#[derive(Default)]
pub struct Adapter {
    pub connected: bool,
    armed: bool,
    buttons: i32,
}
#[derive(Default)]
pub struct Controls {
    pub forward: f32,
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
}
impl Adapter {
    #[cfg(target_os = "macos")]
    pub fn poll(&mut self) -> Controls {
        let mut axes = [0.; 7];
        // The bridge fills seven f32 channels, or returns -1 on disconnect.
        let buttons = unsafe { edinmap_gamepad(axes.as_mut_ptr()) };
        self.read(axes, buttons)
    }
    #[cfg(not(target_os = "macos"))]
    pub fn poll(&mut self) -> Controls {
        Controls::default()
    }

    fn read(&mut self, axes: [f32; 7], buttons: i32) -> Controls {
        if buttons < 0 {
            *self = Self::default();
            return Controls::default();
        }
        self.connected = true;
        let [x, y, look, rt, lt, dx, dy] = axes;
        let dead = |v: f32| v.signum() * ((v.abs() - 0.16) / 0.84).clamp(0., 1.);
        let trigger = |v: f32| ((v - 0.04) / 0.96).clamp(0., 1.);
        let throttle = trigger(rt) - trigger(lt);
        let steer = if dx != 0. { dx } else { dead(x) };
        let forward = if throttle != 0. {
            throttle
        } else if dy != 0. {
            dy
        } else {
            dead(y)
        };
        let pressed = buttons & !self.buttons;
        self.buttons = buttons;
        if !self.armed {
            self.armed = buttons == 0
                && steer == 0.
                && forward == 0.
                && dead(look) == 0.
                && trigger(rt) == 0.
                && trigger(lt) == 0.;
            return Controls::default();
        }
        Controls {
            forward,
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
    fn controls_require_neutral_and_switch_once_per_press() {
        let mut pad = Adapter::default();
        let axes = [0.04, 0., 0.5, 0.72, 0., 0., 0.];
        assert_eq!(pad.read(axes, 4).forward, 0.);
        pad.read([0.; 7], 0);
        let state = pad.read(axes, 21);
        assert!(
            state.view
                && state.brake
                && state.shift == 1
                && state.steer == 0.
                && state.forward > 0.6
                && state.look > 0.
        );
        let held = pad.read(axes, 21);
        assert!(!held.view && held.brake && held.shift == 0);
        assert!(pad.read(axes, 2).map);
        pad.read([0.; 7], -1);
        assert!(!pad.connected && pad.read(axes, 0).forward == 0.);
    }
}
