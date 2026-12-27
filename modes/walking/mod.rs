use edinmap_travel_api as api;
use glam::{Vec2, Vec3, Vec3Swizzles};
const MAX_STEP: f32 = 0.54;

pub fn pace(g: f64) -> f64 {
    if g >= 0. {
        (-3.5 * g).exp().max(0.32)
    } else if g >= -0.075 {
        1. + 0.15 * (1. - (1. + g / 0.075).powi(2))
    } else {
        (1.15 * (-18. * (g + 0.075).powi(2)).exp()).max(0.4)
    }
}
pub fn profile(
    pos: Vec3,
    dir: Vec2,
    floor: impl Fn(Vec2, f32) -> Option<f32>,
) -> api::TerrainProfile {
    api::profile(pos.as_dvec3(), dir.as_dvec2(), |p, y| {
        floor(p.as_vec2(), y as f32).map(f64::from)
    })
}
pub fn advance(
    pos: &mut Vec3,
    dir: Vec2,
    dist: f32,
    floor: impl Fn(Vec2, f32) -> Option<f32>,
) -> bool {
    if dir == Vec2::ZERO || dist <= 0. {
        return false;
    }
    let grade = api::sample(pos.as_dvec3(), dir.as_dvec2(), 4, |p, y| {
        floor(p.as_vec2(), y as f32).map(f64::from)
    })
    .grade
    .unwrap_or_default();
    let mut left = dist * pace(grade) as f32;
    while left > 0. {
        let step = left.min(0.12);
        left -= step;
        let d = dir * step;
        let mut accepted = false;
        for offset in [d, Vec2::new(d.x, 0.), Vec2::new(0., d.y)] {
            if offset == Vec2::ZERO {
                continue;
            }
            let next = pos.xz() + offset;
            if let Some(y) = floor(next, pos.y) {
                if (y - pos.y).abs() <= MAX_STEP {
                    *pos = Vec3::new(next.x, y, next.y);
                    accepted = true;
                    break;
                }
            }
        }
        if !accepted {
            return true;
        }
    }
    false
}
pub struct Walk;
impl api::TravelMode for Walk {
    fn tick(&mut self, mut pose: api::Pose, i: api::Input, floor: &api::Floor) -> api::Frame {
        let forward = api::direction(pose.yaw);
        let axis = forward * i.forward + forward.perp() * i.right;
        let dist = i.dt * i.walk_speed * axis.length().min(1.) * if i.fast { 2. } else { 1. };
        let before = pose.position;
        let blocked = advance(&mut pose.position, axis.normalize_or_zero(), dist, floor);
        let speed = pose.position.xz().distance(before.xz()) / i.dt.max(0.0001);
        api::Frame {
            body: pose,
            eye: pose,
            speed,
            blocked,
            ..Default::default()
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hill() {
        let cases: Vec<[f64; 2]> =
            serde_json::from_str(include_str!("../../shared/walking.json")).unwrap();
        for [grade, expected] in cases {
            assert!((pace(grade) - expected).abs() < 1e-5);
        }
    }
    #[test]
    fn profile_stops_at_ledge() {
        let p = profile(Vec3::ZERO, Vec2::X, |q, _| {
            Some(if q.x > 1. { 4. } else { q.x * 0.05 })
        });
        assert!(p.heights[0].is_some() && p.heights[12].is_some() && p.heights[13].is_none());
        assert!((p.grade.unwrap() - 0.05).abs() < 0.0001);
    }
    #[test]
    fn cliff() {
        let mut p = Vec3::ZERO;
        advance(&mut p, Vec2::X, 1., |q, _| {
            Some(if q.x > 0.4 { 2. } else { 0. })
        });
        assert!(p.x <= 0.4 && p.y == 0.)
    }
}
