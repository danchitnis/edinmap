use glam::{Vec2, Vec3};
pub fn advance(pos: &mut Vec3, direction: Vec2, lift: f32, distance: f32) {
    *pos += Vec3::new(direction.x, lift, direction.y).normalize_or_zero() * distance;
    pos.y = pos.y.clamp(1., crate::interface::UI.flight.ceiling);
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn level_flight() {
        let mut p = Vec3::Y * 120.;
        advance(&mut p, Vec2::X, 0., 30.);
        assert_eq!(p, Vec3::new(30., 120., 0.))
    }
}
