use super::*;
use edinmap_travel_api::StreetSegment;

fn virtual_gears() -> Gears {
    let mut g = Gears::default();
    g.set_erg(false);
    g.select(0, 40, 16);
    g
}
// Retain the larger wheel and double chainring as a separate test fixture.
fn double() -> Gears {
    let mut g = virtual_gears();
    g.select(1, 34, 17);
    g.wheel = 2.105;
    g
}
fn circuit() -> Ride {
    let mut b = Ride {
        gears: double(),
        ..Default::default()
    };
    let points = [Vec2::ZERO, Vec2::new(0., -40.), Vec2::new(40., -40.)];
    for edge in points.windows(2) {
        b.route.street(StreetSegment {
            a: edge[0],
            b: edge[1],
            width: 6.,
        });
    }
    for p in points {
        assert!(b.route.add(p));
    }
    b.confirm();
    b
}

#[test]
fn turns_slow_before_apex_and_stay_on_road() {
    let mut r = circuit().route;
    assert!(r.valid());
    assert!((75. ..80.).contains(&r.length()));
    let apex = r.length() * 0.5;
    assert!(r.limit(apex) < r.limit(apex - 6.));
    assert!(r.limit(apex - 6.) < r.limit(0.));
    assert!(r.curvature(apex) > 0.1);
    assert!(!r.add(Vec2::new(25., 0.)));
    r.remove(1);
    assert!(r.valid());
    assert!(!r.unmapped.contains(&true));
    assert!((75. ..80.).contains(&r.length()));
}

#[test]
fn removing_turnaround_cannot_create_zero_length_ride() {
    let mut r = circuit().route;
    r.remove(2);
    assert!(r.add(Vec2::ZERO));
    assert!(!r.valid());
    r.remove(1);
    assert!(!r.valid());
}

#[test]
fn demo_climbs_banks_and_stops_at_end() {
    let mut b = circuit();
    b.demo_rpm = 80.;
    assert!(b.resume(false, 0.));
    let mut bank = 0_f32;
    for i in 0..1800 {
        let f = b
            .tick(0.02, i as f64 * 0.02, 0., &|p, _| Some(-0.04 * p.y))
            .unwrap();
        if i == 0 {
            assert!((f.grade - 0.04).abs() < 0.001);
            assert!(f.eye.position.z > f.body.position.z);
        }
        bank = bank.max(f.animation[2].abs());
        if b.finished {
            break;
        }
    }
    assert!(bank > 0.1);
    assert!(b.finished && b.paused);
    assert_eq!(b.distance, b.route.length());
    assert!(!b.resume(false, 40.));
}
#[test]
fn no_missing_floor_crossing() {
    let mut b = circuit();
    b.demo_rpm = 120.;
    b.gears.inertia = false;
    assert!(b.resume(false, 0.));
    for i in 0..30 {
        if b.tick(0.1, i as f64 * 0.1, 0., &|p, _| {
            (!(5. ..6.).contains(&-p.y)).then_some(0.)
        })
        .is_none()
        {
            break;
        }
    }
    assert!(b.paused && b.distance < 5.);
}
fn connected() -> Trainer {
    let mut t = Trainer::default();
    t.packet(0x2ad6, &[0, 100, 1], 0.);
    t.packet(0x2ad2, &[68, 0, 8, 7, 160, 0, 215, 0], 0.);
    let s = t.sample(0.).unwrap();
    assert_eq!((s.physical, s.rpm, s.watts), (5., 80., Some(215.)));
    assert!(t.poll(0.).is_none());
    assert!(t.start(0.));
    assert_eq!(t.poll(0.).unwrap(), [0]);
    t.packet(0x2ad9, &[128, 17, 1], 0.);
    assert!(t.poll(0.).is_none());
    t.packet(0x2ad9, &[128, 0, 1], 0.);
    assert_eq!(t.poll(0.).unwrap(), [17, 0, 0, 0, 0, 0, 0]);
    t.packet(0x2ad9, &[128, 17, 1], 0.);
    t
}
#[test]
fn trainer_suppresses_duplicate_writes_and_releases_on_stale_data() {
    let mut t = connected();
    t.demand(Some(400), 0, 0.);
    assert!(t.poll(0.05).is_none());
    assert_eq!(t.poll(0.11).unwrap(), [17, 0, 0, 144, 1, 40, 51]);
    t.packet(0x2ad9, &[128, 17, 1], 0.12);
    assert!(t.poll(1.).is_none());
    assert_eq!(t.poll(2.6).unwrap(), [4, 0]);
    assert!(t.stopping && !t.active);
    t.packet(0x2ad9, &[128, 4, 1], 2.7);
    assert!(!t.stopping && !t.warning);
    assert!(!t.start(2.8));
}
#[test]
fn pause_awaits_outstanding_command_and_flags_missing_ack() {
    let mut t = connected();
    t.demand(Some(-100), 1, 0.);
    assert_eq!(t.poll(0.01).unwrap(), [17, 0, 0, 156, 255, 40, 51]);
    t.stop();
    assert!(t.poll(0.02).is_none());
    t.packet(0x2ad9, &[128, 17, 1], 0.03);
    assert_eq!(t.poll(0.04).unwrap(), [4, 0]);
    assert!(t.poll(3.1).is_none());
    assert!(t.warning && !t.ready());
}
#[test]
fn uphill_load_and_cadence_cutoff() {
    let mut g = virtual_gears();
    let mut s = Sample {
        rpm: 80.,
        physical: 5.,
        watts: Some(200.),
    };
    let slope = g.advance(s, true, 0.05, 20., 0.02).unwrap();
    assert!(slope > 0);
    g.shift(1);
    let before = g.pair;
    g.advance(s, true, 0.05, 20., 0.02);
    assert_ne!(before, g.pair);
    s.rpm = 30.;
    assert_eq!(g.advance(s, true, 0.05, 20., 0.02), None);
    s.rpm = 0.;
    s.watts = Some(0.);
    g.advance(s, true, 0., 20., 0.02);
    assert!(g.coasting && g.speed > 0.);
}

#[test]
fn loss_of_control_aborts_the_queue() {
    let mut t = connected();
    t.packet(0x2ada, &[0xff], 0.4);
    assert!(t.warning && !t.active && !t.ready());
    assert!(t.poll(0.5).is_none());
}
#[test]
fn gear_changes_validate_teeth_and_apply_wind() {
    let mut g = double();
    assert_eq!(g.mass, 70.);
    assert!(!g.customize(vec![34, 34], g.cogs().to_vec()));
    assert!(g.customize(vec![52, 36], g.cogs().to_vec()));
    assert_eq!(g.rings(), &[36, 52]);
    let s = Sample {
        rpm: 80.,
        ..Default::default()
    };
    g.advance(s, false, 0.03, 20., 0.1);
    let w = g.required;
    g.environment.wind = 5.;
    g.advance(s, false, 0.03, 20., 0.1);
    assert!(g.required > w);
    assert!(g.usable > 0);
    g.set_automatic(true);
    for _ in 0..16 {
        g.advance(s, false, 0.03, 20., 0.1);
    }
    assert_eq!(g.pair, (36, 34));
}

#[test]
fn drag_is_one_undo_and_free_points_survive_snapping() {
    let mut r = circuit().route;
    let pins: Vec<_> = r.pins().collect();
    assert!(r.begin_drag(1));
    assert!(r.drag_to(Vec2::new(0.7, -26.)));
    assert!(r.drag_to(Vec2::new(0.4, -28.)));
    assert!(!r.drag_to(Vec2::ZERO));
    assert_eq!(r.pins().nth(1), Some(Vec2::new(0., -28.)));
    r.end_drag(true);
    r.undo();
    assert!(r.pins().eq(pins.iter().copied()));
    r.freehand = true;
    assert!(r.begin_drag(0));
    let free = Vec2::new(-28., -4.);
    assert!(r.drag_to(free));
    r.end_drag(true);
    r.freehand = false;
    assert!(r.valid() && r.unmapped.contains(&true));
    assert!(r.begin_drag(0));
    assert!(r.drag_to(Vec2::new(0.3, -6.)));
    r.end_drag(false);
    assert_eq!(r.pins().next(), Some(free));
    r.remove(0);
    r.undo();
    assert_eq!(r.pins().next(), Some(free));
    r.undo();
    assert!(r.pins().eq(pins));
}

#[test]
fn pavement_and_unmapped_gaps_join_disconnected_paths() {
    let mut r = Route::default();
    for x in [0., 12.] {
        r.street(StreetSegment {
            a: Vec2::new(x, 0.),
            b: Vec2::new(x, -15.),
            width: 1.2,
        });
    }
    let slab = |a: f32, b: f32| {
        vec![
            Vec2::new(a, -13.),
            Vec2::new(b, -13.),
            Vec2::new(b, -17.),
            Vec2::new(a, -17.),
        ]
    };
    r.pavement(vec![slab(0., 10.), slab(4., 5.)]);
    assert!(r.add(Vec2::new(0.15, -15.)));
    let mid = Vec2::new(6., -15.);
    assert!(r.add(mid));
    assert!(r.add(Vec2::new(12.2, -15.)));
    assert!(r
        .pins()
        .eq([Vec2::new(0., -15.), mid, Vec2::new(12., -15.)]));
    assert!(r.valid());
    assert!(r
        .path
        .iter()
        .zip(&r.unmapped)
        .any(|(p, gap)| p.x > 10. && *gap));
    assert!(r
        .path
        .iter()
        .zip(&r.unmapped)
        .any(|(p, gap)| (4. ..5.).contains(&p.x) && *gap));
}

#[test]
fn slope_profile_follows_bends_and_stops_at_gaps() {
    let mut b = circuit();
    b.distance = b.route.length() / 2.;
    let here = b.route.at(b.distance);
    let height = |p: Vec2| p.x * 0.04;
    b.tick(0., 0., height(here), &|p, _| Some(height(p)))
        .unwrap();
    assert_eq!(b.profile[10], Some(0.));
    for i in 0..21 {
        let p = b.route.at(b.distance + (i as f32 - 10.) * 0.5);
        let expected = height(p) - height(here);
        assert!((b.profile[i].unwrap() - expected).abs() < 0.001);
    }
    b.tick(0., 0., 0., &|p, _| (p.x < here.x + 2.).then_some(height(p)))
        .unwrap();
    assert_eq!(b.profile[20], None);
    assert!(b.profile[0].is_some());
}

#[test]
fn direction_and_gradient_colour_the_actual_curve() {
    let mut r = Route::default();
    r.freehand = true;
    assert!(r.add(Vec2::ZERO));
    assert!(r.add(Vec2::X * 80.));
    let surface = |p: Vec2, _: Option<f32>| {
        Some(-0.07 * p.x.min(20.) + 0.05 * (p.x - 40.).clamp(0., 20.) + 0.1 * (p.x - 60.).max(0.))
    };
    r.shade(surface);
    assert_eq!(r.path.len(), r.colours.len());
    for (x, expected) in [
        (10., 0x16cf64),
        (30., 0x3495ff),
        (50., 0xff9626),
        (70., 0xf21f38),
    ] {
        let i = r.path.iter().position(|p| p.x >= x).unwrap();
        assert_eq!(r.colours[i], expected);
    }
    r.clear();
    assert!(r.add(Vec2::X * 80.));
    assert!(r.add(Vec2::ZERO));
    r.shade(surface);
    assert_eq!(r.colours[10], slope::colour(Some(-0.10)));
    assert_eq!(r.colours.last(), Some(&slope::colour(Some(0.07))));
}

#[test]
fn kerbs_and_sample_noise_do_not_trigger_a_shift_or_brake_writes() {
    let mut b = circuit();
    b.trainer = connected();
    b.paused = false;
    b.live = true;
    let mut writes = 0;
    let initial = b.gears.pair;
    for i in 0..45 {
        let now = i as f64 * 0.05;
        let frame = b
            .tick(0.05, now, 0., &|p, _| {
                let s = -p.y;
                Some(if s > 7. { 0.15 } else { 0. } + 0.001 * (s * 8.).sin())
            })
            .unwrap();
        assert!(frame.grade.abs() < 0.001);
        assert_eq!(initial, b.gears.pair);
        if let Some(cmd) = b.trainer.poll(now) {
            assert_eq!(cmd[0], 17);
            writes += 1;
            b.trainer.packet(0x2ad9, &[128, 17, 1], now);
        }
    }
    assert_eq!(writes, 1);
}

#[test]
fn manual_holds_gear_even_after_sustained_floor_crossings() {
    let mut g = double();
    g.inertia = false;
    let s = Sample {
        rpm: 80.,
        ..Default::default()
    };
    let initial = g.pair;
    for grade in [0.06, 0.02, -0.01, -0.01, -0.01, 0., 0.07] {
        g.advance(s, false, grade, 30., 0.1);
        assert_eq!(g.pair, initial);
    }
    for _ in 0..20 {
        g.advance(s, false, -0.01, 30., 0.1);
    }
    let replacement = g.pair;
    assert_eq!(replacement, initial);
    assert!(g.at_minimum);
    for _ in 0..20 {
        g.advance(s, false, 0.05, 30., 0.1);
    }
    assert_eq!(g.pair, replacement);
}

#[test]
fn automatic_tracks_easiest_until_toggled_off() {
    let mut g = double();
    g.inertia = false;
    let s = Sample {
        rpm: 80.,
        ..Default::default()
    };
    g.set_automatic(true);
    for _ in 0..14 {
        g.advance(s, false, 0.06, 30., 0.1);
    }
    assert_eq!(g.pair, (34, 17));
    g.advance(s, false, 0.06, 30., 0.1);
    assert_eq!(g.pair, (34, 34));
    g.shift(1);
    g.advance(s, false, 0.06, 30., 0.1);
    assert_eq!(g.pair, (34, 34));
    for _ in 0..150 {
        g.advance(s, false, 0., 30., 0.1);
    }
    let flat = g.pair;
    assert_ne!(flat, (34, 34));
    for _ in 0..150 {
        g.advance(s, false, 0.06, 30., 0.1);
    }
    assert_eq!(g.pair, (34, 34));
    g.reset();
    assert!(g.automatic);
    g.set_automatic(false);
    g.shift(1);
    for _ in 0..10 {
        g.advance(s, false, 0.06, 30., 0.1);
    }
    assert_ne!(g.pair, (34, 34));
}

#[test]
fn coasting_preselection_survives_the_transition_to_a_climb() {
    let mut g = double();
    let s = Sample {
        rpm: 80.,
        ..Default::default()
    };
    g.speed = 12.;
    g.advance(s, false, -0.08, 30., 0.1);
    g.shift(-1);
    g.advance(s, false, -0.08, 30., 0.1);
    let chosen = g.pair;
    assert_ne!(chosen, (34, 17));
    for _ in 0..20 {
        g.advance(s, false, -0.01, 30., 0.1);
    }
    assert!(g.coasting && g.required == 0.);
    assert_eq!(g.pair, chosen);
    g.speed = 3.;
    g.advance(s, false, 0.08, 30., 0.1);
    assert!(!g.coasting);
    assert_eq!(g.pair, chosen);
}

#[test]
fn only_changed_load_is_sent_after_acknowledgement() {
    let mut t = connected();
    t.demand(Some(100), 1, 0.1);
    assert!(t.poll(0.1).is_some());
    t.demand(Some(135), 2, 0.11);
    t.demand(Some(102), 1, 0.12);
    t.packet(0x2ad9, &[128, 17, 1], 0.13);
    for i in 0..100 {
        let now = 0.14 + i as f64 * 0.01;
        t.demand(Some(100 + i % 10), 1, now);
        assert!(t.poll(now).is_none());
    }
    t.demand(Some(110), 1, 1.2);
    assert_eq!(t.poll(1.2).unwrap()[3], 110);
    t.packet(0x2ad9, &[128, 17, 1], 1.21);
    t.demand(Some(110), 2, 1.22);
    assert!(t.poll(1.22).is_none());
    t.demand(Some(111), 3, 1.23);
    assert!(t.poll(1.23).is_none());
    t.demand(Some(124), 3, 1.24);
    assert_eq!(t.poll(1.24).unwrap()[3], 124);
    t.packet(0x2ad9, &[128, 17, 1], 1.24);
    t.demand(None, 3, 1.25);
    assert_eq!(t.poll(1.25).unwrap(), [17, 0, 0, 0, 0, 0, 0]);
    t.packet(0x2ad9, &[128, 17, 1], 1.26);
    assert!(t.poll(1.9).is_none());
}

fn erg_device() -> Trainer {
    let mut t = Trainer::default();
    t.packet(0x2ad6, &[0, 100, 1], 0.);
    t.packet(0x2acc, &[0, 0, 0, 0, 12, 32, 0, 0], 0.);
    t.packet(0x2ad8, &[0, 0, 208, 7, 1, 0], 0.);
    t.packet(0x2ad2, &[68, 0, 8, 7, 160, 0, 30, 0], 0.);
    t
}

#[test]
fn erg_requires_supported_range_and_fresh_pedalling() {
    let mut t = erg_device();
    for data in [
        &[0, 0, 100, 0, 10, 0][..],
        &[0, 0, 99, 0, 1, 0],
        &[35, 0, 200, 0, 1, 0],
        &[1, 2, 3],
        &[0, 0, 200, 0, 0, 0],
    ] {
        t.packet(0x2ad8, data, 0.);
        assert!(!t.start_erg(0.));
        assert!(t.poll(0.).is_none());
    }
    let mut t = erg_device();
    t.packet(0x2acc, &[0, 0, 0, 0, 4, 32, 0, 0], 0.);
    assert!(!t.start_erg(0.));
    let mut t = erg_device();
    assert!(t.start_erg(0.));
    assert_eq!(t.poll(0.).unwrap(), [0]);
    t.packet(0x2ad9, &[128, 0, 1], 0.);
    t.packet(0x2ad2, &[4, 0, 8, 7, 70, 0], 0.1);
    t.power_target(35, 0.1);
    assert_eq!(t.poll(0.1).unwrap(), [4, 0]);
    t.packet(0x2ad9, &[128, 4, 1], 0.11);
    t.packet(0x2ad2, &[4, 0, 8, 7, 160, 0], 0.3);
    t.power_target(35, 0.3);
    assert_eq!(t.poll(0.3).unwrap(), [5, 35, 0]);
    t.packet(0x2ad9, &[128, 5, 1], 0.31);
    assert_eq!(t.poll(3.).unwrap(), [4, 0]);
}

#[test]
fn erg_target_is_independent_of_hills_and_coalesces_steps() {
    let mut b = circuit();
    b.trainer = erg_device();
    assert!(b.set_erg(true));
    assert!(b.resume(true, 0.));
    assert_eq!(b.trainer.poll(0.).unwrap(), [0]);
    b.trainer.packet(0x2ad9, &[128, 0, 1], 0.);
    let manual = b.gears.pair;
    b.gears.shift(-1);
    for i in 0..40 {
        let now = i as f64 * 0.05;
        let grade = if i < 15 { 0.08 } else { -0.08 };
        b.tick(0.05, now, 0., &|p, _| Some(-p.y * grade)).unwrap();
        if i == 0 {
            assert_eq!(b.trainer.poll(now).unwrap(), [5, 30, 0]);
            b.trainer.packet(0x2ad9, &[128, 5, 1], now);
        } else {
            assert!(b.trainer.poll(now).is_none());
        }
    }
    assert_ne!(manual, b.gears.pair);
    b.gears.shift(1);
    b.trainer.power_target(b.gears.target, 2.);
    assert_eq!(b.trainer.poll(2.).unwrap(), [5, 35, 0]);
    for _ in 0..21 {
        b.gears.shift(1);
        b.trainer.power_target(b.gears.target, 2.01);
        assert!(b.trainer.poll(2.01).is_none());
    }
    assert_eq!(b.gears.target, 100);
    b.trainer.packet(0x2ad9, &[128, 5, 1], 2.04);
    assert_eq!(b.trainer.poll(2.2).unwrap(), [5, 100, 0]);
    b.trainer.packet(0x2ad9, &[128, 5, 1], 2.21);
    b.pause();
    assert_eq!(b.trainer.poll(2.22).unwrap(), [4, 0]);
    assert!(b.set_erg(false));
    assert_eq!(b.gears.pair, manual);
}

#[test]
fn erg_displays_the_whole_triple_without_affecting_speed() {
    let s = Sample {
        rpm: 80.,
        watts: Some(65.),
        physical: 5.,
    };
    for pair in [(22, 54), (36, 25), (52, 11)] {
        let mut triple = Gears::default();
        let mut single = Gears::default();
        single.select(0, 40, 16);
        let speed = triple.wheel * s.rpm / 60. * pair.0 as f32 / pair.1 as f32;
        for g in [&mut single, &mut triple] {
            g.speed = speed;
            g.advance(s, true, 0., 30., 0.);
        }
        assert_eq!(triple.pair, pair);
        for _ in 0..100 {
            single.advance(s, true, 0.04, 30., 0.1);
            triple.advance(s, true, 0.04, 30., 0.1);
            assert_eq!(single.speed, triple.speed);
        }
    }
}

#[test]
fn erg_matches_cadence_to_speed_without_feedback_or_chatter() {
    let mut g = Gears::default();
    g.set_erg(true);
    for _ in 0..8 {
        g.shift(1);
    }
    let s = Sample {
        rpm: 80.,
        ..Default::default()
    };
    for _ in 0..400 {
        g.advance(s, false, 0., 30., 0.1);
    }
    let gear = g.pair;
    let wheel = g.wheel * s.rpm / 60. * gear.0 as f32 / gear.1 as f32;
    assert!((wheel - g.speed).abs() < g.speed * 0.1);
    for i in 0..40 {
        g.advance(s, false, if i % 2 == 0 { 0.001 } else { -0.001 }, 30., 0.1);
        assert_eq!(gear, g.pair);
    }
    for _ in 0..300 {
        g.advance(s, false, 0.07, 30., 0.1);
    }
    assert!(g.speed < wheel);
    assert_eq!(g.watts, Some(70.));
    assert!(
        (g.speed - g.wheel * s.rpm / 60. * g.pair.0 as f32 / g.pair.1 as f32).abs() < 0.1 * g.speed
    );
}

fn strip(left: f32, right: f32) -> Vec<Vec2> {
    vec![
        Vec2::new(left, -40.),
        Vec2::new(right, -40.),
        Vec2::new(right, 10.),
        Vec2::new(left, 10.),
    ]
}
fn lane(x: f32, width: f32) -> StreetSegment {
    StreetSegment {
        a: Vec2::new(x, 0.),
        b: Vec2::new(x, -30.),
        width,
    }
}

#[test]
fn street_click_uses_kerbs_not_nearer_paint_or_footpath() {
    for width in [3.4, 6.4, 9.6, 12.5] {
        let mut r = Route::default();
        r.street(lane(-0.9, 4.));
        r.pathway(lane(width * 0.5 - 0.45, 1.4));
        r.carriageway(vec![strip(-width * 0.5, width * 0.5)]);
        r.pavement(vec![strip(width * 0.5, width * 0.5 + 2.)]);
        assert!(r.add(Vec2::new(width * 0.5 - 0.4, -2.)));
        assert!(r.add(Vec2::new(-width * 0.5 + 0.25, -28.)));
        assert!(r.path.iter().all(|p| p.x.abs() < 0.01));
        assert!(r.add(Vec2::new(width * 0.5 + 1., -29.)));
        assert_eq!(r.pins().last().unwrap().x, width * 0.5 + 1.);
    }
}

#[test]
fn divided_road_uses_only_the_selected_carriageway() {
    for island in [false, true] {
        let mut r = Route::default();
        r.street(lane(-3., 6.));
        r.street(lane(3., 6.));
        if island {
            r.carriageway(vec![strip(-8., 8.)]);
            r.pavement(vec![strip(-1., 1.)]);
        } else {
            r.carriageway(vec![strip(-8., 8.), strip(-1., 1.)]);
        }
        assert!(r.add(Vec2::new(-1.2, -3.)));
        assert!(r.add(Vec2::new(-7.8, -23.)));
        assert!(r.path.iter().all(|p| (p.x + 4.5).abs() < 0.01));
        r.clear();
        assert!(r.add(Vec2::new(1.1, -3.)));
        assert!(r.add(Vec2::new(7.8, -23.)));
        assert!(r.path.iter().all(|p| (p.x - 4.5).abs() < 0.01));
    }
}

#[test]
fn snapped_bend_does_not_cut_across_a_pavement() {
    let mut r = Route::default();
    let a = Vec2::ZERO;
    let b = Vec2::new(0., -20.);
    let c = Vec2::new(20., -20.);
    r.street(StreetSegment { a, b, width: 5. });
    r.street(StreetSegment {
        a: b,
        b: c,
        width: 5.,
    });
    r.pavement(vec![strip(2.5, 18.)]);
    assert!(r.add(a) && r.add(c));
    assert!(r.length() > 35.);
    assert!(r.path.iter().all(|p| p.x < 2.5 || p.y < -17.5));
}

#[test]
fn snapped_route_clears_lamppost_and_returns_to_centre() {
    let mut b = Ride::default();
    b.route.street(lane(0., 5.));
    b.route.carriageway(vec![strip(-2.5, 2.5)]);
    b.route.add(Vec2::ZERO);
    b.route.add(Vec2::new(0., -30.));
    let post = Vec2::new(0., -15.);
    let ground = |p: Vec2| (p.distance(post) > 0.3).then_some(0.);
    b.route.shade(|p, _| ground(p));
    assert!(b.route.at(15.).x.abs() > 0.55);
    assert!(b.route.at(23.).x.abs() < 0.01);
    b.demo_rpm = 80.;
    b.confirm();
    assert!(b.resume(false, 0.));
    for i in 0..1000 {
        b.tick(0.02, i as f64 * 0.02, 0., &|p, _| ground(p))
            .expect("post clearance");
        if b.finished {
            break;
        }
    }
    assert!(b.finished);
}

#[test]
fn virtual_road_power_and_brake_profile_are_independent() {
    let mut g = double();
    g.inertia = false;
    let v = 20. / 3.6;
    let s = Sample {
        rpm: v * 60. / (2. * g.wheel),
        physical: v,
        watts: Some(250.),
    };
    for (grade, expected) in [(0., 58.98), (0.05, 249.41), (0.08, 363.05)] {
        g.trainer_kg = None;
        let base = g.advance(s, true, grade, 30., 0.05).unwrap();
        assert_eq!(base, (grade * 10000.).round() as i16);
        assert!((g.required - expected).abs() < 0.05);
        g.trainer_kg = Some(85.);
        let adjusted = g.advance(s, true, grade, 30., 0.05).unwrap();
        assert!(adjusted < base);
        assert!((g.required - expected).abs() < 0.05);
        let f = adjusted as f32 / 10000.;
        let brake = v * (85. * 9.80665 * (f + 0.004) / (1. + f * f).sqrt() + 0.255 * v * v);
        assert!((brake - expected).abs() < 0.25);
    }
}

#[test]
fn trainer_profile_and_minimum_crank_torque_are_separate_from_road_load() {
    let mut t = connected();
    t.packet(0x2a98, &[128, 62], 0.);
    assert_eq!(t.profile_kg, Some(80.));
    t.packet(0x2a98, &[255, 255], 0.);
    assert!(t.profile_kg.is_none());
    let mut g = Gears::default();
    g.rpm = 80.;
    assert!((g.floor().unwrap() - 41.888).abs() < 0.01);
    t.minimum_load(0.2);
    assert_eq!(t.poll(0.2).unwrap(), [4, 0]);
    t.packet(0x2ad9, &[128, 4, 1], 0.21);
    t.minimum_load(0.5);
    assert!(t.poll(0.5).is_none());
    t.demand(Some(123), 1, 0.8);
    assert_eq!(t.poll(0.8).unwrap(), [17, 0, 0, 123, 0, 40, 51]);
}

#[test]
fn live_power_sustains_twenty_kmh_on_a_five_percent_climb() {
    let mut g = double();
    g.trainer_kg = Some(85.);
    let mut sample = Sample {
        rpm: 20. / 3.6 * 60. / (2. * g.wheel),
        physical: 25. / 3.6,
        watts: Some(249.41),
    };
    for _ in 0..1200 {
        g.advance(sample, true, 0.05, 30., 0.05);
    }
    assert!((g.required - 249.41).abs() < 0.05);
    assert!((g.speed * 3.6 - 20.).abs() < 0.01);
    sample.watts = Some(190.);
    for _ in 0..400 {
        g.advance(sample, true, 0.05, 30., 0.05);
    }
    assert!(g.speed * 3.6 < 18.);
}

#[test]
fn triple_default_and_editable_cassettes() {
    let mut g = Gears::default();
    assert!(g.erg);
    assert_eq!((g.target, g.mass, g.wheel), (30, 70., 1.515));
    assert_eq!(g.rings(), [22, 36, 52]);
    assert_eq!(g.cogs().len(), 12);
    assert_eq!((g.cogs()[0], g.cogs()[11]), (54, 11));
    g.select(0, 40, 16);
    assert_eq!(g.rings(), [40]);
    assert_eq!(g.cogs().len(), 9);
    assert_eq!((g.cogs()[0], g.cogs()[8]), (38, 11));
    assert!(!g.customize(vec![40], vec![38, 32, 28, 24, 21, 18, 16, 11]));
    assert!(!g.customize(vec![40], vec![38, 32, 28, 24, 21, 18, 16, 11, 11]));
    assert!(g.customize(vec![40], vec![11, 13, 15, 18, 21, 24, 28, 32, 38]));
    g.set_erg(false);
    assert!(g.cogs().contains(&g.pair.1));
    g.select(0, 40, 38);
    g.inertia = false;
    g.advance(
        Sample {
            rpm: 80.,
            ..Default::default()
        },
        false,
        0.02,
        30.,
        0.1,
    );
    assert!((g.speed * 3.6 - 7.655).abs() < 0.01);
    assert!((g.required - 37.48).abs() < 0.05);
    assert!(g.at_minimum);
}

#[test]
fn erg_road_speed_uses_delivered_watts_even_at_the_floor() {
    for (watts, grade, expected) in [
        (42., 0., 17.39),
        (42., 0.02, 8.46),
        (50., 0.05, 4.8),
        (60., 0., 20.14),
    ] {
        let mut g = Gears::default();
        for i in 0..1800 {
            let s = Sample {
                rpm: 80.,
                physical: if i < 900 { 3. } else { 7. },
                watts: Some(watts),
            };
            assert_eq!(g.advance(s, true, grade, 30., 0.1), None);
        }
        assert_eq!(g.required, 30.);
        assert_eq!(g.watts, Some(watts));
        assert!(g.at_minimum);
        assert!((g.speed * 3.6 - expected).abs() < 0.04);
        g.advance(
            Sample {
                rpm: 80.,
                physical: 5.,
                watts: Some(watts),
            },
            true,
            grade,
            1.2,
            0.1,
        );
        assert_eq!(g.speed, 1.2);
        g.advance(Sample::default(), true, -0.06, 30., 0.1);
        assert!(g.coasting && g.speed > 1.2);
    }
}

#[test]
fn manual_rejects_only_ineffective_lower_ratios_while_pedalling() {
    let mut g = virtual_gears();
    let s = Sample {
        rpm: 80.,
        physical: 5.,
        watts: Some(45.),
    };
    g.advance(s, true, 0., 30., 0.1);
    assert_eq!(g.pair, (40, 16));
    assert!(!g.can_downshift());
    g.select(0, 40, 38);
    g.shift(-1);
    g.advance(s, true, 0., 30., 0.1);
    assert_eq!(g.pair, (40, 16));
    g.shift(1);
    g.advance(s, true, 0., 30., 0.1);
    assert_eq!(g.pair, (40, 13));
    for _ in 0..200 {
        g.advance(s, true, 0.05, 30., 0.1);
    }
    assert!(g.can_downshift());
    g.select(0, 40, 32);
    assert_eq!(g.pair, (40, 32));
    for _ in 0..200 {
        g.advance(s, true, 0., 30., 0.1);
    }
    assert_eq!(g.pair, (40, 32));
    assert!(g.at_minimum && !g.can_downshift());
    g.set_erg(true);
    for _ in 0..100 {
        g.advance(s, true, 0., 30., 0.1);
    }
    g.set_erg(false);
    assert_eq!(g.pair, (40, 32));
}

#[test]
fn automatic_ignores_noise_and_does_not_chase_descents() {
    let mut g = virtual_gears();
    g.set_automatic(true);
    let mut s = Sample {
        rpm: 80.,
        physical: 5.,
        watts: Some(60.),
    };
    for _ in 0..200 {
        g.advance(s, true, 0.03, 30., 0.1);
    }
    assert_eq!(g.pair, (40, 38));
    for i in 0..400 {
        s.rpm = if i % 2 == 0 { 77. } else { 83. };
        let grade = if i % 4 < 2 { 0.021 } else { 0.025 };
        g.advance(s, true, grade, 30., 0.1);
        assert_eq!(g.pair, (40, 38));
    }
    for _ in 0..120 {
        g.advance(s, true, -0.05, 30., 0.1);
        assert_eq!(g.pair, (40, 38));
    }
    s.rpm = 80.;
    for _ in 0..700 {
        g.advance(s, true, 0., 30., 0.1);
    }
    assert_eq!(g.pair, (40, 16));
    g.set_automatic(false);
    for _ in 0..200 {
        g.advance(s, true, 0.07, 30., 0.1);
    }
    assert_eq!(g.pair, (40, 16));
}
