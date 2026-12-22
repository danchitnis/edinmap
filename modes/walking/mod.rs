use glam::{Vec2, Vec3, Vec3Swizzles};
const MAX_STEP: f32 = 0.54;

fn pace(g: f32) -> f32 {
    if g >= 0. {
        (-3.5 * g).exp().max(0.32)
    } else if g >= -0.075 {
        1. + 0.15 * (1. - (1. + g / 0.075).powi(2))
    } else {
        (1.15 * (-18. * (g + 0.075).powi(2)).exp()).max(0.4)
    }
}
pub struct Profile {
    pub heights: [Option<f32>; 21],
    pub grade: Option<f32>,
}
// Sample each side independently so the line stops at walls and bridge edges.
// The same central four metres drive both the displayed grade and the pace.
pub fn profile(pos: Vec3, dir: Vec2, floor: impl Fn(Vec2, f32) -> Option<f32>) -> Profile {
    sample(pos, dir, 10, floor)
}
fn sample(pos: Vec3, dir: Vec2, radius: i32, floor: impl Fn(Vec2, f32) -> Option<f32>) -> Profile {
    let mut heights = [None; 21];
    heights[10] = Some(pos.y);
    for sign in [-1, 1] {
        let mut last = pos.y;
        for i in 1..=radius {
            let Some(y) = floor(pos.xz() + dir * (sign * i) as f32 * 0.5, last) else {
                break;
            };
            if (y - last).abs() > MAX_STEP {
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
                slopes.push(2. * (b - a) / (j - i) as f32)
            }
        }
    }
    slopes.sort_by(f32::total_cmp);
    let n = slopes.len();
    let grade = (n > 0).then(|| (slopes[n / 2] + slopes[(n - 1) / 2]) * 0.5);
    Profile { heights, grade }
}
pub fn advance(pos: &mut Vec3, dir: Vec2, dist: f32, floor: impl Fn(Vec2, f32) -> Option<f32>) {
    if dir == Vec2::ZERO {
        return;
    }
    let grade = sample(*pos, dir, 4, &floor).grade.unwrap_or_default();
    let mut left = dist * pace(grade);
    while left > 0. {
        let step = left.min(0.12);
        left -= step;
        let d = dir * step;
        for offset in [d, Vec2::new(d.x, 0.), Vec2::new(0., d.y)] {
            if offset == Vec2::ZERO {
                continue;
            }
            let next = pos.xz() + offset;
            if let Some(y) = floor(next, pos.y) {
                if (y - pos.y).abs() <= MAX_STEP {
                    *pos = Vec3::new(next.x, y, next.y);
                    break;
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hill() {
        let cases: Vec<[f32; 2]> =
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
