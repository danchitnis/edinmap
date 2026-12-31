//! Single-track sport motorcycle. SI units. Positive steering and lean go right.
use crate::{direction, Floor, Footprint, Frame, Input, Pose, TravelMode, Vec2, Vec3};
use glam::Quat;
use std::f32::consts::{PI, TAU};

pub(crate) const BIKE: Footprint = Footprint {
    half_width: 0.35,
    wheelbase: 1.43,
    step: 0.19,
    clearance: 0.30,
};
const LOCK: f32 = 0.49; // maximum fork angle in radians
fn steering_command(axis: f32) -> f32 {
    let stick = axis.clamp(-1., 1.);
    stick * (0.56 + 0.44 * stick * stick)
}
const MASS: f32 = 232.; // machine, fuel and rider
const G: f32 = 9.81;
const R: f32 = 0.315;
const RATIOS: [f32; 6] = [11.3, 8.9, 7.5, 6.55, 5.84, 5.2];

pub fn landing(
    focus: Vec2,
    yaw: f32,
    sample: impl Fn(Vec2, Option<f32>) -> Option<f32>,
) -> Option<Pose> {
    crate::place(&BIKE, focus, yaw, sample)
}

// One complete two-revolution firing cycle. A close pair of pulses followed
// by two wider gaps gives the V4 its own exhaust character at high revs.
pub fn tone(phase: f32) -> f32 {
    let mut v = 0.;
    for start in [0., 0.125, 0.48, 0.75] {
        let t = (phase - start).rem_euclid(1.);
        v += (-t * 17.).exp()
            * ((TAU * 6. * t).sin() + 0.42 * (TAU * 14. * t).sin() + 0.17 * (TAU * 25. * t).sin());
    }
    v * 0.69
}

// Damped response to a steering command, integrated at most 1/120 s at a time.
// Limit acceleration as well as velocity so a key press cannot start or
// reverse a bank at full roll rate.
#[derive(Default)]
struct Lean {
    angle: f32,
    rate: f32,
}
impl Lean {
    fn follow(&mut self, target: f32, response: f32, dt: f32) {
        let acceleration = response * (response * (target - self.angle) - 2. * self.rate);
        self.rate = (self.rate + acceleration.clamp(-24., 24.) * dt).clamp(-2.65, 2.65);
        self.angle += self.rate * dt;
    }
}

#[derive(Default)]
pub struct Motorbike {
    speed: f32,
    bank: Lean,
    torso: Lean,
    bars: f32,
    fork: f32,
    spin: f32,
    dive: f32,
    throttle: f32,
    gear: usize,
    shift_rpm: f32,
    grip_demand: f32,
    road: crate::haptics::WheelTravel,
    cut: f32,
    manual: f32,
    released: bool,
    cockpit: bool,
    inset: f32,
}
impl Motorbike {
    fn revs(&self, gear: usize) -> f32 {
        self.speed.max(0.) * RATIOS[gear] * 60. / (TAU * R)
    }
    fn select(&mut self, gear: usize) {
        if self.gear != gear && self.revs(gear) < 15500. {
            self.shift_rpm = self.revs(gear) - self.revs(self.gear);
            self.gear = gear;
            self.cut = 0.085;
        }
    }
    fn advance(&mut self, pose: Pose, input: Input, braking: bool, dt: f32) -> (f32, Vec2) {
        let v = self.speed;
        let axis = direction(pose.yaw);
        let wind = Vec2::new(input.wind.dot(axis), input.wind.dot(axis.perp()));
        let normal = G * pose.pitch.cos();
        // The rider moves first. A 0.45 m reach from hips to shoulders
        // allows about 10 cm of lateral shift at maximum lean.
        let command = steering_command(input.right);
        let max_curve = LOCK.tan() / BIKE.wheelbase;
        let demand = (v * v * max_curve).min(11.8) * command;
        let target = (demand / normal.max(1.)).atan() * (v.abs() / 4.).min(1.);
        let torso_target = 0.26 * target;
        self.torso.follow(torso_target, 17., dt);
        // Account for the rider's share of the combined centre of mass.
        // At equilibrium the total bank still gives the requested radius.
        const BODY_SHARE: f32 = 0.15;
        self.bank
            .follow(target - BODY_SHARE * torso_target, 10.5, dt);
        let balance = self.bank.angle + BODY_SHARE * self.torso.angle;

        // Blend from direct bar control to balance steering. Both tyres,
        // the rendered fork and the heading follow this same curvature.
        self.bars += (LOCK * command - self.bars) * (dt * 10.);
        let t = ((v.abs() - 2.) / 3.5).clamp(0., 1.);
        let blend = t * t * (3. - 2. * t);
        let balanced = (normal * balance.tan() / (v * v).max(1.)).clamp(-max_curve, max_curve);
        let curvature = (1. - blend) * self.bars.tan() / BIKE.wheelbase + blend * balanced;
        self.fork = (BIKE.wheelbase * curvature).atan();
        let yaw_rate = v * curvature;
        let lateral = v * yaw_rate;
        // Never spend the same tyre grip on cornering and on braking.
        let grip = ((normal * 1.32).powi(2) - lateral * lateral).max(0.).sqrt();
        self.cut = (self.cut - dt).max(0.);
        self.manual = (self.manual - dt).max(0.);
        self.throttle += (input.forward.clamp(0., 1.) - self.throttle) * (dt * 7.);
        if braking {
            self.throttle = 0.;
        }
        if v < 1. && self.gear > 0 {
            self.gear = 0;
        }
        if self.manual == 0. && self.cut == 0. {
            let rpm = self.revs(self.gear);
            if rpm > 10400. + 4200. * self.throttle {
                self.select((self.gear + 1).min(5));
            } else if rpm < 5100. + 2100. * self.throttle {
                self.select(self.gear.saturating_sub(1));
            }
        }
        let rpm = self.revs(self.gear);
        let torque = 112. - 44. * ((rpm - 11000.) / 11000.).powi(2);
        // Rear drive, clutch take-up, front lift and rear lift limits.
        let drive = if braking {
            -v.signum() * 10.7
        } else if input.forward < 0. {
            -1.8 // paddle backwards with feet, no reverse gear
        } else if self.cut > 0. || rpm > 15600. {
            0.
        } else {
            let wheel = torque * RATIOS[self.gear] * 0.94 / (MASS * R);
            (wheel * self.throttle).min(10.2) - (1. - self.throttle) * (rpm / 8000.).min(1.6)
        };
        self.grip_demand = drive.hypot(lateral) / (normal * 1.32).max(1.);
        let relative = Vec2::new(v, 0.) - wind;
        let air = 0.5 * 1.225 * relative.length() / MASS;
        let accel = drive.clamp(-grip, grip) - air * 0.32 * relative.x - G * pose.pitch.sin();
        let next = v + accel * dt;
        self.speed = if (braking && v * next <= 0.) || (!self.released && v == 0.) {
            0.
        } else {
            (next.signum() * (next.abs() - 0.014 * normal * dt).max(0.)).max(-1.25)
        };
        let dive = ((self.speed - v) / dt * 0.005).clamp(-0.06, 0.04);
        self.dive += (dive - self.dive) * dt * 12.;
        let yaw = pose.yaw + yaw_rate * dt;
        // Integrate the rear contact along its tangent, then recover the
        // midpoint of the axles used by the mesh and ground probes.
        let along = direction(pose.yaw + 0.5 * yaw_rate * dt);
        let centre_shift = (direction(yaw) - axis) * (0.5 * BIKE.wheelbase);
        let drift = (air * wind.y * 0.32).clamp(-0.32, 0.32) * (v.abs() / 6.).min(1.);
        (
            yaw,
            (along * self.speed * pose.pitch.cos() + along.perp() * drift) * dt + centre_shift,
        )
    }
}

impl TravelMode for Motorbike {
    fn change_view(&mut self) {
        self.cockpit = !self.cockpit;
    }
    fn shift(&mut self, d: i8) {
        if d == 0 {
            return;
        }
        self.select((self.gear as i8 + d.signum()).clamp(0, 5) as usize);
        self.manual = 3.;
    }
    fn tick(&mut self, mut pose: Pose, i: Input, floor: &Floor) -> Frame {
        let elapsed = i.dt.clamp(0., 0.1);
        let steps = (elapsed * 120.).ceil() as u32;
        let dt = elapsed / steps.max(1) as f32;
        if i.forward != 0. && !i.brake {
            self.released = true;
        }
        let braking = !self.released || i.brake || i.forward * self.speed < 0.;
        let mut blocked = false;
        let mut road_velocity = Vec2::ZERO;
        for _ in 0..steps {
            let (yaw, delta) = self.advance(pose, i, braking, dt);
            let mut p = pose.position + Vec3::new(delta.x, 0., delta.y);
            let Some(contact) = BIKE.support(p, yaw, floor) else {
                self.speed = 0.;
                self.throttle = 0.;
                self.bank = Lean::default();
                self.torso = Lean::default();
                self.bars = 0.;
                self.fork = 0.;
                self.dive = 0.;
                self.gear = 0;
                self.released = false;
                blocked = true;
                break;
            };
            road_velocity =
                road_velocity.max(self.road.sample(&BIKE, &contact, pose, self.speed * dt, dt));
            p.y = contact.height;
            pose = Pose {
                position: p,
                yaw,
                pitch: contact.grade.atan(),
            };
            self.spin = (self.spin + self.speed * dt / R) % TAU;
        }
        let grade = pose.pitch.tan();
        let rotation = Quat::from_rotation_y(-pose.yaw) * Quat::from_rotation_x(pose.pitch);
        let glance = i.turn.clamp(-1., 1.);
        let lean = self.bank.angle;
        let shift = 0.45 * self.torso.angle.sin();
        let head_bank = 0.32 * lean;
        let angle = glance * PI;
        let mut inset = 0.;
        let (offset, yaw, pitch) = if self.cockpit {
            // Match the rider shader. Move the neck with the shoulders,
            // then stabilise the head around the neck, not the tyre axis.
            let neck =
                Quat::from_rotation_x(self.dive) * Vec3::new(0., 1.19, -0.055) + Vec3::X * shift;
            let head = Quat::from_rotation_z(-lean) * neck
                + Quat::from_rotation_z(-head_bank)
                    * Quat::from_rotation_x(self.dive)
                    * (Vec3::Y * 0.10);
            (head, glance * 1.21, -0.265 + self.dive)
        } else {
            let behind = -direction(pose.yaw + angle);
            for d in [1.35, 2.35, 3.35, 4.35] {
                let q = Vec2::new(pose.position.x, pose.position.z) + behind * d;
                let y = pose.position.y - d * grade * angle.cos();
                if floor(q, y).is_none_or(|h| h > y + 0.9) {
                    inset = 4.35 - (d - 0.75);
                    break;
                }
            }
            self.inset = inset.max(self.inset - elapsed * 5.);
            let near = self.inset / 3.75;
            (
                Quat::from_rotation_y(-angle)
                    * Vec3::new(0., 1.94 + 0.95 * near, 4.35 - self.inset),
                angle,
                -0.175 - 0.73 * near * near,
            )
        };
        let eye = Pose {
            position: pose.position + rotation * offset,
            yaw: pose.yaw + yaw,
            pitch: pose.pitch + pitch,
        };
        let rpm = self
            .revs(self.gear)
            .max(1750. + self.throttle * 3100.)
            .min(15800.);
        let load = if self.cut > 0. { 0. } else { self.throttle };
        Frame {
            body: pose,
            drive: crate::DriveTelemetry {
                load,
                grip_demand: self.grip_demand,
                shift_rpm: std::mem::take(&mut self.shift_rpm),
                shifting: self.cut > 0.,
                road_velocity,
                motorcycle: true,
                ..Default::default()
            },
            eye,
            grade,
            blocked,
            speed: self.speed,
            gear: if self.speed < 0. {
                -1
            } else {
                self.gear as i8 + 1
            },
            rpm,
            engine: [rpm / 120., 0.23 + 0.39 * load + rpm * 0.000008],
            fov_degrees: if self.cockpit { 79. } else { 56. },
            animation: [
                self.fork,
                self.spin,
                braking as u8 as f32,
                self.cockpit as u8 as f32,
            ],
            suspension: [shift, self.dive, lean, head_bank],
            settling: lean.abs() > 0.001
                || self.bank.rate.abs() > 0.001
                || self.torso.angle.abs() > 0.001
                || self.torso.rate.abs() > 0.001
                || (self.bars - LOCK * steering_command(i.right)).abs() > 0.001
                || self.dive.abs() > 0.001
                || (!self.cockpit && self.inset > inset),
            ..Default::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cockpit_turn_starts_with_rider_motion_not_a_roll_about_the_screen() {
        for side in [-1., 1.] {
            let mut bike = Motorbike {
                speed: 15.,
                released: true,
                cockpit: true,
                ..Default::default()
            };
            let mut pose = Pose::default();
            let mut last = 0.;
            for step in 0..60 {
                let i = Input {
                    dt: 1. / 60.,
                    right: if step < 8 { side } else { 0. },
                    ..Default::default()
                };
                let f = bike.tick(pose, i, &|_, _| Some(0.));
                let local = Quat::from_rotation_y(f.body.yaw) * (f.eye.position - f.body.position);
                let bank = side * f.suspension[2];
                if step == 0 {
                    assert!(
                        (0.0..0.012).contains(&(side * local.x)),
                        "first frame eye offset {} m",
                        local.x
                    );
                    assert!(bank > 0. && side * f.body.yaw > 0.);
                }
                if step == 5 {
                    // Top-centre vertex of the windscreen in the Blender mesh.
                    let glass = Quat::from_rotation_z(-f.suspension[2])
                        * Quat::from_rotation_x(f.suspension[1])
                        * Vec3::new(0., 1.231, -0.762);
                    let view = Quat::from_rotation_z(f.suspension[3])
                        * Quat::from_rotation_x(-f.eye.pitch)
                        * (glass - local);
                    assert!(
                        side * view.x < -0.035,
                        "windscreen stuck at eye centre: {view:?}"
                    );
                    assert!(side * f.suspension[0] > 0.035 && side * f.suspension[3] > 0.);
                }
                assert_eq!(f.eye.yaw, f.body.yaw);
                assert!((bank - last).abs() < 0.05 && bank >= -0.001);
                last = bank;
                pose = f.body;
            }
            assert!(last < 0.002 && side * pose.yaw < 0.15);
        }
    }

    #[test]
    fn fork_tracks_the_turn_continuously_from_rest_through_walking_speed() {
        let mut bike = Motorbike {
            cockpit: true,
            ..Default::default()
        };
        let mut pose = Pose::default();
        let mut fork = 0.;
        for step in 0..180 {
            let speed = bike.speed;
            let i = Input {
                dt: 1. / 120.,
                right: 1.,
                forward: if step < 60 { 0. } else { 1. },
                ..Default::default()
            };
            let f = bike.tick(pose, i, &|_, _| Some(0.));
            if step < 60 {
                assert_eq!(f.body.yaw, 0.);
                assert_eq!(f.eye.position.x, 0.);
                assert_eq!(f.suspension[2], 0.);
            } else {
                assert!((f.animation[0] - fork).abs() < 0.02);
                let turn = speed * i.dt * f.animation[0].tan() / BIKE.wheelbase;
                assert!((f.body.yaw - pose.yaw - turn).abs() < 1e-6);
                let rear = |p: Pose| {
                    Vec2::new(p.position.x, p.position.z) - 0.5 * BIKE.wheelbase * direction(p.yaw)
                };
                let side = direction((pose.yaw + f.body.yaw) * 0.5).perp();
                assert!((rear(f.body) - rear(pose)).dot(side).abs() < 1e-6);
            }
            fork = f.animation[0];
            pose = f.body;
        }
        assert!(bike.speed > 6. && pose.yaw > 0.);
    }

    #[test]
    fn leans_into_a_turn_then_stands_up_on_the_brakes() {
        for side in [-1., 1.] {
            let mut bike = Motorbike::default();
            let mut pose = Pose::default();
            let mut top = 1;
            for step in 0..780 {
                let input = Input {
                    dt: 1. / 60.,
                    forward: if step < 360 { 1. } else { 0. },
                    right: if (300..360).contains(&step) { side } else { 0. },
                    brake: step >= 360,
                    ..Default::default()
                };
                let f = bike.tick(pose, input, &|_, _| Some(0.));
                top = top.max(f.gear);
                pose = f.body;
                assert!(!f.blocked && f.speed >= 0. && f.rpm <= 15800.);
                if step == 359 {
                    assert!(side * pose.yaw > 0.05 && side * f.suspension[2] > 0.6);
                }
                if step == 390 {
                    assert!(f.suspension[1] < -0.02);
                }
            }
            assert!(top >= 3 && bike.speed == 0. && bike.bank.angle.abs() < 0.001);
        }
    }
    #[test]
    fn partial_stick_never_demands_full_lean_at_speed() {
        for speed in [15., 35., 58.] {
            let mut bike = Motorbike {
                speed,
                released: true,
                ..Default::default()
            };
            for _ in 0..90 {
                bike.advance(
                    Pose::default(),
                    Input {
                        right: 0.2,
                        ..Default::default()
                    },
                    false,
                    1. / 120.,
                );
            }
            assert!((0.1..0.18).contains(&bike.bank.angle));
        }
    }

    #[test]
    fn v4_audio_is_bounded_and_tracks_shifting() {
        let mut peak = 0_f32;
        for i in 0..2048 {
            let t = i as f32 / 2048.;
            let value = tone(t);
            assert!((value - tone(t + 1.)).abs() < 0.0001);
            peak = peak.max(value.abs());
        }
        assert!(peak > 0.4 && peak < 1.);
        let mut bike = Motorbike {
            speed: 26.,
            released: true,
            ..Default::default()
        };
        let i = Input {
            dt: 1. / 60.,
            forward: 1.,
            ..Default::default()
        };
        let a = bike.tick(Pose::default(), i, &|_, _| Some(0.));
        bike.shift(1);
        let b = bike.tick(a.body, i, &|_, _| Some(0.));
        assert!(b.engine[0] < a.engine[0] && b.engine[1] < a.engine[1]);
        assert_eq!(b.engine[0], b.rpm / 120.);
    }

    #[test]
    fn placement_cockpit_and_obstacles() {
        let mut m = Motorbike::default();
        let p = landing(Vec2::ZERO, 0., |q, _| (q.x.abs() < 0.4).then_some(3.)).unwrap();
        let i = Input {
            dt: 0.05,
            ..Default::default()
        };
        let floor = |q: Vec2, _| (q.y > -2.).then_some(3.);
        let chase = m.tick(p, i, &floor);
        m.change_view();
        let cockpit = m.tick(p, i, &floor);
        assert!(chase.eye.position.z > 3. && cockpit.eye.position.z < 0.);
        assert_eq!(cockpit.body.position, p.position);
        let mut pose = p;
        for _ in 0..30 {
            let f = m.tick(pose, Input { forward: 1., ..i }, &floor);
            pose = f.body;
            if f.blocked {
                assert_eq!(f.speed, 0.);
                return;
            }
        }
        panic!("rode through obstruction");
    }
}
