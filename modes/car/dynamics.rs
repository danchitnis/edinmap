// Body axes are longitudinal (forward) and lateral (right). Yaw is clockwise.
// SI units. The tyre model uses one slip angle per axle and a grip budget
// per contact patch. At walking pace a rolling constraint replaces slip.
use super::FOOTPRINT;
use glam::{Vec2, Vec3};

const MASS: f32 = 1420.;
const GRAVITY: f32 = 9.81;
const CG_HEIGHT: f32 = 0.48;
const INERTIA: f32 = 1750.;
const HALF_BASE: f32 = FOOTPRINT.wheelbase * 0.5;
const TRACK: f32 = 2. * FOOTPRINT.half_width;

#[derive(Default)]
pub(super) struct Dynamics {
    pub lateral: f32,
    pub yaw_rate: f32,
    pub acceleration: Vec2,
    pub downforce: f32,
    pub grip_demand: f32,
}

// Project each wheel's requested force onto its friction circle. Apply
// longitudinal priority for braking and reduce cornering at the limit.
fn tyre(load: f32, drive: f32, corner: f32) -> Vec2 {
    let limit = 1.06 * load.max(0.);
    let longitudinal = drive.clamp(-limit, limit);
    let available = (limit * limit - longitudinal * longitudinal).max(0.).sqrt();
    let lateral = corner / (1. + (corner / available.max(1.)).powi(4)).sqrt().sqrt();
    Vec2::new(longitudinal, lateral.clamp(-available, available))
}

fn axle(load: f32, transfer: f32, drive: f32, corner: f32) -> Vec2 {
    let left = (0.5 * load + transfer).clamp(0., load);
    tyre(left, drive * 0.5, corner * 0.5) + tyre(load - left, drive * 0.5, corner * 0.5)
}

pub(super) struct Forces {
    pub drive: f32,
    pub braking: bool,
    pub steer: f32,
    pub pitch: f32,
    pub vertical_accel: f32,
    pub wind: Vec2,
}

impl Dynamics {
    pub fn advance(&mut self, dt: f32, speed: f32, input: Forces) -> f32 {
        let u = speed;
        let v = self.lateral;
        let air = Vec2::new(u, v) - input.wind;
        let pressure = 0.5 * 1.225 * air.length();
        // Effective drag areas in m². Air velocity is relative to the body,
        // so a strong tailwind can push and a crosswind can induce sideslip.
        let aero = -pressure * air * Vec2::new(0.63, 1.45);
        self.downforce = 0.5 * 1.225 * 0.32 * air.x.powi(2);
        // The previous spring reaction unloads the tyres over a crest and
        // compresses them on landing. No airborne trajectory is simulated.
        let normal =
            MASS * (GRAVITY * input.pitch.cos() + input.vertical_accel).max(0.) + self.downforce;
        let transfer = MASS * CG_HEIGHT * self.acceleration.x / FOOTPRINT.wheelbase;
        let front_load = (0.5 * normal - transfer).clamp(0., normal);
        let side = MASS * CG_HEIGHT * self.acceleration.y / TRACK;

        let brake = if input.braking {
            -u.signum() * MASS * 9.6
        } else {
            0.
        };
        let (sin, cos) = input.steer.sin_cos();
        let front_v = v + HALF_BASE * self.yaw_rate;
        let rear_v = v - HALF_BASE * self.yaw_rate;
        let slip_f = (u * sin - front_v * cos).atan2((u * cos + front_v * sin).abs().max(3.));
        let slip_r = (-rear_v).atan2(u.abs().max(3.));
        // Brake pressure follows dynamic wheel load. A fixed rear demand can
        // saturate the unloaded axle, leaving no grip to damp a small yaw.
        // Reserve lateral authority even on a crest or in a turn.
        let pressure = (brake / normal.max(1.)).clamp(-0.98, 0.98);
        let contact = |load: f32, transfer: f32, drive: f32, corner: f32| {
            if !input.braking {
                return axle(load, transfer, drive, corner);
            }
            let left = (load * 0.5 + transfer).clamp(0., load);
            let wheel =
                |weight: f32| tyre(weight, pressure * weight, corner * weight / load.max(1.));
            wheel(left) + wheel(load - left)
        };
        let f = contact(front_load, side * 0.54, 0., 82000. * slip_f);
        let front = Vec2::new(f.x * cos - f.y * sin, f.x * sin + f.y * cos);
        let rear = contact(
            normal - front_load,
            side * 0.46,
            input.drive,
            92000. * slip_r,
        );
        let blend = ((u.abs() - 2.) / 4.).clamp(0., 1.);
        // Use the same axle requests and normal loads as the tyre model.
        let front_demand = (82000. * slip_f * blend).abs() / (1.06 * front_load).max(1.);
        let rear_demand =
            input.drive.hypot(92000. * slip_r * blend) / (1.06 * (normal - front_load)).max(1.);
        self.grip_demand = front_demand.max(rear_demand);
        let rolling_yaw = u * input.steer.tan() / FOOTPRINT.wheelbase;
        let ax = (rear.x + f.x + blend * (front.x - f.x) + aero.x) / MASS;
        let ay = (front.y + rear.y + aero.y) / MASS;
        let yaw = self.yaw_rate + (HALF_BASE * (front.y - rear.y) + 0.12 * aero.y) * dt / INERTIA;
        let lateral = v + (ay - u * self.yaw_rate) * dt;
        let longitudinal = ax - GRAVITY * input.pitch.sin() + blend * v * self.yaw_rate;
        let next = u + longitudinal * dt;
        let rolling = 0.015 * normal / MASS * dt;
        let stopped = input.braking && u * next <= 0.;
        let speed = if stopped || (u == 0. && input.drive == 0.) {
            0.
        } else {
            (next.signum() * (next.abs() - rolling).max(0.)).max(-6.)
        };
        self.lateral = HALF_BASE * rolling_yaw * (1. - blend) + blend * lateral;
        self.yaw_rate = rolling_yaw * (1. - blend) + blend * yaw;
        if speed == 0. {
            self.lateral = 0.;
            self.yaw_rate = 0.;
        }
        // Filter load transfer to avoid instantaneous sign changes at rest.
        let actual = Vec2::new(
            (speed - u) / dt,
            u * rolling_yaw * (1. - blend) + ay * blend,
        );
        self.acceleration += (actual - self.acceleration) * (dt * 18.);
        speed
    }
}

/// Damped sprung mass in heave, pitch and roll. The wheels track the surface
/// even when the body is still recovering from a bump or braking.
#[derive(Default)]
pub(super) struct Suspension {
    state: Vec3,
    velocity: Vec3,
    initialised: bool,
    pub wheels: [f32; 4],
    bank: f32,
    pub vertical_accel: f32,
    target: Vec3,
}

impl Suspension {
    pub fn advance(
        &mut self,
        dt: f32,
        height_change: f32,
        pitch: f32,
        wheels: [f32; 4],
        body: &Dynamics,
    ) {
        self.wheels = wheels;
        self.bank = ((wheels[1] + wheels[3]) / TRACK).atan();
        if !self.initialised {
            self.state = Vec3::new(0., pitch, self.bank);
            self.initialised = true;
        } else {
            self.state.x -= height_change;
        }
        let frequency = Vec3::new(12., 14., 13.);
        let target = Vec3::new(
            -body.downforce / (MASS * frequency.x.powi(2)),
            pitch + body.acceleration.x * 0.0035,
            self.bank + body.acceleration.y * 0.006,
        );
        self.target = target;
        let reaction =
            frequency * frequency * (target - self.state) - 1.5 * frequency * self.velocity;
        self.vertical_accel = reaction.x.clamp(-GRAVITY, GRAVITY);
        self.velocity += reaction * dt;
        self.state += self.velocity * dt;
        let road = Vec3::new(0., pitch, self.bank);
        let travel = Vec3::new(0.085, 0.065, 0.085);
        let limited = self.state.clamp(road - travel, road + travel);
        self.velocity = Vec3::select(limited.cmpeq(self.state), self.velocity, Vec3::ZERO);
        self.state = limited;
    }

    pub fn motion(&self, pitch: f32) -> [f32; 4] {
        if !self.initialised {
            return [0.; 4];
        }
        [self.state.x, self.state.y - pitch, self.state.z, self.bank]
    }
    pub fn settling(&self) -> bool {
        self.initialised
            && (self.velocity.length_squared() > 1e-5
                || (self.state - self.target).length_squared() > 1e-7)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emergency_braking_damps_small_disturbances() {
        for side in [-1., 1.] {
            let mut body = Dynamics {
                lateral: side * 0.025,
                yaw_rate: side * 0.003,
                ..Default::default()
            };
            let mut speed = 35.;
            let mut heading = 0.;
            for _ in 0..480 {
                speed = body.advance(
                    1. / 120.,
                    speed,
                    Forces {
                        drive: 0.,
                        braking: true,
                        steer: 0.,
                        pitch: 0.,
                        vertical_accel: 0.,
                        wind: Vec2::ZERO,
                    },
                );
                heading += body.yaw_rate / 120.;
                assert!(
                    heading.abs() < 0.01,
                    "heading changed by {heading} at {speed} m/s"
                );
            }
            assert_eq!(speed, 0.);
        }
    }
    #[test]
    fn combined_forces_stay_in_the_grip_circle() {
        for load in [0., 100., 3500., 7000.] {
            for drive in [-9000., -2000., 0., 3000., 9000.] {
                for lateral in [-25000., 0., 25000.] {
                    let f = tyre(load, drive, lateral);
                    assert!(f.length() <= 1.06 * load + 0.001);
                }
            }
        }
        assert!(tyre(3000., 3000., 4000.).y < tyre(3000., 0., 4000.).y * 0.5);
        assert!(axle(6000., 2300., 0., 6000.).y < axle(6000., 0., 0., 6000.).y);
    }

    #[test]
    fn load_changes_with_downforce_and_vertical_acceleration() {
        let run = |speed: f32, vertical_accel: f32| {
            let mut body = Dynamics::default();
            let next = body.advance(
                1. / 120.,
                speed,
                Forces {
                    drive: 0.,
                    braking: true,
                    steer: 0.,
                    pitch: 0.,
                    wind: Vec2::ZERO,
                    vertical_accel,
                },
            );
            (speed - next, body.downforce)
        };
        assert!(run(30., -6.).0 < run(30., 0.).0);
        assert_eq!(run(40., 0.).1, 4. * run(20., 0.).1);
    }
}
