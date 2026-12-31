//! Motion feedback shared by native and WebAssembly. Motor magnitudes are
//! perceptual gains, derived from the same physics steps as the displayed frame.
use crate::{direction, Contact, Footprint, Frame, Pose, Vec2};
use glam::Vec3Swizzles;

#[derive(Debug, PartialEq, Clone, Copy)]
pub struct Output {
    /// Heavy (left) and fine (right) motor levels, in percent.
    pub strong: u8,
    pub weak: u8,
    /// Duration in milliseconds. Zero stops both motors.
    pub ms: u16,
}
fn output(strong: u8, weak: u8, ms: u16) -> Output {
    Output { strong, weak, ms }
}

/// Relative wheel travel at the physics rate, including single-wheel kerb
/// strikes between rendered frames. Remove the climb on a steady incline.
#[derive(Default)]
pub(crate) struct WheelTravel {
    previous: Option<[f32; 4]>,
}
impl WheelTravel {
    pub fn sample(
        &mut self,
        footprint: &Footprint,
        contact: &Contact,
        pose: Pose,
        distance: f32,
        dt: f32,
    ) -> Vec2 {
        let Some(previous) = self.previous.replace(contact.wheels) else {
            return Vec2::ZERO;
        };
        if distance == 0. || dt <= 0. {
            return Vec2::ZERO;
        }
        let rise = contact.height - pose.position.y - distance * pose.pitch.sin();
        let pitch = 0.5 * footprint.wheelbase * (contact.grade - pose.pitch.tan());
        let mut peak = Vec2::ZERO;
        for (i, prev) in previous.iter().enumerate() {
            let axle = if i < 2 { pitch } else { -pitch };
            // FL, FR, RL, RR. Correct the shared pitch for each tyre track
            // so the opposite wheel climbing a kerb cannot tilt this track.
            let side = i % 2;
            let slope = (previous[side] - previous[side + 2]) / footprint.wheelbase;
            let residual = rise - distance * pose.pitch.cos() * slope;
            peak[side] = peak[side].max((residual + axle + contact.wheels[i] - prev).abs());
        }
        // Ignore sub-millimetre quantisation of projected city coordinates.
        (peak - Vec2::splat(0.00025)).max(Vec2::ZERO) / dt
    }
}

// The material codes match the city's 1 m land raster. Interpolate the
// perceived energy across contact patches, including a tyre on the verge.
fn texture(frame: &Frame, cover: impl Fn(Vec2, f32) -> u8) -> Vec2 {
    let bike = frame.drive.motorcycle;
    let footprint = if bike {
        &crate::motorbike::BIKE
    } else {
        &crate::car::FOOTPRINT
    };
    let along = direction(frame.body.yaw);
    let side = along.perp() * footprint.half_width;
    let mut sum = Vec2::ZERO;
    for offset in [-0.5, 0.5] {
        let d = offset * footprint.wheelbase;
        let axle = frame.body.position.xz() + along * d;
        let height = frame.body.position.y + frame.grade * d;
        let roughness = |p| match cover(p, height) {
            1 => 1.,           // grass
            4 => 0.58,         // paving
            0 | 6 | 7 => 0.78, // open terrain
            _ => 0.13,         // asphalt, crossings and unclassified decks
        };
        sum += if bike {
            Vec2::splat(roughness(axle))
        } else {
            Vec2::new(roughness(axle - side), roughness(axle + side))
        };
    }
    0.5 * sum
}

#[derive(Default)]
pub struct Feedback {
    blocked: bool,
    speed: f32,
    driving: bool,
    braking: bool,
    slipping: bool,
    road: Option<Vec2>,
    road_recovery: f32,
    stride: f32,
    flying: bool,
    boosted: bool,
}

impl Feedback {
    pub fn drive(
        &mut self,
        dt: f32,
        frame: &Frame,
        pad_input: bool,
        cover: impl Fn(Vec2, f32) -> u8,
    ) -> Option<Output> {
        // Keep listening through coasting and automatic downshifts. Steady
        // engine load, throttle, speed and road texture never drive a motor.
        let speed = frame.speed.abs();
        let previous = std::mem::replace(&mut self.speed, speed);
        self.driving |= pad_input;
        if !self.driving {
            return None;
        }
        if frame.blocked || speed == 0. {
            let hit = frame.blocked && !self.blocked && previous > 0.6;
            *self = Self {
                blocked: frame.blocked,
                ..Default::default()
            };
            if hit {
                let impulse = (previous / 12.).min(1.);
                return Some(output(
                    40 + (50. * impulse) as u8,
                    30 + (40. * impulse) as u8,
                    145,
                ));
            }
            return (previous > 0.).then_some(output(0, 0, 0));
        }
        self.blocked = false;
        let d = frame.drive;
        let braking = frame.animation[2] > 0.;
        let decel = ((previous - speed) / (dt.max(0.001) * 9.81)).clamp(0., 1.);
        let hard_brake = braking && previous > 3. && decel > 0.5 && !self.braking;
        self.braking = braking && (self.braking || hard_brake);

        // Hysteresis prevents repeated feedback at the tyre force limit.
        let lost_grip = !self.slipping && d.grip_demand >= 1. && speed > 4.;
        self.slipping = speed > 3. && (lost_grip || self.slipping && d.grip_demand > 0.75);

        let road = texture(frame, cover);
        let change = (road - self.road.replace(road).unwrap_or(road)).max(Vec2::ZERO);
        let hit = (d.road_velocity / 1.5).min(Vec2::ONE);
        let edge = if speed > 2. {
            change * 0.72
        } else {
            Vec2::ZERO
        };
        let shock = hit.max(edge);
        let strike = speed > 0.75 && shock.max_element() >= 0.30;
        let first_contact = strike && self.road_recovery <= 0.;
        // One impact per rough stretch. Both axles hitting the same kerb,
        // or repeated high samples, must not retrigger a continuous buzz.
        self.road_recovery = if strike {
            0.32
        } else {
            (self.road_recovery - dt).max(0.)
        };

        if hard_brake {
            return Some(output(
                (25. + 40. * decel) as u8,
                (18. + 30. * decel) as u8,
                105,
            ));
        }
        if d.shift_rpm != 0. {
            let mismatch = (d.shift_rpm.abs() / if d.motorcycle { 3200. } else { 1500. }).min(1.);
            let kick = 40. + 25. * mismatch + 8. * d.load;
            return Some(output(
                kick as u8,
                if d.shift_rpm < 0. { 10 } else { 18 },
                if d.shifting { 82 } else { 70 },
            ));
        }
        if first_contact {
            let heave = (d.heave_accel.abs() / 9.81).min(1.);
            let intensity = |v: f32| {
                if v < 0.20 {
                    0
                } else {
                    (20. + 45. * v + 10. * heave) as u8
                }
            };
            return Some(output(intensity(shock.x), intensity(shock.y), 95));
        }
        if lost_grip && !braking {
            return Some(output(
                18,
                (42. + 15. * (d.grip_demand - 1.).min(1.)) as u8,
                90,
            ));
        }
        None
    }

    pub fn walk(
        &mut self,
        _dt: f32,
        distance: f32,
        blocked: bool,
        running: bool,
    ) -> Option<Output> {
        let hit = blocked && !self.blocked;
        self.blocked = blocked;
        if blocked {
            self.stride = 0.;
            return hit.then_some(output(80, 52, 190));
        }
        self.stride += distance;
        let step = if running { 1.15 } else { 0.8 };
        if self.stride < step {
            return None;
        }
        self.stride %= step;
        Some(if running {
            output(68, 46, 150)
        } else {
            output(55, 37, 140)
        })
    }

    pub fn fly(&mut self, _dt: f32, speed: f32) -> Option<Output> {
        let moving = speed > if self.flying { 0.5 } else { 2. };
        let boosted = speed > if self.boosted { 27. } else { 32. };
        let effect = if boosted && !self.boosted {
            Some(output(55, 35, 110))
        } else if moving && !self.flying {
            Some(output(32, 22, 85))
        } else if !moving && self.flying {
            Some(output(0, 0, 0))
        } else {
            None
        };
        self.flying = moving;
        self.boosted = boosted;
        effect
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{enter, Input};
    fn asphalt(_: Vec2, _: f32) -> u8 {
        3
    }

    #[test]
    fn ordinary_acceleration_and_cruise_are_silent() {
        for fps in [30, 60, 120] {
            let mut f = Feedback::default();
            let mut frame = Frame::default();
            frame.drive.load = 1.;
            for i in 1..fps * 10 {
                frame.speed = (i as f32 / fps as f32 * 4.).min(18.);
                frame.rpm = 1200. + frame.speed * 200.;
                assert_eq!(f.drive(1. / fps as f32, &frame, true, asphalt), None);
            }
        }
    }
    #[test]
    fn brake_slip_and_rough_ground_only_fire_on_entry() {
        let mut f = Feedback::default();
        let mut frame = Frame {
            speed: 22.,
            ..Default::default()
        };
        let step = |f: &mut Feedback, frame: &Frame| f.drive(0.02, frame, true, asphalt);
        assert!(step(&mut f, &frame).is_none());
        frame.drive.grip_demand = 1.1;
        assert_eq!(step(&mut f, &frame).unwrap().ms, 90);
        for _ in 0..120 {
            assert!(step(&mut f, &frame).is_none());
        }
        frame.animation[2] = 1.;
        frame.speed -= 0.19;
        assert_eq!(step(&mut f, &frame).unwrap().ms, 105);
        for _ in 0..60 {
            frame.speed -= 0.19;
            assert!(step(&mut f, &frame).is_none());
        }
        frame.drive.road_velocity = Vec2::X;
        assert_eq!(step(&mut f, &frame).unwrap().ms, 95);
        for _ in 0..120 {
            assert!(step(&mut f, &frame).is_none());
        }
    }
    #[test]
    fn real_shifts_are_felt_even_when_coasting() {
        for id in ["car", "motorbike"] {
            let mut mode = enter(id).unwrap();
            let mut pose = Pose::default();
            let mut f = Feedback::default();
            let dt = 1. / 60.;
            let mut auto = false;
            let mut manual = false;
            let mut gear = 1;
            let mut previous = 0.;
            for i in 0..420 {
                let coast = auto && previous > 0.6;
                if coast && !manual {
                    mode.shift(1);
                }
                let frame = mode.tick(
                    pose,
                    Input {
                        dt,
                        forward: if coast { 0. } else { 1. },
                        ..Default::default()
                    },
                    &|_, _| Some(0.),
                );
                let level = f.drive(dt, &frame, !coast, asphalt);
                if frame.gear != gear {
                    assert!(frame.drive.shift_rpm < 0.);
                    let kick = level.unwrap();
                    assert!(
                        kick.strong >= 40 && kick.weak < 20 && kick.ms <= 82,
                        "{id} shift at {i}: {kick:?}"
                    );
                    if coast {
                        manual = true;
                        break;
                    }
                    auto = true;
                    previous = 0.;
                } else {
                    assert_eq!(frame.drive.shift_rpm, 0.);
                }
                pose = frame.body;
                gear = frame.gear;
                previous += dt;
            }
            assert!(auto && manual, "{id} must exercise both gear changes");
        }
    }

    #[test]
    fn wheel_contact_detects_a_single_tyre_bump_but_not_a_constant_grade() {
        for id in ["car", "motorbike"] {
            let run = |kerb: bool| {
                let mut mode = enter(id).unwrap();
                let mut pose = Pose {
                    pitch: 0.03_f32.atan(),
                    ..Default::default()
                };
                let mut peak = Vec2::ZERO;
                for _ in 0..150 {
                    let frame = mode.tick(
                        pose,
                        Input {
                            forward: 1.,
                            dt: 1. / 60.,
                            ..Default::default()
                        },
                        &|p, _| {
                            let bump = if kerb && p.x > 0. && (-6.2..-6.).contains(&p.y) {
                                0.055
                            } else {
                                0.
                            };
                            Some(-p.y * 0.03 + bump)
                        },
                    );
                    assert!(!frame.blocked);
                    pose = frame.body;
                    peak = peak.max(frame.drive.road_velocity);
                }
                peak
            };
            assert!(run(false).max_element() < 0.01);
            let right = run(true);
            assert!(right.y > 1. && right.x < 0.01, "{id} {right:?}");
        }
    }
    #[test]
    fn only_the_contacting_side_gets_the_kerb_or_verge() {
        let run = |velocity, verge: f32| {
            let mut frame = Frame {
                speed: 12.,
                ..Default::default()
            };
            let mut f = Feedback::default();
            assert!(f.drive(0.02, &frame, true, asphalt).is_none());
            frame.drive.road_velocity = velocity;
            let cover = |p: Vec2, _| if p.x * verge > 0. { 1 } else { 3 };
            let hit = f.drive(0.02, &frame, false, cover).unwrap();
            assert!(f.drive(0.02, &frame, false, cover).is_none());
            hit
        };
        for hit in [run(Vec2::X * 1.8, 0.), run(Vec2::ZERO, -1.)] {
            assert!(hit.strong > 30 && hit.weak == 0);
        }
        for hit in [run(Vec2::Y * 1.8, 0.), run(Vec2::ZERO, 1.)] {
            assert!(hit.weak > 30 && hit.strong == 0);
        }
    }
    #[test]
    fn collision_uses_lost_speed_only_once() {
        let mut f = Feedback::default();
        let mut frame = Frame {
            speed: 16.,
            ..Default::default()
        };
        f.drive(0.02, &frame, true, asphalt);
        frame.blocked = true;
        frame.speed = 0.;
        assert_eq!(
            f.drive(0.02, &frame, true, asphalt),
            Some(output(90, 70, 145))
        );
        assert_eq!(f.drive(0.02, &frame, true, asphalt), None);
    }

    #[test]
    fn footsteps_follow_distance_and_flight_tracks_speed() {
        for fps in [30, 60, 120] {
            let mut f = Feedback::default();
            let dt = 1. / fps as f32;
            assert_eq!(
                (0..fps)
                    .filter(|_| f.walk(dt, 2.6 * dt, false, false).is_some())
                    .count(),
                3
            );
        }
        let mut f = Feedback::default();
        assert_eq!(f.fly(0.05, 0.), None);
        let climb = f.fly(0.05, 24.).unwrap();
        let boost = f.fly(0.05, 110.).unwrap();
        assert!(boost.strong > climb.strong && climb.ms < 100);
        assert!(f.fly(0.1, 110.).is_none());
        assert_eq!(f.fly(0.01, 0.), Some(output(0, 0, 0)));
    }
}
