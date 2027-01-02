use crate::{city::City, walking};
use anyhow::{ensure, Result};
use glam::{Vec2, Vec3, Vec3Swizzles};
use std::collections::HashMap;

#[derive(serde::Deserialize)]
struct Sample {
    label: String,
    x: f32,
    z: f32,
    previous: f32,
    expected: Option<f32>,
    step: Option<[f32; 3]>,
    drive: Option<[f32; 2]>,
}

pub fn compare(city: &City, path: &str) -> Result<()> {
    let samples: Vec<Sample> = serde_json::from_slice(&std::fs::read(path)?)?;
    ensure!(!samples.is_empty(), "Empty walking replay");
    let mut tiles = HashMap::new();
    let mut load = |p: Vec2| -> Result<()> {
        if let Some(id) = city.grid.tile(p) {
            if let std::collections::hash_map::Entry::Vacant(e) = tiles.entry(id) {
                let mut tile = city.load(id)?;
                tile.vertices = Vec::new();
                tile.texture = Vec::new();
                e.insert(tile);
            }
        }
        Ok(())
    };
    for s in &samples {
        let start = Vec2::new(s.x, s.z);
        load(start)?;
        if let Some(end) = s.drive {
            // A tyre or bumper can be on the adjoining tile even when both
            // route endpoints are inside this one. Match the live map halo.
            for p in [start, Vec2::from_array(end)] {
                for dx in [-3., 3.] {
                    for dz in [-3., 3.] {
                        load(p + Vec2::new(dx, dz))?;
                    }
                }
            }
        }
    }
    let mut failures = 0;
    let mut strides = 0;
    let mut max_height = 0_f32;
    let mut max_speed = 0_f32;
    for s in &samples {
        let p = Vec2::new(s.x, s.z);
        let actual = city.floor(&tiles, p, Some(s.previous));
        let matches = match (actual, s.expected) {
            (None, None) => true,
            (Some(a), Some(b)) => {
                let error = (a - b).abs();
                max_height = max_height.max(error);
                error <= 0.01
            }
            _ => false,
        };
        if !matches {
            if failures < 8 {
                eprintln!(
                    "{} at {p} expected {:?}, got {:?}",
                    s.label, s.expected, actual
                );
            }
            failures += 1;
        }
        if let Some(end) = s.drive {
            use edinmap_travel::{car, Input, TravelMode};
            let delta = Vec2::from_array(end) - p;
            let yaw = delta.x.atan2(-delta.y);
            let mut pose = car::landing(p, yaw, |q, last| {
                city.floor_with_clearance(&tiles, q, last, 1.38)
            })
            .ok_or_else(|| anyhow::anyhow!("{} cannot place car at {p}", s.label))?;
            ensure!(pose.position.xz() == p, "{} start displaced", s.label);
            let mut vehicle = car::Car::default();
            let input = Input {
                dt: 1. / 60.,
                forward: 1.,
                ..Default::default()
            };
            for _ in 0..360 {
                let frame = vehicle.tick(pose, input, &|q, y| {
                    city.floor_with_clearance(&tiles, q, Some(y), 1.38)
                });
                ensure!(!frame.blocked, "{} blocked at {}", s.label, pose.position);
                pose = frame.body;
                if pose.position.xz().distance(p) >= delta.length() {
                    break;
                }
            }
            ensure!(
                pose.position.xz().distance(end.into()) < 0.5,
                "{} incomplete drive",
                s.label
            );
        }
        if let (Some([dx, dz, pace]), Some(y)) = (s.step, actual) {
            strides += 1;
            let mut pos = Vec3::new(p.x, y, p.y);
            walking::advance(&mut pos, Vec2::new(dx, dz), 0.1, |q, h| {
                city.floor(&tiles, q, Some(h))
            });
            let error = (pos.xz().distance(p) * 10. - pace).abs();
            max_speed = max_speed.max(error);
            if error > 0.02 {
                failures += 1;
                eprintln!("Pace difference at {p} is {error}");
            }
        }
    }
    println!("{} web samples and {strides} strides, max elevation difference {max_height:.4} m, max pace factor difference {max_speed:.4}",samples.len());
    ensure!(failures == 0, "{failures} replay mismatches");
    Ok(())
}

// Follow a surveyed polyline continuously, using the same step, grade response,
// obstacle and deck selection as interactive walking. No jumps between stops.
pub fn walk_route(city: &City, path: &str) -> Result<()> {
    let route: Vec<[f32; 2]> = serde_json::from_slice(&std::fs::read(path)?)?;
    ensure!((2..=10000).contains(&route.len()), "Invalid walking route");
    let mut tiles = HashMap::new();
    let mut pos = Vec3::ZERO;
    let mut distance = 0.;
    let mut steps = 0;
    let mut first = 0.;
    for (i, point) in route.iter().enumerate() {
        let target = Vec2::from_array(*point);
        ensure!(
            target.is_finite() && (i == 0 || pos.xz().distance(target) < 160.),
            "Invalid leg {i}"
        );
        let id = city
            .grid
            .tile(target)
            .ok_or_else(|| anyhow::anyhow!("Outside the pack"))?;
        let span = city.grid.span as f32;
        tiles.retain(|&k, _| city.grid.origin(k).distance(target) < span * 2.5);
        for dz in [-1., 0., 1.] {
            for dx in [-1., 0., 1.] {
                if let Some(k) = city
                    .grid
                    .tile(city.grid.origin(id) + Vec2::new(dx + 0.5, dz + 0.5) * span)
                {
                    if let std::collections::hash_map::Entry::Vacant(e) = tiles.entry(k) {
                        let mut tile = city.load(k)?;
                        tile.vertices = Vec::new();
                        tile.texture = Vec::new();
                        e.insert(tile);
                    }
                }
            }
        }
        if i == 0 {
            first = city
                .floor(&tiles, target, None)
                .ok_or_else(|| anyhow::anyhow!("Start blocked"))?;
            pos = Vec3::new(target.x, first, target.y);
        }
        let start = steps;
        while pos.xz().distance(target) > 0.14 {
            let before = pos;
            let dir = (target - pos.xz()).normalize();
            walking::advance(&mut pos, dir, 0.12, |p, y| city.floor(&tiles, p, Some(y)));
            steps += 1;
            ensure!(
                pos != before && steps - start < 6000,
                "Blocked at {pos:?} towards point {i} {target:?}"
            );
            distance += pos.xz().distance(before.xz());
        }
        println!("Waypoint {i} · {pos:?}");
    }
    println!(
        "Walked {distance:.1} m, {:.1} m net climb, {steps} steps",
        pos.y - first
    );
    Ok(())
}
