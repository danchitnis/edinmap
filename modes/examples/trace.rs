// Native half of the cross-viewer contract test. Avoid depending on city data.
use edinmap_travel::{demo, enter, Input, Vec2};
fn main() {
    for id in ["walk", "drone", "car", "motorbike"] {
        let driving = matches!(id, "car" | "motorbike");
        let mut m = enter(id).unwrap();
        let mut pose = demo(id).unwrap();
        let start = pose.position;
        let ground = |q: Vec2, _| {
            let hill = start.y - (q.y - start.z) * 0.04;
            let bank = (q.x - start.x) * 0.03;
            let bump = (1. - (q.y - start.z - 15.).abs()).max(0.) * 0.06;
            Some(if driving { hill + bank + bump } else { hill })
        };
        for i in 0..if driving { 420 } else { 120 } {
            if i == 60 && driving {
                m.change_view();
            }
            let f = m.tick(
                pose,
                Input {
                    dt: 1. / 60.,
                    forward: if driving && i >= 300 { 0. } else { 1. },
                    wind: edinmap_travel::car::wind(14., 270.),
                    brake: driving && i >= 300,
                    right: match i {
                        0..30 => 0.25,
                        100..112 if id == "motorbike" => 1.,
                        112..124 if id == "motorbike" => -1.,
                        _ => 0.,
                    },
                    turn: if i < 30 { 1. } else { 0. },
                    lift: if i < 30 { 1. } else { 0. },
                    walk_speed: 2.6,
                    ..Default::default()
                },
                &ground,
            );
            pose = f.body;
            assert!(!f.blocked);
            if driving || i % 60 == 59 {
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
    let mut b = edinmap_travel::cycling::Ride::default();
    for (a, z) in [
        (Vec2::ZERO, Vec2::new(0., -20.)),
        (Vec2::new(0., -20.), Vec2::new(50., -20.)),
    ] {
        b.route
            .street(edinmap_travel::StreetSegment { a, b: z, width: 6. });
        if b.route.pins().len() == 0 {
            assert!(b.route.add(a));
        }
        assert!(b.route.add(z));
    }
    b.confirm();
    assert!(b.gears.erg && b.set_erg(false));
    b.demo_rpm = 80.;
    assert!(b.resume(false, 0.));
    for i in 0..540 {
        if i == 320 || i == 460 {
            assert!(b.set_erg(i == 320));
        }
        if i == 340 {
            b.gears.shift(1);
        }
        if i == 220 || i == 390 {
            b.gears.set_automatic(i == 220);
        }
        if i == 120 {
            b.gears.shift(1);
        }
        let f = b
            .tick(1. / 60., i as f64 / 60., 0., &|p, _| Some(-p.y * 0.04))
            .unwrap();
        println!(
            "{}",
            serde_json::json!([
                f.body.position.to_array(),
                f.body.yaw,
                f.eye.position.to_array(),
                f.eye.yaw,
                f.speed,
                f.grade,
                f.animation,
                f.rpm,
                b.gears.watts.unwrap(),
                b.distance,
                b.gears.automatic as u8,
                b.gears.erg as u8,
                b.gears.target,
                b.gears.pair,
                b.chain_phase,
                b.rear_angle,
                b.profile.map(|h| h.unwrap_or(-99.))
            ])
        );
    }
}
