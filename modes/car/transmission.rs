// Six-speed automated manual. The next ratio takes load while the previous
// clutch releases. The wheels keep driving during the short handover.
const RATIOS: [f32; 6] = [3.82, 2.64, 1.98, 1.49, 1.10, 0.80];
const FINAL_DRIVE: f32 = 4.5;
const SHIFT_TIME: f32 = 0.14;
const IDLE: f32 = 960.;
const LIMIT: f32 = 6900.;
pub(super) const RADIUS: f32 = 0.326;

#[derive(Default)]
pub(super) struct Transmission {
    selected: usize,
    previous: usize,
    elapsed: f32,
    hold: f32,
    reverse: bool,
    pub shift_rpm: f32,
}

fn road_rpm(speed: f32, ratio: f32) -> f32 {
    speed.abs() * (60. * FINAL_DRIVE / (std::f32::consts::TAU * RADIUS)) * ratio
}

impl Transmission {
    pub fn shifting(&self) -> bool {
        self.previous != self.selected && self.elapsed < SHIFT_TIME
    }

    pub fn gear(&self) -> i8 {
        if self.reverse {
            -1
        } else {
            self.selected as i8 + 1
        }
    }

    fn engage(&mut self, next: usize, speed: f32) {
        self.shift_rpm = road_rpm(speed, RATIOS[next] - RATIOS[self.selected]);
        self.previous = self.selected;
        self.selected = next;
        self.elapsed = 0.;
    }

    pub fn paddle(&mut self, speed: f32, direction: i8) {
        if speed <= 0. || self.elapsed < SHIFT_TIME || direction == 0 {
            return;
        }
        let next = self
            .selected
            .saturating_add_signed(direction.signum() as isize);
        if let Some(&ratio) = RATIOS.get(next) {
            if next != self.selected && (1100.0..LIMIT).contains(&road_rpm(speed, ratio)) {
                self.engage(next, speed);
                self.hold = 3.;
            }
        }
    }

    pub fn stop(&mut self) {
        self.selected = 0;
        self.previous = 0;
        self.hold = 0.;
        self.elapsed = SHIFT_TIME;
    }

    // A smooth crossfade between the two shafts also rev-matches downshifts.
    fn ratio(&self) -> f32 {
        if self.reverse {
            return 3.5;
        }
        let t = (self.elapsed / SHIFT_TIME).min(1.);
        RATIOS[self.previous]
            + (RATIOS[self.selected] - RATIOS[self.previous]) * t * t * (3. - 2. * t)
    }

    pub fn rpm(&self, speed: f32, throttle: f32) -> f32 {
        // Clutch slip on launch, then lock the engine to wheel speed.
        road_rpm(speed, self.ratio())
            .max(IDLE + throttle * 680.)
            .min(LIMIT)
    }

    /// Signed wheel force in newtons after clutch and final drive.
    pub fn advance(&mut self, dt: f32, speed: f32, throttle: f32, grade: f32) -> f32 {
        self.elapsed += dt;
        self.hold = (self.hold - dt).max(0.);
        if speed.abs() < 0.05 {
            self.stop();
            if throttle != 0. {
                self.reverse = throttle < 0.;
            }
        } else {
            self.reverse = speed < 0.;
        }
        if !self.reverse && self.elapsed >= SHIFT_TIME {
            let rpm = road_rpm(speed, RATIOS[self.selected]);
            let demand = (throttle.abs() + grade.max(0.) * 1.8).min(1.);
            let auto = self.hold == 0. && self.elapsed >= 0.38;
            // Separated shift points prevent hunting at a steady throttle.
            let up = rpm >= LIMIT - 150. || (auto && throttle > 0. && rpm > 2120. + 2180. * demand);
            let down = rpm < 1050. || (auto && rpm < 1180. + 1390. * demand);
            if up && self.selected + 1 < RATIOS.len() {
                self.engage(self.selected + 1, speed);
            } else if down && self.selected > 0 {
                self.engage(self.selected - 1, speed);
            }
        }
        // Torque in N·m at the crank. Model throttle response and clutch
        // handover independently of the gear displayed on the dash.
        let t = (self.elapsed / SHIFT_TIME).min(1.);
        let transfer = 1. - 0.15 * 4. * t * (1. - t);
        let ratio = self.ratio();
        let rpm = self.rpm(speed, throttle.abs());
        let torque = torque_curve(rpm) * ((LIMIT - rpm) / 450.).clamp(0., 1.);
        let reduction = ratio * FINAL_DRIVE * 0.90 / RADIUS;
        let clutch = ((road_rpm(speed, ratio) - IDLE) / 400.).clamp(0., 1.);
        // Pumping losses taper out as the clutch opens near idle.
        let overrun = (8. + 0.003 * rpm) * clutch * (1. - throttle.abs());
        (throttle * torque - speed.signum() * overrun) * reduction * transfer
    }
}

fn torque_curve(rpm: f32) -> f32 {
    const CURVE: [(f32, f32); 6] = [
        (IDLE, 135.),
        (1650., 165.),
        (3000., 180.),
        (4800., 174.),
        (6200., 155.),
        (LIMIT, 130.),
    ];
    for &[(lo, a), (hi, b)] in CURVE.array_windows() {
        if rpm <= hi {
            return a + (b - a) * (rpm - lo) / (hi - lo);
        }
    }
    0.
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paddle_hold_expires_and_unsafe_requests_are_ignored() {
        let mut gearbox = Transmission::default();
        gearbox.stop();
        gearbox.paddle(1., 1);
        assert_eq!(gearbox.gear(), 1);
        gearbox.paddle(7., 1);
        assert_eq!(gearbox.gear(), 2);
        for _ in 0..25 {
            gearbox.advance(0.1, 7., 1., 0.);
            assert_eq!(gearbox.gear(), 2);
        }
        gearbox.paddle(15., -1);
        assert_eq!(gearbox.gear(), 2);
        for _ in 0..7 {
            gearbox.advance(0.1, 7., 1., 0.);
        }
        assert_eq!(gearbox.gear(), 1);
    }
}
