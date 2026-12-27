// Native half of the cross-viewer contract test. Avoid depending on city data.
use edinmap_travel::{demo, enter, Input, Vec2};
fn main() {
    for id in ["walk", "drone", "car"] {
        let mut m = enter(id).unwrap();
        let mut pose = demo(id).unwrap();
        let start = pose.position;
        let ground = |q: Vec2, _| {
            let hill = start.y - (q.y - start.z) * 0.04;
            let bank = (q.x - start.x) * 0.03;
            let bump = (1. - (q.y - start.z - 15.).abs()).max(0.) * 0.06;
            Some(if id == "car" {
                hill + bank + bump
            } else {
                hill
            })
        };
        for i in 0..if id == "car" { 420 } else { 120 } {
            if i == 60 && id == "car" {
                m.change_view();
            }
            let f = m.tick(
                pose,
                Input {
                    dt: 1. / 60.,
                    forward: if id == "car" && i >= 300 { 0. } else { 1. },
                    wind: edinmap_travel::car::wind(14., 270.),
                    brake: id == "car" && i >= 300,
                    right: if i < 30 { 0.25 } else { 0. },
                    turn: if i < 30 { 1. } else { 0. },
                    lift: if i < 30 { 1. } else { 0. },
                    walk_speed: 2.6,
                    ..Default::default()
                },
                &ground,
            );
            pose = f.body;
            assert!(!f.blocked);
            if id == "car" || i % 60 == 59 {
                println!(
                    "{}",
                    serde_json::json!([
                        id,
                        i,
                        pose.position.to_array(),
                        pose.yaw,
                        f.eye.position.to_array(),
                        f.speed,
                        f.grade,
                        f.engine,
                        f.gear,
                        f.rpm,
                        f.eye.yaw,
                        f.suspension,
                        f.wheels,
                        f.animation,
                        f.settling as u8
                    ])
                );
            }
        }
    }
}
