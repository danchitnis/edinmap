use edinmap_travel_api::*;
use glam::{Quat, Vec3Swizzles};
mod dynamics;
mod transmission;
use dynamics::{Dynamics, Forces, Suspension};
use transmission::{Transmission, RADIUS};

#[derive(Default)]
pub struct Car {
    speed: f32,
    transmission: Transmission,
    dynamics: Dynamics,
    suspension: Suspension,
    road: crate::haptics::WheelTravel,
    steering: f32,
    spin: f32,
    cabin: bool,
    chase_inset: f32,
    brake_released: bool,
}

/// Meteorological bearing, clockwise from north, specifies where wind comes from.
pub fn wind(speed: f32, from_degrees: f32) -> Vec2 {
    -direction(from_degrees.to_radians()) * speed.clamp(0., 30.)
}

pub(crate) const FOOTPRINT: Footprint = Footprint {
    half_width: 0.80,
    wheelbase: 2.348,
    step: 0.38,
    clearance: 0.57,
};

/// Start on the selected surface, keeping the map bearing even if a wall
/// forces us to move a little. Never substitute a distant demonstration pose.
pub fn landing(
    focus: Vec2,
    yaw: f32,
    sample: impl Fn(Vec2, Option<f32>) -> Option<f32>,
) -> Option<Pose> {
    crate::place(&FOOTPRINT, focus, yaw, |p, last| {
        let y = sample(p, last)?;
        if last.is_none() && !bumpers_clear(p, direction(yaw), |q| sample(q, Some(y)).is_some()) {
            return None;
        }
        Some(y)
    })
}

// Probe both overhangs during placement and motion. An axle can clear
// the corner of a narrow close while the outer bumper touches the lining.
fn bumpers_clear(p: Vec2, dir: Vec2, clear: impl Fn(Vec2) -> bool) -> bool {
    let side = dir.perp() * FOOTPRINT.half_width;
    [-1.91, 1.98].into_iter().all(|offset| {
        let centre = p + dir * offset;
        [centre - side, centre, centre + side]
            .into_iter()
            .all(&clear)
    })
}
#[cfg(not(target_arch = "wasm32"))]
pub const MESH: &str = include_str!("forth.json");
#[cfg(not(target_arch = "wasm32"))]
pub const SHADER: &str = include_str!("paint.wgsl");
// Hold full manoeuvring lock at parking speeds. Limit lateral acceleration
// as speed rises, with a gentler centre response for small stick corrections.
fn steering_target(input: f32, speed: f32) -> f32 {
    let x = input.clamp(-1., 1.);
    let v2 = speed * speed;
    let curve = 0.60 * v2 / (v2 + 36.);
    let shaped = x * (1. - curve + curve * x * x);
    let lock = (FOOTPRINT.wheelbase * 9. / v2.max(1.)).atan().min(0.53);
    shaped * lock / 0.53
}

impl TravelMode for Car {
    fn shift(&mut self, direction: i8) {
        self.transmission.paddle(self.speed, direction);
    }
    fn change_view(&mut self) {
        self.cabin = !self.cabin;
    }
    fn tick(&mut self, mut pose: Pose, i: Input, floor: &Floor) -> Frame {
        let mut blocked = false;
        let mut road_velocity = Vec2::ZERO;
        let mut grade = pose.pitch.tan();
        let elapsed = i.dt.clamp(0., 0.1);
        let steps = (elapsed * 120.).ceil() as u32;
        let dt = elapsed / steps.max(1) as f32;
        let throttle = i.forward.clamp(-1., 1.);
        // Hold a newly placed car until the driver requests motion. Looking
        // around, steering and releasing the foot brake cannot release the hold.
        if throttle != 0. && !i.brake {
            self.brake_released = true;
        }
        let braking = !self.brake_released || i.brake || self.speed * throttle < 0.;
        let drive = if braking { 0. } else { throttle };
        for _ in 0..steps {
            self.steering += (steering_target(i.right, self.speed) - self.steering) * (dt * 8.);
            let along = direction(pose.yaw);
            let torque_force = self.transmission.advance(dt, self.speed, drive, grade);
            self.speed = self.dynamics.advance(
                dt,
                self.speed,
                Forces {
                    drive: torque_force,
                    braking,
                    steer: self.steering * 0.53,
                    pitch: pose.pitch,
                    vertical_accel: self.suspension.vertical_accel,
                    wind: Vec2::new(i.wind.dot(along), i.wind.dot(along.perp())),
                },
            );
            if self.speed == 0. {
                self.transmission.stop();
            }
            let distance = self.speed * dt;
            let yaw = pose.yaw + self.dynamics.yaw_rate * dt;
            let dir = direction(yaw);
            let delta =
                dir * (distance * pose.pitch.cos()) + dir.perp() * self.dynamics.lateral * dt;
            let mut p = pose.position + Vec3::new(delta.x, 0., delta.y);
            let contact = FOOTPRINT
                .support(p, yaw, floor)
                .filter(|_| bumpers_clear(p.xz(), dir, |q| floor(q, p.y).is_some()));
            let Some(contact) = contact else {
                self.speed = 0.;
                self.transmission.stop();
                self.dynamics = Dynamics::default();
                self.suspension
                    .advance(dt, 0., pose.pitch, self.suspension.wheels, &self.dynamics);
                blocked = true;
                break;
            };
            road_velocity =
                road_velocity.max(self.road.sample(&FOOTPRINT, &contact, pose, distance, dt));
            p.y = contact.height;
            grade = contact.grade;
            let pitch = grade.atan();
            // A constant climb is not a bump. Excite heave only with the
            // height change relative to the previous road tangent.
            let bump = p.y - pose.position.y - distance * pose.pitch.sin();
            self.suspension
                .advance(dt, bump, pitch, contact.wheels, &self.dynamics);
            pose = Pose {
                position: p,
                yaw,
                pitch,
            };
            self.spin = (self.spin + distance / RADIUS) % std::f32::consts::TAU;
        }
        let rotation = Quat::from_rotation_y(-pose.yaw) * Quat::from_rotation_x(pose.pitch);
        // Look around without changing the car's heading. The chase camera
        // orbits the body while the driver's eye stays at the right-hand seat.
        let suspension = self.suspension.motion(pose.pitch);
        let [heave, dive, roll, _] = suspension;
        let look = i.turn.clamp(-1., 1.);
        let mut receding = false;
        let (offset, pitch, glance) = if self.cabin {
            let seat = Vec3::new(0.39, 1.116, 0.418);
            let sprung = Quat::from_rotation_x(dive) * Quat::from_rotation_z(roll);
            (
                sprung * seat + Vec3::Y * heave,
                -0.18 * (1. - look.abs()) + dive,
                look * std::f32::consts::FRAC_PI_2,
            )
        } else {
            let angle = look * std::f32::consts::PI;
            // The car can fit even when the six-metre chase arm ends inside
            // a building. Shorten along the sight line without turning or
            // displacing the car, then ease back once clear.
            let behind = -direction(pose.yaw + angle);
            let mut inset = 0.;
            for distance in [2.1, 3.4, 4.7, 6.05] {
                let p = Vec2::new(pose.position.x, pose.position.z) + behind * distance;
                let y = pose.position.y - distance * grade * angle.cos();
                if floor(p, y).is_none_or(|h| h > y + 1.) {
                    inset = 6.05 - (distance - 1.25);
                    break;
                }
            }
            self.chase_inset = inset.max(self.chase_inset - elapsed * 5.);
            receding = self.chase_inset > inset;
            let near = self.chase_inset / 5.2;
            (
                Quat::from_rotation_y(-angle)
                    * Vec3::new(0., 2.42 + 1.25 * near, 6.05 - self.chase_inset),
                -0.158 - 0.58 * near * near,
                angle,
            )
        };
        let eye = Pose {
            position: pose.position + rotation * offset,
            pitch: pose.pitch + pitch,
            yaw: pose.yaw + glance,
        };
        let demand = if blocked { 0. } else { drive.abs() };
        let rpm = self.transmission.rpm(self.speed, demand);
        let load = (demand * (0.78 + grade * 2.2 * drive.signum())).clamp(0., 1.);
        Frame {
            body: pose,
            drive: DriveTelemetry {
                load,
                grip_demand: self.dynamics.grip_demand,
                shift_rpm: std::mem::take(&mut self.transmission.shift_rpm),
                shifting: self.transmission.shifting(),
                road_velocity,
                heave_accel: self.suspension.vertical_accel,
                motorcycle: false,
            },
            suspension,
            wheels: self.suspension.wheels,
            settling: receding || self.suspension.settling(),
            eye,
            grade,
            blocked,
            speed: self.speed,
            fov_degrees: if self.cabin { 61. } else { 59. },
            animation: [
                self.steering,
                self.spin,
                braking as u8 as f32,
                self.cabin as u8 as f32,
            ],
            gear: self.transmission.gear(),
            rpm,
            // Two firing pulses per revolution of the four-stroke inline four.
            engine: [rpm / 30., 0.25 + 0.43 * load + 0.08 * (rpm - 960.) / 6000.],
        }
    }
}
/// One cycle of an uneven four-cylinder exhaust, shared by both audio backends.
pub fn tone(phase: f32) -> f32 {
    let a = phase * std::f32::consts::TAU;
    0.42 * a.sin()
        + 0.31 * (2. * a).sin()
        + 0.14 * (3. * a + 0.7).sin()
        + 0.09 * (5. * a).sin()
        + 0.04 * (8. * a).sin()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn landing_keeps_the_selected_point_and_bearing_on_a_hill() {
        let focus = Vec2::new(-318., 475.);
        for yaw in [-2.1, 0., 1.57] {
            let pose = landing(focus, yaw, |p, _| Some(43. + (p.x - focus.x) * 0.08)).unwrap();
            assert_eq!(pose.position, Vec3::new(focus.x, 43., focus.y));
            assert_eq!(pose.yaw, yaw);
            assert!((pose.pitch.tan() - yaw.sin() * 0.08).abs() < 1e-5);
        }
    }
    #[test]
    fn landing_checks_both_bumpers_and_only_searches_locally() {
        let pose = landing(Vec2::ZERO, 0., |p, _| (p.y > -1.).then_some(17.)).unwrap();
        assert_eq!(pose.yaw, 0.);
        assert!(pose.position.z - 1.98 > -1. && pose.position.x.hypot(pose.position.z) <= 2.01);
        assert!(landing(Vec2::ZERO, 1., |p, _| (p.x > 12.).then_some(0.)).is_none());
    }
    #[test]
    fn starts_braked_on_slopes_until_forward_or_reverse() {
        for throttle in [-1., 1.] {
            let mut car = Car::default();
            let slope = -throttle * 0.18;
            let floor = |p: Vec2, _: f32| Some(-p.y * slope);
            let pose = landing(Vec2::ZERO, 0., |p, _| floor(p, 0.)).unwrap();
            let mut input = Input {
                dt: 0.05,
                right: 1.,
                ..Default::default()
            };
            car.change_view();
            for _ in 0..100 {
                let frame = car.tick(pose, input, &floor);
                assert_eq!(frame.animation[2], 1.);
                assert_eq!(frame.speed, 0.);
                assert_eq!(frame.body.position, pose.position);
            }
            input.forward = throttle;
            input.brake = true;
            assert_eq!(car.tick(pose, input, &floor).speed, 0.);
            input.brake = false;
            let moving = car.tick(pose, input, &floor);
            assert_eq!(moving.animation[2], 0.);
            assert!(moving.speed * throttle > 0.);
            input.forward = 0.;
            assert_eq!(car.tick(moving.body, input, &floor).animation[2], 0.);
        }
    }
    #[test]
    fn chase_arm_clears_a_wall_without_moving_the_parked_car() {
        let mut car = Car::default();
        let input = Input {
            dt: 0.05,
            ..Default::default()
        };
        let pose = Pose::default();
        let near = car.tick(pose, input, &|p, _| (p.y < 3.).then_some(0.));
        assert!(!near.blocked && near.body.position == Vec3::ZERO);
        assert!(near.eye.position.z < 3. && near.eye.position.x == 0.);
        let away = car.tick(pose, input, &|_, _| Some(0.));
        assert!(away.settling && away.eye.position.z > near.eye.position.z);
        for _ in 0..24 {
            car.tick(pose, input, &|_, _| Some(0.));
        }
        assert_eq!(car.chase_inset, 0.);
    }

    #[test]
    fn chase_eye_is_centred_after_turning_on_a_grade() {
        let mut car = Car::default();
        let mut pose = Pose::default();
        for _ in 0..50 {
            let f = car.tick(
                pose,
                Input {
                    dt: 0.05,
                    forward: 1.,
                    right: 0.7,
                    ..Default::default()
                },
                &|p, _| Some(-p.y * 0.05),
            );
            let offset = f.eye.position - f.body.position;
            let along = direction(f.body.yaw);
            let horizontal = Vec2::new(offset.x, offset.z);
            assert!(horizontal.dot(along.perp()).abs() < 1e-5);
            assert!(horizontal.dot(along) < -5.);
            assert_eq!(f.eye.yaw, f.body.yaw);
            pose = f.body;
        }
        assert!(pose.yaw > 1.);
    }

    #[test]
    fn precise_at_speed_full_lock_when_parking() {
        assert_eq!(steering_target(1., 2.), 1.);
        for speed in [7., 12., 18., 22., 40., 60.] {
            let lock = steering_target(1., speed);
            let half = steering_target(0.5, speed);
            assert!(half > 0. && half < lock * 0.5);
            assert_eq!(half, -steering_target(-0.5, speed));
            assert!(speed * speed * (lock * 0.53).tan() / FOOTPRINT.wheelbase <= 9.001);
        }
        assert!(steering_target(0.5, 22.) < 0.03);
    }

    #[test]
    fn automatic_shifts_change_rpm_and_engine_note() {
        let mut car = Car::default();
        let mut pose = Pose::default();
        let mut gears = vec![];
        let mut shift_rpm = None;
        for step in 0..960 {
            let throttle = if step < 600 {
                1.
            } else if step < 645 {
                0.35
            } else {
                0.
            };
            let f = car.tick(
                pose,
                Input {
                    dt: 1. / 60.,
                    forward: throttle,
                    brake: step >= 645,
                    ..Default::default()
                },
                &|_, _| Some(0.),
            );
            pose = f.body;
            assert!((f.rpm - f.engine[0] * 30.).abs() < 0.001);
            assert!((960.0..=6900.0).contains(&f.rpm));
            assert!(f.engine[1] >= 0.25 && f.engine[1] <= 0.76);
            if gears.last() != Some(&f.gear) {
                gears.push(f.gear);
                if f.gear == 2 && step < 600 {
                    shift_rpm = Some((step, f.rpm));
                }
            }
            if let Some((start, rpm)) = shift_rpm {
                if step == start + 10 {
                    assert!(f.rpm < rpm - 700.);
                }
            }
        }
        assert_eq!(gears, [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
        assert_eq!(car.speed, 0.);
    }

    #[test]
    fn top_speed_follows_power_and_grade() {
        let run = |slope: f32| {
            let mut car = Car::default();
            let mut pose = Pose::default();
            let drive = Input {
                dt: 0.05,
                forward: 1.,
                ..Default::default()
            };
            for _ in 0..2000 {
                let frame = car.tick(pose, drive, &|p, _| Some(-p.y * slope));
                assert!(!frame.blocked);
                pose = frame.body;
            }
            car.speed
        };
        let level = run(0.);
        assert!(level > 55. && level < 66.);
        assert!(run(0.04) < level - 5.);
        assert!(run(-0.04) > level);
    }

    #[test]
    fn hill_and_cabin() {
        let input = Input {
            dt: 0.08,
            forward: 1.,
            ..Default::default()
        };
        let run = |s: f32| Car::default().tick(Pose::default(), input, &|p, _| Some(-p.y * s));
        let (up, down) = (run(0.1), run(-0.1));
        assert!(up.speed < down.speed && up.engine[1] > down.engine[1] && up.body.pitch > 0.);
        let mut car = Car::default();
        car.change_view();
        let frame = car.tick(Pose::default(), input, &|_, _| None);
        assert!(frame.blocked && frame.speed == 0. && frame.eye.position.x > 0.);
    }
    #[test]
    fn glance_leaves_the_vehicle_on_course() {
        let mut car = Car::default();
        let input = Input {
            turn: -1.,
            ..Default::default()
        };
        let orbit = car.tick(Pose::default(), input, &|_, _| Some(0.));
        assert!(orbit.eye.position.z < 0.);
        car.change_view();
        let cabin = car.tick(Pose::default(), input, &|_, _| Some(0.));
        assert_eq!(cabin.eye.yaw, -std::f32::consts::FRAC_PI_2);
        assert_eq!(cabin.body.yaw, 0.);
        for turn in [1., 0.] {
            let f = car.tick(Pose::default(), Input { turn, ..input }, &|_, _| Some(0.));
            assert_eq!(f.eye.yaw, turn * std::f32::consts::FRAC_PI_2);
            assert_eq!(f.body.yaw, 0.);
        }
    }
    #[test]
    fn wide_and_narrow_portals_and_a_tight_return() {
        for (half, bend, fits) in [(1.2, false, true), (0.74, false, false), (1.2, true, false)] {
            let floor = |p: Vec2, _: f32| {
                let centre = if bend && p.y < -6. { 1.1 } else { 0. };
                (p.y > -3. || p.y < -10. || (p.x - centre).abs() <= half).then_some(0.)
            };
            let mut car = Car::default();
            let mut pose = Pose::default();
            for _ in 0..70 {
                let frame = car.tick(
                    pose,
                    Input {
                        dt: 0.05,
                        forward: 1.,
                        ..Default::default()
                    },
                    &floor,
                );
                pose = frame.body;
                if frame.blocked {
                    break;
                }
            }
            if fits {
                assert!(pose.position.z < -12.);
                continue;
            }
            let stopped = pose.position.z;
            assert!((stopped - if bend { -4.02 } else { -1.02 }).abs() < 0.1);
            for _ in 0..35 {
                let frame = car.tick(
                    pose,
                    Input {
                        dt: 0.05,
                        forward: -1.,
                        ..Default::default()
                    },
                    &floor,
                );
                assert!(!frame.blocked);
                pose = frame.body;
            }
            assert!(pose.position.z > stopped + 1.);
        }
    }
    #[test]
    fn stops_at_wall_and_reverses() {
        let mut car = Car::default();
        let mut pose = Pose::default();
        for throttle in [1., -1.] {
            for _ in 0..30 {
                let f = car.tick(
                    pose,
                    Input {
                        forward: throttle,
                        dt: 0.05,
                        ..Default::default()
                    },
                    &|p, _| (p.y > -3.).then_some(0.),
                );
                if f.speed < 0. {
                    assert_eq!(f.gear, -1);
                }
                pose = f.body;
            }
            if throttle > 0. {
                assert!((-1.02..-0.91).contains(&pose.position.z) && car.speed == 0.)
            }
        }
        assert!(pose.position.z > 0.);
    }
}

#[cfg(test)]
mod driving_tests {
    use super::*;

    fn drive(car: &mut Car, pose: &mut Pose, input: Input, steps: usize) -> Frame {
        let mut frame = Frame::default();
        for _ in 0..steps {
            frame = car.tick(*pose, input, &|_, _| Some(0.));
            assert!(!frame.blocked && frame.body.position.is_finite());
            *pose = frame.body;
        }
        frame
    }

    fn throttle() -> Input {
        Input {
            forward: 1.,
            dt: 1. / 60.,
            ..Default::default()
        }
    }

    #[test]
    fn wind_changes_drag_and_crosswind_drift_without_moving_parked_car() {
        let run = |wind| {
            let mut car = Car::default();
            let mut pose = Pose::default();
            let mut input = Input {
                wind,
                forward: 0.,
                ..throttle()
            };
            let parked = drive(&mut car, &mut pose, input, 120);
            assert_eq!(parked.body.position, Vec3::ZERO);
            assert!(!parked.settling);
            input.forward = 1.;
            drive(&mut car, &mut pose, input, 600)
        };
        let calm = run(Vec2::ZERO);
        assert!(run(wind(20., 0.)).speed < calm.speed - 1.);
        assert!(run(wind(20., 180.)).speed > calm.speed + 0.5);
        let west = run(wind(20., 270.));
        let east = run(wind(20., 90.));
        assert!(west.body.position.x > 1.);
        assert!((west.body.position.x + east.body.position.x).abs() < 0.01);
    }

    #[test]
    fn acceleration_cornering_braking_and_settling() {
        let mut car = Car::default();
        let mut pose = Pose::default();
        let launch = drive(&mut car, &mut pose, throttle(), 60);
        assert!(launch.suspension[1] > 0.01);
        drive(&mut car, &mut pose, throttle(), 240);
        let turn = drive(
            &mut car,
            &mut pose,
            Input {
                right: 0.85,
                ..throttle()
            },
            60,
        );
        assert!(turn.suspension[2] > 0.01 && turn.body.yaw > 0.05);
        assert!(car.dynamics.lateral.abs() > 0.01);
        let brake = Input {
            brake: true,
            forward: 0.,
            ..throttle()
        };
        let stop = drive(&mut car, &mut pose, brake, 24);
        assert!(stop.suspension[1] < -0.01 && stop.speed < turn.speed);
        let rest = drive(&mut car, &mut pose, brake, 300);
        assert_eq!(rest.speed, 0.);
        assert!(!rest.settling && rest.suspension.iter().all(|v| v.abs() < 0.0001));
    }

    #[test]
    fn bank_and_single_wheel_bump_preserve_contact_and_camera_alignment() {
        let mut car = Car::default();
        let mut pose = Pose::default();
        let input = Input {
            forward: 0.,
            ..throttle()
        };
        let bank = |p: Vec2, _| Some(0.05 * p.x);
        let flat = car.tick(pose, input, &bank);
        assert!((flat.suspension[2] - 0.05_f32.atan()).abs() < 1e-5);
        assert_eq!(flat.eye.position.x, 0.);
        pose = flat.body;
        let f = car.tick(pose, input, &|p, y| {
            bank(p, y).map(|h| h + if p.x > 0. && p.y < -1. { 0.08 } else { 0. })
        });
        assert!(f.wheels[1] > f.wheels[3] + 0.035);
        assert!(!f.blocked && f.suspension[0] < -0.01 && f.settling);
        assert_eq!(f.body.position.x, 0.);
    }

    #[test]
    fn handling_is_consistent_at_30_60_and_120_hz() {
        let run = |hz: usize| {
            let mut car = Car::default();
            let mut pose = Pose::default();
            let input = Input {
                dt: 1. / hz as f32,
                wind: wind(8., 240.),
                ..throttle()
            };
            drive(&mut car, &mut pose, input, hz * 4);
            drive(
                &mut car,
                &mut pose,
                Input {
                    right: 0.8,
                    ..input
                },
                hz * 2,
            )
        };
        let baseline = run(120);
        for hz in [30, 60] {
            let f = run(hz);
            assert!(f.body.position.distance(baseline.body.position) < 0.01);
            assert!((f.body.yaw - baseline.body.yaw).abs() < 0.001);
            assert!((f.speed - baseline.speed).abs() < 0.001);
        }
    }
}
