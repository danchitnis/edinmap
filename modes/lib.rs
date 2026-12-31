//! Coordinates in metres, east +X, up +Y, north -Z. Clockwise angles in radians.
pub use edinmap_travel_api::*;
pub mod car;
pub mod drone;
pub mod haptics;
pub mod motorbike;
pub mod walking;
#[cfg(target_arch = "wasm32")]
mod wasm;

pub fn enter(id: &str) -> Option<Box<dyn TravelMode>> {
    Some(match id {
        "walk" => Box::new(walking::Walk),
        "drone" => Box::new(drone::Drone),
        "car" => Box::<car::Car>::default(),
        "motorbike" => Box::<motorbike::Motorbike>::default(),
        _ => return None,
    })
}
pub fn demo(id: &str) -> Option<Pose> {
    let text = match id {
        "walk" => include_str!("walking/demo.json"),
        "drone" => include_str!("drone/demo.json"),
        "car" | "motorbike" => include_str!("car/demo.json"),
        _ => return None,
    };
    let [x, y, z, yaw, pitch]: [f32; 5] = serde_json::from_str(text).ok()?;
    Some(Pose {
        position: Vec3::new(x, y, z),
        yaw,
        pitch,
    })
}
pub use edinmap_cycling as cycling;

/// Start on the selected surface, keeping the map bearing even if a wall
/// forces us to move a little. Never substitute a distant demonstration pose.
fn place(
    footprint: &Footprint,
    focus: Vec2,
    yaw: f32,
    sample: impl Fn(Vec2, Option<f32>) -> Option<f32>,
) -> Option<Pose> {
    let fit = |p: Vec2| {
        let y = sample(p, None)?;
        let (height, grade) = footprint.contact(Vec3::new(p.x, y, p.y), yaw, &|q, last| {
            sample(q, Some(last))
        })?;
        if (height - y).abs() > footprint.step {
            return None;
        }
        Some(Pose {
            position: Vec3::new(p.x, height, p.y),
            yaw,
            pitch: grade.atan(),
        })
    };
    // Try the exact centre first, then rings with about one metre between samples.
    for radius in 0..=12 {
        let count = (6 * radius).max(1);
        for i in 0..count {
            let angle = std::f32::consts::TAU * i as f32 / count as f32;
            if let Some(pose) = fit(focus + Vec2::from_angle(angle) * radius as f32) {
                return Some(pose);
            }
        }
    }
    None
}
