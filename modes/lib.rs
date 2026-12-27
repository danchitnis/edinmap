//! Coordinates in metres, east +X, up +Y, north -Z. Clockwise angles in radians.
pub use edinmap_travel_api::*;
pub mod car;
pub mod drone;
pub mod walking;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub fn enter(id: &str) -> Option<Box<dyn TravelMode>> {
    Some(match id {
        "walk" => Box::new(walking::Walk),
        "drone" => Box::new(drone::Drone),
        "car" => Box::<car::Car>::default(),
        _ => return None,
    })
}
pub fn demo(id: &str) -> Option<Pose> {
    let text = match id {
        "walk" => include_str!("walking/demo.json"),
        "drone" => include_str!("drone/demo.json"),
        "car" => include_str!("car/demo.json"),
        _ => return None,
    };
    let [x, y, z, yaw, pitch]: [f32; 5] = serde_json::from_str(text).ok()?;
    Some(Pose {
        position: Vec3::new(x, y, z),
        yaw,
        pitch,
    })
}
