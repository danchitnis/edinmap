// The overview stays resident while the selected street streams in.
use crate::city::{unpack, City};
use anyhow::{ensure, Context, Result};
use glam::{Vec2, Vec3, Vec3Swizzles};
use serde::Deserialize;
use std::{io::Read, path::Path};

#[derive(Deserialize)]
pub struct Index {
    map: String,
    pub rails: String,
    pub labels: usize,
    pub sections: usize,
    pub segments: usize,
}
#[derive(Deserialize)]
pub struct Opening {
    pub bearing: Option<f32>,
    pub target: [f32; 3],
    pub tilt: f32,
    pub distance: f32,
    #[serde(rename = "terrainScale")]
    pub terrain_scale: f32,
}
#[derive(Deserialize)]
pub struct Atlas {
    pub labels: Vec<(u8, String, f32, f32)>,
    pub opening: Opening,
    #[serde(skip)]
    pub network: Vec<u8>,
    #[serde(skip)]
    heights: Vec<u16>,
    #[serde(skip)]
    n: usize,
}
fn word(r: &mut &[u8]) -> Result<usize> {
    let mut b = [0; 4];
    r.read_exact(&mut b)?;
    Ok(u32::from_le_bytes(b) as usize)
}
impl Index {
    pub fn load(&self, root: &Path, city: &City) -> Result<Atlas> {
        let raw = unpack(&root.join("map.bin"), &self.map)?;
        let mut data = raw.strip_prefix(b"MAP2").context("Unsupported map layer")?;
        let len = word(&mut data)?;
        let (json, rest) = data.split_at_checked(len).context("Incomplete names")?;
        let mut map: Atlas = serde_json::from_slice(json)?;
        let g = &city.grid;
        let mut data = rest;
        let n = word(&mut data)?;
        ensure!(
            (1..=256).contains(&n)
                && map.opening.bearing.is_none_or(f32::is_finite)
                && map.opening.target.iter().all(|v| v.is_finite())
                && (24.0..=110000.0).contains(&map.opening.distance)
                && (0.001..=1.25).contains(&map.opening.tilt)
                && (1.0..=10.0).contains(&map.opening.terrain_scale)
                && map.labels.len() == self.labels
                && map.labels.iter().all(|(rank, name, x, z)| *rank <= 11
                    && name.len() <= 512
                    && x.is_finite()
                    && z.is_finite()),
            "Invalid map labels or resolution"
        );
        let (heights, network) = data
            .split_at_checked(2 * n * n * (g.rows * g.cols) as usize)
            .context("Missing map elevations")?;
        let [w, h] = city.network_size();
        ensure!(
            w > 0 && h > 0 && w <= 8192 && h <= 8192 && network.len() == (w * h) as usize,
            "Incorrect road mask"
        );
        map.network = network.to_vec();
        map.heights = heights
            .as_chunks::<2>()
            .0
            .iter()
            .map(|&v| u16::from_le_bytes(v))
            .collect();
        map.n = n;
        Ok(map)
    }
}
impl City {
    pub fn network_size(&self) -> [u32; 2] {
        [
            (self.grid.cols as usize * self.grid.span / 5) as u32,
            ((self.grid.rows as usize * self.grid.span + self.extension as usize) / 5) as u32,
        ]
    }
    pub fn bounds(&self) -> (Vec2, Vec2) {
        let g = &self.grid;
        (
            Vec2::new(g.west, g.north - self.extension),
            Vec2::new(
                g.west + g.span as f32 * g.cols as f32,
                g.north + g.span as f32 * g.rows as f32,
            ),
        )
    }
    pub fn overview_height(&self, p: Vec2) -> f32 {
        let Some(map) = &self.atlas else { return 0. };
        if p.y < self.grid.north {
            let h = self.water_at(p);
            return if h < 64 { h as f32 } else { 0. };
        }
        let g = &self.grid;
        let width = g.cols as usize * map.n;
        let height = g.rows as usize * map.n;
        let q = ((p - Vec2::new(g.west, g.north)) * (map.n as f32 / g.span as f32)
            - Vec2::splat(0.5))
        .max(Vec2::ZERO);
        let sample = |x: usize, z: usize| {
            crate::city::height_cm(map.heights[z.min(height - 1) * width + x.min(width - 1)]) as f32
                * 0.01
        };
        let x = q.x as usize;
        let row = |z| sample(x, z) * (1. - q.x.fract()) + sample(x + 1, z) * q.x.fract();
        row(q.y as usize) * (1. - q.y.fract()) + row(q.y as usize + 1) * q.y.fract()
    }
}

pub const FOV: f32 = 32.0_f32.to_radians();
#[derive(Copy, Clone, PartialEq, Eq)]
pub enum Layer {
    Buildings = 1,
    Elevation,
    Slope,
}
#[derive(Copy, Clone)]
pub struct Orbit {
    pub focus: Vec3,
    pub distance: f32,
    pub tilt: f32,
    pub yaw: f32,
    pub flat: bool,
}
impl Orbit {
    pub fn new(city: &City) -> Self {
        let fallback = Opening {
            bearing: None,
            target: city.views[0].pos,
            tilt: 0.8,
            distance: 1500.,
            terrain_scale: 1.,
        };
        // The original Edinburgh packs predate camera bearings. Keep those
        // installations in sync without downloading a replacement city.
        let legacy;
        let view = match city.atlas.as_ref() {
            Some(a) if a.opening.bearing.is_none() && city.name == "Edinburgh" => {
                legacy =
                    serde_json::from_str(include_str!("../../../cities/edinburgh/opening.json"))
                        .expect("Edinburgh opening");
                &legacy
            }
            Some(a) => &a.opening,
            None => &fallback,
        };
        Self {
            focus: view.target.into(),
            distance: view.distance,
            tilt: view.tilt,
            yaw: view.bearing.unwrap_or_default(),
            flat: false,
        }
    }
    pub fn direction(self) -> Vec3 {
        let t = if self.flat { 0.00001 } else { self.tilt };
        Vec3::new(
            self.yaw.sin() * t.sin(),
            -t.cos(),
            -self.yaw.cos() * t.sin(),
        )
    }
    pub fn eye(self) -> Vec3 {
        self.focus - self.direction() * self.distance
    }
    pub fn right(self) -> Vec3 {
        Vec3::new(self.yaw.cos(), 0., self.yaw.sin())
    }
    pub fn project(self, p: Vec3, size: Vec2) -> Option<Vec2> {
        let d = p - self.eye();
        let f = self.direction();
        let depth = f.dot(d);
        if depth <= 0. {
            return None;
        }
        let right = self.right();
        Some(
            size * 0.5
                + Vec2::new(right.dot(d), -right.cross(f).dot(d))
                    * (size.y / (2. * depth * (FOV * 0.5).tan())),
        )
    }
    pub fn ray(self, p: Vec2, size: Vec2) -> Vec3 {
        let xy = (p - size * 0.5) * (2. * (FOV * 0.5).tan() / size.y);
        let right = self.right();
        let f = self.direction();
        f + right * xy.x - right.cross(f) * xy.y
    }
    pub fn at_plane(self, p: Vec2, size: Vec2) -> Vec2 {
        let ray = self.ray(p, size);
        self.eye().xz() + ray.xz() * ((self.focus.y - self.eye().y) / ray.y.min(-0.05))
    }
    pub fn zoom(&mut self, p: Vec2, size: Vec2, factor: f32, anchor: Option<Vec3>) {
        if !factor.is_finite() {
            return;
        }
        let next = (self.distance * factor).clamp(24., 110000.);
        // Dolly towards the actual point under the cursor. The height
        // contribution is proportional to the zoom step, never a snap.
        let target = anchor.unwrap_or_else(|| {
            let q = self.at_plane(p, size);
            Vec3::new(q.x, self.focus.y, q.y)
        });
        self.focus += (target - self.focus) * (1. - next / self.distance);
        self.distance = next;
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pointer_zoom_keeps_map_location() {
        for flat in [true, false] {
            let mut o = Orbit {
                focus: Vec3::new(3100., 61., -1220.),
                tilt: 0.804,
                yaw: 1.2,
                distance: 2212.,
                flat,
            };
            let p = Vec2::new(890., 240.);
            let size = Vec2::new(1180., 760.);
            let a = o.at_plane(p, size);
            o.zoom(p, size, 0.32, None);
            assert!(a.distance(o.at_plane(p, size)) < 0.002);
            let screen = o.project(Vec3::new(a.x, o.focus.y, a.y), size).unwrap();
            assert!(screen.distance(p) < 0.002);
            let slope = o.eye() + o.ray(p, size) * 540.;
            let before = o.eye();
            o.zoom(p, size, 0.81, Some(slope));
            assert!(o.project(slope, size).unwrap().distance(p) < 0.002);
            assert!(o.eye().distance(before.lerp(slope, 0.19)) < 0.002);
        }
    }
}
