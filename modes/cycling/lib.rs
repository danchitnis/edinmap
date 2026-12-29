//! Host-independent ride state. Both viewers supply a ground sampler and
//! submit edits before confirming the frozen route.
use edinmap_travel_api::{Floor, Footprint, Frame, Pose, Vec2, Vec3};
use std::f32::consts::TAU;
mod clearance;
mod gears;
mod network;
mod route;
pub mod slope;
#[cfg(test)]
mod tests;
mod trainer;
pub use gears::{Environment, Gears};
pub use route::Route;
pub use trainer::{Sample, Trainer};
#[derive(Default)]
pub struct Ride {
    pub route: Route,
    /// Surface rise relative to the rider at offsets -5..+5 m, step 0.5 m.
    pub profile: [Option<f32>; 21],
    pub gears: Gears,
    pub trainer: Trainer,
    pub demo_rpm: f32,
    pub live: bool,
    pub distance: f32,
    pub paused: bool,
    pub finished: bool,
    height: Option<f32>,
    pub crank: f32,
    pub chain_phase: f32,
    pub rear_angle: f32,
    wheel: f32,
    lean: f32,
    grade: f32,
    eye: Option<Vec3>,
}
const BIKE: Footprint = Footprint {
    half_width: 0.24,
    wheelbase: 1.01,
    step: 0.6,
    clearance: 0.46,
};
fn xyz(p: Vec2, y: f32) -> Vec3 {
    Vec3::new(p.x, y, p.y)
}
impl Ride {
    pub fn confirm(&mut self) {
        self.pause();
        self.live = false;
        self.height = None;
        self.profile = [None; 21];
        self.eye = None;
        self.distance = 0.;
        self.finished = false;
        self.grade = 0.;
        self.crank = 0.;
        self.chain_phase = 0.;
        self.rear_angle = 0.;
        self.wheel = 0.;
        self.lean = 0.;
    }
    pub fn set_erg(&mut self, on: bool) -> bool {
        if on && self.trainer.active && !self.trainer.erg_ready() {
            return false;
        }
        self.gears.set_erg(on);
        true
    }
    pub fn resume(&mut self, live: bool, now: f64) -> bool {
        if self.finished
            || !self.route.valid()
            || self.trainer.stopping
            || (live
                && !(if self.gears.erg {
                    self.trainer.start_erg(now)
                } else {
                    self.trainer.start(now)
                }))
        {
            return false;
        }
        if !live {
            self.trainer.stop();
        }
        self.live = live;
        self.paused = false;
        true
    }
    pub fn pause(&mut self) {
        self.trainer.stop();
        self.paused = true;
        self.gears.reset();
    }
    pub fn tick(&mut self, dt: f32, now: f64, initial: f32, floor: &Floor) -> Option<Frame> {
        if self.route.path.len() < 2 {
            return None;
        }
        let dt = dt.clamp(0., 0.1);
        let s = self.distance;
        let p = self.route.at(s);
        let dir = self.route.forward(s, 0.65);
        let yaw = dir.x.atan2(-dir.y);
        let last = self.height.unwrap_or(initial);
        let Some((y, local)) = BIKE.contact(xyz(p, last), yaw, floor) else {
            self.pause();
            return None;
        };
        // Measure along the confirmed curve, including around corners.
        self.profile = edinmap_travel_api::distance_profile(y as f64, 10, |offset, last| {
            let d = s + offset as f32;
            if !(0. ..=self.route.length()).contains(&d) {
                return None;
            }
            floor(self.route.at(d), last as f32).map(f64::from)
        })
        .heights
        .map(|h| h.map(|v| v as f32 - y));
        let grade = slope::grade(&self.profile).unwrap_or(self.grade);
        let alpha = if self.height.is_some() {
            1. - (-dt * 6.).exp()
        } else {
            1.
        };
        // Keep wheel contact responsive, but smooth the load and HUD separately.
        let blend = if self.height.is_some() {
            1. - (-dt / 0.55).exp()
        } else {
            1.
        };
        self.grade += (grade.clamp(-0.55, 0.55) - self.grade) * blend;
        self.height = Some(y);
        let sample = if self.live {
            self.trainer.sample(now)
        } else {
            Some(Sample {
                rpm: self.demo_rpm,
                ..Default::default()
            })
        };
        if self.live && (!self.trainer.active || sample.is_none()) {
            self.pause();
        }
        if !self.paused {
            self.gears.trainer_kg = self.trainer.profile_kg;
            let brake = self
                .gears
                .advance(sample?, self.live, self.grade, self.route.limit(s), dt);
            let (f, r) = self.gears.pair;
            if self.live && self.gears.erg {
                self.trainer.power_target(self.gears.target, now);
            } else if self.live && self.gears.at_minimum {
                self.trainer.minimum_load(now);
            } else if self.live {
                self.trainer.demand(brake, u16::from_be_bytes([f, r]), now);
            }
        }
        let v = self.gears.speed;
        let curvature = self.route.curvature(s);
        self.lean += ((v * v * curvature / 9.80665).atan().clamp(-0.55, 0.55) - self.lean) * alpha;
        let heading = self.route.forward(s + 0.55, 2.1);
        let pitch = self.grade.atan();
        let mut boom = 3.25;
        for i in 1..=13 {
            let d = i as f32 * 0.25;
            if floor(p - heading * d, y).is_none_or(|h| h > y + 1.5) {
                boom = (d - 0.25).max(0.9);
                break;
            }
        }
        let target = xyz(p - heading * boom, y + 1.94 - self.grade * boom);
        let mut eye = self.eye.unwrap_or(target);
        eye.y += (target.y - eye.y) * alpha;
        eye.x = target.x;
        eye.z = target.z;
        self.eye = Some(eye);
        let eye_dir = heading;
        let frame = Frame {
            body: Pose {
                position: xyz(p, y + 0.014),
                pitch: local.clamp(-0.48, 0.48).atan(),
                yaw,
            },
            eye: Pose {
                position: eye,
                yaw: eye_dir.x.atan2(-eye_dir.y),
                pitch: pitch - (0.65 / boom).atan(),
            },
            speed: v,
            grade: self.grade,
            rpm: self.gears.rpm,
            fov_degrees: 56.,
            animation: [
                self.crank,
                self.wheel,
                self.lean,
                curvature.atan().clamp(-0.5, 0.5),
            ],
            ..Frame::default()
        };
        let travel = (dt * v).min(self.route.length() - s);
        // Never skip a missing tile or an obstacle when a frame is late.
        let steps = (travel / 0.45).ceil() as usize;
        let mut level = y;
        for i in 1..=steps {
            let at = s + travel * i as f32 / steps as f32;
            let dir = self.route.forward(at, 0.65);
            let Some((height, _)) =
                BIKE.contact(xyz(self.route.at(at), level), dir.x.atan2(-dir.y), floor)
            else {
                self.pause();
                return None;
            };
            level = height;
        }
        self.height = Some(level);
        // Accumulate chain travel in pairs of links. Changing rings changes
        // the velocity without snapping the chain or sprocket back to zero.
        let turns = self.gears.rpm * dt / 60.;
        let (front, rear) = self.gears.pair;
        let links = turns * f32::from(front);
        self.chain_phase = (self.chain_phase + links * 0.5).fract();
        self.rear_angle = (self.rear_angle + TAU * links / f32::from(rear)) % TAU;
        self.crank = (self.crank + TAU * turns) % TAU;
        self.wheel = (self.wheel + travel / 0.341) % TAU;
        self.distance += travel;
        if self.distance >= self.route.length() {
            self.finished = true;
            self.pause();
        }
        Some(frame)
    }
}
