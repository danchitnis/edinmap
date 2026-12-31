// Surface heights come from the same faces used by both renderers. Kerb
// sides and risers are visible, but never picked as a floor.
use anyhow::{ensure, Result};
use glam::Vec2;
use serde::Deserialize;
use std::collections::HashMap;
#[derive(Deserialize)]
pub struct StreetModel {
    version: u8,
    vertices: Vec<[f32; 3]>,
    faces: Vec<[usize; 4]>,
    solids: Vec<[f32; 6]>,
    #[serde(default)]
    pub lamps: Vec<[f32; 3]>,
    #[serde(skip)]
    cells: HashMap<(i32, i32), Vec<usize>>,
}
fn key(x: f32) -> i32 {
    (x / 8.).floor() as i32
}
impl StreetModel {
    pub fn prepare(&mut self) -> Result<()> {
        ensure!(
            self.version == 1
                && self.vertices.iter().all(|&[x, y, z]| x.abs() <= 12600.
                    && z.abs() <= 7700.
                    && (-100.0..=556.0).contains(&y)),
            "Invalid street vertices"
        );
        ensure!(
            self.solids.iter().all(|b| b.iter().all(|v| v.is_finite())
                && b[3] > 0.
                && b[4] > 0.
                && b[3] <= 3.
                && b[4] <= 3.),
            "Invalid street obstacles"
        );
        ensure!(
            self.lamps.iter().all(|&[x, y, z]| x.abs() <= 12600.
                && z.abs() <= 7700.
                && (-100.0..=562.0).contains(&y)),
            "Invalid lamp head"
        );
        for (n, &[kind, i, j, k]) in self.faces.iter().enumerate() {
            ensure!(
                (1..=5).contains(&kind) && i.max(j).max(k) < self.vertices.len(),
                "Invalid street face"
            );
            if kind == 4 {
                continue;
            }
            let [a, b, c] = [self.vertices[i], self.vertices[j], self.vertices[k]];
            let extent = |dim: usize| {
                key(a[dim].min(b[dim]).min(c[dim]))..=key(a[dim].max(b[dim]).max(c[dim]))
            };
            let xs = extent(0);
            let zs = extent(2);
            ensure!(
                xs.end() - xs.start() <= 4 && zs.end() - zs.start() <= 4,
                "Oversized street face"
            );
            for x in xs {
                for z in zs.clone() {
                    self.cells.entry((x, z)).or_default().push(n)
                }
            }
        }
        Ok(())
    }
    pub fn height(&self, p: Vec2) -> Option<f32> {
        self.surface(p).map(|(h, _)| h)
    }
    pub fn surface(&self, p: Vec2) -> Option<(f32, usize)> {
        let mut seam = None;
        let mut nearest = 1e-6;
        for &n in self.cells.get(&(key(p.x), key(p.y)))? {
            let [kind, i, j, k] = self.faces[n];
            let [a, b, c] = [self.vertices[i], self.vertices[j], self.vertices[k]];
            let xy = |v: [f32; 3]| Vec2::new(v[0], v[2]);
            let (u, v, q) = (xy(b) - xy(a), xy(c) - xy(a), p - xy(a));
            let d = u.perp_dot(v);
            if d.abs() < 1e-7 {
                continue;
            }
            let (m, t) = (q.perp_dot(v) / d, u.perp_dot(q) / d);
            if m >= -1e-5 && t >= -1e-5 && m + t <= 1.00001 {
                return Some((a[1] + m * (b[1] - a[1]) + t * (c[1] - a[1]), kind));
            }
            // Match surfaceAt for rounded joins between ramp and road triangles.
            if kind != 1 || m < -0.01 || t < -0.01 || m + t > 1.01 {
                continue;
            }
            let total = (1. - m - t).max(0.) + m.max(0.) + t.max(0.);
            let (mb, tc) = (m.max(0.) / total, t.max(0.) / total);
            let d2 = (u * (mb - m) + v * (tc - t)).length_squared();
            if d2 < nearest {
                nearest = d2;
                seam = Some((a[1] + mb * (b[1] - a[1]) + tc * (c[1] - a[1]), kind));
            }
        }
        seam
    }
    // Mark only texels fully covered by a replacement. Alpha in the base
    // street map is otherwise binary (grass or solid), so 128 is reserved.
    pub fn mask(&self, texture: &mut [u8], origin: Vec2, width: usize) {
        for &(x, z) in self.cells.keys() {
            let offset = (Vec2::new(x as f32, z as f32) * 8. - origin) * 2.;
            for j in 0..16 {
                for i in 0..16 {
                    let px = offset.x as i32 + i;
                    let pz = offset.y as i32 + j;
                    if px < 0 || pz < 0 || px >= width as i32 || pz >= width as i32 {
                        continue;
                    }
                    let p = origin + Vec2::new(px as f32, pz as f32) * 0.5;
                    if [Vec2::ZERO, Vec2::X, Vec2::Y, Vec2::ONE]
                        .into_iter()
                        .all(|v| self.height(p + v * 0.5).is_some())
                    {
                        texture[(pz as usize * width + px as usize) * 4 + 3] = 128;
                    }
                }
            }
        }
    }
    pub fn blocked(&self, p: Vec2, h: f32) -> bool {
        self.solids.iter().any(|&[x, z, y, w, d, a]| {
            let v = p - Vec2::new(x, z);
            if (h - y).abs() > 0.55 || v.abs().max_element() > 3. {
                return false;
            }
            let (s, c) = a.sin_cos();
            (v.x * c + v.y * s).abs() < w + 0.18 && (v.y * c - v.x * s).abs() < d + 0.18
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rounded_road_join_only_covers_submillimetre_gaps() {
        let mut s: StreetModel = serde_json::from_str(
            r#"{"version":1,"vertices":[[0,60,0],[2,60,0],[0,60,2]],"faces":[[1,0,1,2]],"solids":[]}"#,
        ).unwrap();
        s.prepare().unwrap();
        assert_eq!(s.height(Vec2::new(1., 1.0002)), Some(60.));
        assert_eq!(s.height(Vec2::new(1., 1.002)), None);
    }
    #[test]
    fn measure_pavement_through_post_but_only_block_its_own_level() {
        let mut s:StreetModel=serde_json::from_str(r#"{"version":1,"vertices":[[0,60,0],[2,60,0],[0,60.12,2]],"faces":[[2,0,1,2]],"solids":[[0.5,1,60,0.05,0.05,0]]}"#).unwrap();
        s.prepare().unwrap();
        let p = Vec2::new(0.5, 1.);
        assert!((s.height(p).unwrap() - 60.06).abs() < 0.001);
        assert!(s.blocked(p, 60.06));
        assert!(!s.blocked(p, 64.));
        assert!(!s.blocked(p + Vec2::X, 60.));
        assert_eq!(s.height(Vec2::splat(5.)), None);
        s.faces[0][1] = 3;
        assert!(s.prepare().is_err());
    }
}
