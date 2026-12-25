//! Lamp head centres in street meshes and KIT1 instances. Export the same transforms
//! and horizontal visibility masks for the lighter browser mesh.
use crate::{
    city::{City, Tile},
    Vec2, Vec3, Vec3Swizzles,
};
use std::{io::Write, path::Path};
#[derive(Clone, Copy)]
pub struct Lamp {
    pub position: Vec3,
    pub mask: [f32; 4],
}
fn heads(model: i32) -> &'static [[f32; 3]] {
    match model {
        3 => &[[0., 4.43, 0.]],
        4 => &[[0., 628. / 100., 1.19]],
        5 => &[[-0.76, 4.695, 0.], [0.76, 4.695, 0.]],
        22 => &[[0., 3.74, 0.]],
        23 => &[[0., 7.51, -1.19], [0., 7.51, 1.19]],
        _ => &[],
    }
}
// Six bits per sector, four sectors per exactly representable f32.
// Intersect ground-plane rays with surveyed building outlines.
fn mask(p: Vec2, segments: &[(Vec2, Vec2)]) -> [f32; 4] {
    let mut bins = [63u32; 16];
    for &(a, b) in segments {
        if (p - a.max(b)).max(a.min(b) - p).max_element() > 16. {
            continue;
        }
        let edge = b - a;
        let q = a - p;
        let cross = q.perp_dot(edge);
        for (i, r) in bins.iter_mut().enumerate() {
            let dir = Vec2::from_angle((i as f32 + 0.5) * std::f32::consts::TAU / 16.);
            let det = dir.perp_dot(edge);
            if det.abs() < 0.0001 {
                continue;
            }
            let u = q.perp_dot(dir) / det;
            let t = cross / det;
            if (0.0..=1.).contains(&u) && t > 0.25 {
                *r = (*r).min((t * 4.).round() as u32);
            }
        }
    }
    std::array::from_fn(|i| (0..4).map(|j| bins[i * 4 + j] << (6 * j)).sum::<u32>() as f32)
}
pub fn collect(tile: &Tile, items: &[[f32; 8]]) -> Vec<Lamp> {
    let mut segments = Vec::new();
    for ring in tile.footprints().iter().flatten() {
        let pts = ring.as_chunks::<2>().0;
        for (a, b) in pts.iter().zip(pts.iter().cycle().skip(1)) {
            segments.push((Vec2::from(*a) * 0.1, Vec2::from(*b) * 0.1));
        }
    }
    let mut lights = Vec::new();
    for &head in tile.street_lamps() {
        let position = Vec3::from(head);
        lights.push(Lamp {
            position,
            mask: mask(position.xz(), &segments),
        });
    }
    for &[id, x, y, z, angle, w, h, d] in items {
        for &[u, v, t] in heads(id as i32) {
            let (s, c) = angle.sin_cos();
            let position = Vec3::new(
                x + u * w * c - t * d * s,
                y + v * h,
                z + t * d * c + u * w * s,
            );
            lights.push(Lamp {
                position,
                mask: mask(position.xz(), &segments),
            });
        }
    }
    lights
}
pub fn export(city: &City, path: &Path) -> anyhow::Result<()> {
    let mut bytes = Vec::new();
    let mut fixtures = 0;
    for id in 0..city.grid.cols * city.grid.rows {
        if !city.has(id) {
            continue;
        }
        let mut t = city.load(id)?;
        let items = t.take_instances();
        fixtures += t.street_lamps().len();
        fixtures += items
            .iter()
            .filter(|a| !heads(a[0] as i32).is_empty())
            .count();
        for Lamp { position, mask } in collect(&t, &items) {
            for v in position.to_array() {
                bytes.extend(v.to_le_bytes())
            }
            for m in mask {
                bytes.extend(&(m as u32).to_le_bytes()[..3]);
            }
        }
    }
    anyhow::ensure!(fixtures > 0, "No lamp fixtures");
    let mut output = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
    output.write_all(&bytes)?;
    let compressed = output.finish()?;
    std::fs::write(path, &compressed)?;
    println!(
        "{fixtures} fixtures, {} heads, {} bytes",
        bytes.len() / 24,
        compressed.len()
    );
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn wall() {
        let m = mask(Vec2::ZERO, &[(Vec2::new(3., -5.), Vec2::new(3., 5.))]);
        assert_eq!(m[0] as u32 & 63, 12);
        assert_eq!(m[2] as u32 & 63, 63);
        assert_eq!(heads(23).len(), 2);
    }
}
