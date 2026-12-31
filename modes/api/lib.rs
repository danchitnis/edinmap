//! Host-neutral travel contract. Coordinates are metres east, up and south.
//! Angles are radians clockwise from north. Positive pitch looks uphill.
use glam::Vec3Swizzles;
pub use glam::{Vec2, Vec3};
#[derive(Clone, Copy, Default)]
pub struct Input {
    pub dt: f32,
    pub forward: f32,
    pub right: f32,
    pub turn: f32,
    pub pitch: f32,
    pub lift: f32,
    pub fast: bool,
    pub brake: bool,
    pub walk_speed: f32,
    /// Air velocity in world coordinates (east, south), metres per second.
    pub wind: Vec2,
}
/// Sample the loaded map on the same level as the last accepted height.
/// None means no usable ground, including solid obstacles and missing tiles.
pub type Floor<'a> = dyn Fn(Vec2, f32) -> Option<f32> + 'a;
#[derive(Clone, Copy, Default)]
pub struct Pose {
    pub position: Vec3,
    pub yaw: f32,
    pub pitch: f32,
}
#[derive(Clone, Copy, Default)]
pub struct DriveTelemetry {
    /// Normalised engine load after the throttle cut.
    pub load: f32,
    /// Requested tyre force divided by the available friction limit.
    pub grip_demand: f32,
    /// Change in shaft RPM on an accepted shift, consumed once per tick.
    pub shift_rpm: f32,
    /// Clutch handover or motorbike ignition cut is still in progress.
    pub shifting: bool,
    /// Peak vertical tyre velocity relative to the road tangent, left and right (m/s).
    pub road_velocity: Vec2,
    /// Sprung mass vertical acceleration (m/s²) where suspension is modelled.
    pub heave_accel: f32,
    pub motorcycle: bool,
}
#[derive(Clone, Copy, Default)]
pub struct Frame {
    pub drive: DriveTelemetry,
    pub body: Pose,
    pub eye: Pose,
    pub blocked: bool,
    pub speed: f32,
    pub grade: f32,
    pub animation: [f32; 4],
    pub fov_degrees: f32,
    pub engine: [f32; 2],
    /// Forward gears start at one. Reverse is -1. Zero means neutral or unused.
    pub gear: i8,
    pub rpm: f32,
    /// Car: sprung height relative to ground, pitch offset, roll and road bank.
    /// Motorbike: shoulder shift (m), dive, chassis bank and head bank (rad).
    pub suspension: [f32; 4],
    /// Wheel heights relative to the longitudinal road plane, FL, FR, RL, RR.
    pub wheels: [f32; 4],
    pub settling: bool,
}
/// The host owns the accepted pose. Each mode owns its private state until
/// the host drops it. It can only query the world through the floor callback.
pub trait TravelMode {
    fn tick(&mut self, pose: Pose, input: Input, floor: &Floor) -> Frame;
    fn change_view(&mut self) {}
    /// A single paddle tap, positive for up and negative for down.
    fn shift(&mut self, _direction: i8) {}
}
pub fn direction(yaw: f32) -> Vec2 {
    Vec2::new(yaw.sin(), -yaw.cos())
}

/// The mode supplies dimensions. The map checks the centre, sides and both
/// axles, returning the supported height and signed rise per metre.
pub struct Footprint {
    pub half_width: f32,
    pub wheelbase: f32,
    pub step: f32,
    pub clearance: f32,
}
pub struct Contact {
    pub height: f32,
    pub grade: f32,
    pub wheels: [f32; 4],
}

impl Footprint {
    pub fn contact(&self, at: Vec3, yaw: f32, floor: &Floor) -> Option<(f32, f32)> {
        self.support(at, yaw, floor).map(|c| (c.height, c.grade))
    }

    /// Retain the four tyre samples from the clearance check. Centre samples
    /// still catch narrow obstacles between the wheels.
    pub fn support(&self, at: Vec3, yaw: f32, floor: &Floor) -> Option<Contact> {
        let forward = direction(yaw);
        let height = floor(at.xz(), at.y)?;
        if !height.is_finite() || (height - at.y).abs() > self.step {
            return None;
        }
        let probe = |p| {
            let y = floor(p, height)?;
            ((y - height).abs() <= self.clearance).then_some(y)
        };
        let side = forward.perp() * self.half_width;
        let axle = |d: f32| {
            let centre = at.xz() + forward * d;
            let left = probe(centre - side)?;
            probe(centre)?;
            let right = probe(centre + side)?;
            Some(((left + right) * 0.5, (right - left) * 0.5))
        };
        let (front, f) = axle(self.wheelbase * 0.5)?;
        let (rear, r) = axle(-self.wheelbase * 0.5)?;
        probe(at.xz() - side)?;
        probe(at.xz() + side)?;
        Some(Contact {
            height: (front + rear) * 0.5,
            grade: (front - rear) / self.wheelbase,
            wheels: [-f, f, -r, r],
        })
    }
}
pub struct TerrainProfile {
    pub heights: [Option<f64>; 21],
    pub grade: Option<f64>,
}
// Sample each side independently so the line stops at walls and bridge edges.
// The same central four metres drive both the displayed grade and the pace.
pub fn profile(
    pos: glam::DVec3,
    dir: glam::DVec2,
    floor: impl Fn(glam::DVec2, f64) -> Option<f64>,
) -> TerrainProfile {
    sample(pos, dir, 10, floor)
}
pub fn sample(
    pos: glam::DVec3,
    dir: glam::DVec2,
    radius: i32,
    floor: impl Fn(glam::DVec2, f64) -> Option<f64>,
) -> TerrainProfile {
    distance_profile(pos.y, radius, |offset, last| {
        floor(pos.xz() + dir * offset, last)
    })
}

/// Sample at half-metre intervals along a host-defined path. Positive offsets
/// are ahead, negative offsets behind. Stop each side at missing terrain.
pub fn distance_profile(
    height: f64,
    radius: i32,
    floor: impl Fn(f64, f64) -> Option<f64>,
) -> TerrainProfile {
    let mut heights = [None; 21];
    heights[10] = Some(height);
    for sign in [-1, 1] {
        let mut last = height;
        for i in 1..=radius.min(10) {
            let Some(y) = floor((sign * i) as f64 * 0.5, last) else {
                break;
            };
            if !y.is_finite() || (y - last).abs() > 0.54 {
                break;
            }
            heights[(10 + sign * i) as usize] = Some(y);
            last = y;
        }
    }
    let mut slopes = vec![];
    for i in 6..12 {
        for j in i + 3..15 {
            if let (Some(a), Some(b)) = (heights[i], heights[j]) {
                slopes.push(2. * (b - a) / (j - i) as f64)
            }
        }
    }
    slopes.sort_by(f64::total_cmp);
    let n = slopes.len();
    let grade = (n > 0).then(|| (slopes[n / 2] + slopes[(n - 1) / 2]) * 0.5);
    TerrainProfile { heights, grade }
}

/// Centreline in map metres. Hosts supply geometry around edited points.
/// Modes can cache the segments independently of the viewer's tile lifetime.
#[derive(Clone, Copy, Debug)]
pub struct StreetSegment {
    pub a: Vec2,
    pub b: Vec2,
    pub width: f32,
}
