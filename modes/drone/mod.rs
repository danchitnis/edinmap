use edinmap_travel_api::*;
use glam::{DVec2, DVec3};
pub struct Drone;

// Work with displacements in double precision so the browser can keep its
// precise orbit pivot. Only the final native camera position is quantised.
pub fn movement(yaw: f64, input: Input) -> [f64; 5] {
    let dt = f64::from(input.dt);
    let heading = yaw + f64::from(input.turn) * dt * 1.6;
    let f = DVec2::new(heading.sin(), -heading.cos());
    let axis = (f * input.forward as f64 + f.perp() * input.right as f64).clamp_length_max(1.);
    let d = DVec3::new(axis.x, input.lift as f64, axis.y).clamp_length_max(1.)
        * dt
        * if input.fast { 110. } else { 24. };
    [d.x, d.y, d.z, heading, dt * input.pitch as f64]
}
impl TravelMode for Drone {
    fn tick(&mut self, mut pose: Pose, i: Input, _: &Floor) -> Frame {
        let [x, y, z, yaw, pitch] = movement(pose.yaw.into(), i);
        pose.yaw = yaw as f32;
        pose.pitch = (pose.pitch + pitch as f32).clamp(-1.5, 1.5);
        pose.position += Vec3::new(x as f32, y as f32, z as f32);
        pose.position.y = pose.position.y.clamp(1., 1800.);
        Frame {
            body: pose,
            eye: pose,
            ..Default::default()
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn half_stick_moves_at_half_speed() {
        let v = movement(
            0.,
            Input {
                dt: 1.,
                forward: 0.5,
                ..Default::default()
            },
        );
        assert_eq!(v[2], -12.);
    }
    #[test]
    fn level_flight() {
        let frame = Drone.tick(
            Pose {
                position: Vec3::Y * 120.,
                ..Default::default()
            },
            Input {
                dt: 1.,
                right: 1.,
                ..Default::default()
            },
            &|_, _| None,
        );
        assert_eq!(frame.body.position, Vec3::new(24., 120., 0.));
    }
}
