// Replay the packer's ordered street paths in a camera-local texture.
// Only the macOS raster adapter depends on Core Graphics.
use crate::city::City;
use anyhow::{ensure, Context, Result};
use flate2::read::GzDecoder;
use glam::Vec2;
use std::{
    io::Read,
    sync::{mpsc, Arc},
};

pub const SIDE: u32 = 4096;
pub const SPAN: f32 = 192.;
const WALK_SHIFT: f32 = 20.;

// Hold the texel grid fixed in world space when the worker recentres it.
fn paint_centre(pos: Vec2, span: f32) -> Vec2 {
    let texel = span / SIDE as f32;
    (pos / texel).round() * texel
}

// Fit the view plus a pan margin. Bucket the scale so a scroll gesture does
// not repaint four thousand pixels per side at every intermediate distance.
pub fn map_span(distance: f32, aspect: f32, tilt: f32) -> f32 {
    let footprint = 2. * (crate::atlas::FOV * 0.5).tan() * distance;
    let width = footprint * aspect.max(1.2) * (1.28 + 0.42 * tilt.sin());
    [
        96., 128., 160., 208., 256., 320., 400., 512., 640., 800., 1024., 1280.,
    ]
    .into_iter()
    .find(|s| *s >= width)
    .unwrap_or(1280.)
}
#[derive(serde::Deserialize)]
struct Op(u32, f64, bool, Vec<f64>, Vec<Vec<f64>>);

fn decode(chunk: &[u8]) -> Result<Vec<Op>> {
    let mut raw = Vec::new();
    GzDecoder::new(chunk).take(32 << 20).read_to_end(&mut raw)?;
    ensure!(raw.len() < 32 << 20, "Oversized street cell");
    let ops: Vec<Op> = serde_json::from_slice(&raw)?;
    for Op(rgb, width, _, dash, rings) in &ops {
        ensure!(
            *rgb <= 0xffffff
                && (0.0..=250.).contains(width)
                && (dash.is_empty()
                    || dash.len() == 2 && dash.iter().all(|v| (0.01..=100.).contains(v)))
                && rings
                    .iter()
                    .all(|r| r.len() >= 2 && r.len() % 2 == 0 && r.iter().all(|x| x.abs() < 1e6)),
            "Invalid street operation"
        );
    }
    Ok(ops)
}
impl City {
    pub fn read_plan(&self) -> Result<Vec<Vec<u8>>> {
        let Some(hash) = &self.street_plan else {
            return Ok(vec![]);
        };
        self.read_chunks("streets.bin", b"STR1", hash)
    }
    pub fn verify_plan(&self) -> Result<()> {
        for (id, cell) in self.plan.iter().enumerate() {
            decode(cell).with_context(|| format!("Street plan {id}"))?;
        }
        Ok(())
    }
}
pub struct Patch {
    pub centre: Vec2,
    pub width: f32,
    pub pixels: Vec<u8>,
}
pub fn raster(city: &City, centre: Vec2) -> Result<Patch> {
    raster_at(city, centre, SPAN)
}
#[cfg(target_os = "macos")]
pub fn raster_at(city: &City, centre: Vec2, span_m: f32) -> Result<Patch> {
    use core_graphics::{
        base::kCGImageAlphaPremultipliedLast,
        color_space::CGColorSpace,
        context::{CGContext, CGLineCap, CGLineJoin},
        geometry::{CGPoint, CGRect, CGSize},
    };
    let n = SIDE as usize;
    let centre = paint_centre(centre, span_m);
    let mut ctx = CGContext::create_bitmap_context(
        None,
        n,
        n,
        8,
        4 * n,
        &CGColorSpace::create_device_rgb(),
        kCGImageAlphaPremultipliedLast,
    );
    let start = centre - Vec2::splat(span_m * 0.5);
    let scale = n as f64 / f64::from(span_m);
    ctx.translate(0., n as f64);
    ctx.scale(scale, -scale);
    ctx.translate(-f64::from(start.x), -f64::from(start.y));
    ctx.set_line_join(CGLineJoin::CGLineJoinRound);
    let span = city.grid.span as f32;
    for (id, chunk) in city.plan.iter().enumerate() {
        let origin = city.grid.origin(id as i32);
        if (origin - start).max_element() > span_m || (origin - start).min_element() < -span {
            continue;
        }
        ctx.save();
        ctx.clip_to_rect(CGRect::new(
            &CGPoint::new(origin.x.into(), origin.y.into()),
            &CGSize::new(span.into(), span.into()),
        ));
        for Op(color, width, round, dash, rings) in decode(chunk)? {
            let mut min = [f64::INFINITY; 2];
            let mut max = [f64::NEG_INFINITY; 2];
            for p in rings.iter().flat_map(|r| r.as_chunks::<2>().0) {
                for j in 0..2 {
                    min[j] = min[j].min(p[j]);
                    max[j] = max[j].max(p[j]);
                }
            }
            if (0..2).any(|j| {
                min[j] - width > f64::from(start[j] + span_m)
                    || max[j] + width < f64::from(start[j])
            }) {
                continue;
            }
            ctx.begin_path();
            for points in rings {
                ctx.move_to_point(points[0], points[1]);
                for &[x, z] in points[2..].as_chunks::<2>().0 {
                    ctx.add_line_to_point(x, z)
                }
                if width == 0. {
                    ctx.close_path();
                }
            }
            let [r, g, b] =
                [color >> 16, (color >> 8) & 255, color & 255].map(|c| f64::from(c) / 255.);
            if width == 0. {
                ctx.set_rgb_fill_color(r, g, b, 1.);
                ctx.eo_fill_path();
            } else {
                ctx.set_rgb_stroke_color(r, g, b, 1.);
                ctx.set_line_width(width);
                ctx.set_line_cap(if round {
                    CGLineCap::CGLineCapRound
                } else {
                    CGLineCap::CGLineCapButt
                });
                ctx.set_line_dash(0., &dash);
                ctx.stroke_path();
            }
        }
        ctx.restore();
    }
    Ok(Patch {
        centre,
        width: span_m,
        pixels: ctx.data().to_vec(),
    })
}
#[cfg(not(target_os = "macos"))]
pub fn raster_at(_: &City, _: Vec2, _: f32) -> Result<Patch> {
    anyhow::bail!("No street raster adapter")
}

pub fn available(city: &City) -> bool {
    cfg!(target_os = "macos") && !city.plan.is_empty()
}

pub struct Worker {
    request: mpsc::Sender<(Vec2, f32)>,
    result: mpsc::Receiver<Result<Patch>>,
    pending: bool,
    last: Option<(Vec2, f32)>,
}
impl Worker {
    pub fn pending(&self) -> bool {
        self.pending
    }
    pub fn new(city: Arc<City>) -> Self {
        let (request, recv) = mpsc::channel();
        let (send, result) = mpsc::channel();
        std::thread::spawn(move || {
            while let Ok((p, width)) = recv.recv() {
                if send.send(raster_at(&city, p, width)).is_err() {
                    break;
                }
            }
        });
        Self {
            request,
            result,
            pending: false,
            last: None,
        }
    }
    pub fn update(&mut self, position: Option<(Vec2, f32)>) -> Result<Option<Patch>> {
        let patch = self.result.try_recv().ok();
        if patch.is_some() {
            self.pending = false;
        }
        if let Some((pos, width)) = position {
            if !self.pending
                && self.last.is_none_or(|(last, span)| {
                    span != width
                        || (pos - last).abs().max_element()
                            > if width == SPAN {
                                WALK_SHIFT
                            } else {
                                width * 0.08
                            }
                })
            {
                self.request.send((pos, width))?;
                self.last = Some((pos, width));
                self.pending = true;
            }
        }
        patch.transpose()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::GzEncoder, Compression};
    use std::io::Write;
    #[test]
    fn overhead_patch_covers_a_wide_view_and_retains_paint_detail() {
        for d in [65., 120., 165., 250., 500.] {
            let w = map_span(d, 1.85, 0.32);
            assert!(w > 1.25 * d && w <= 2.1 * d);
            if d <= 200. {
                assert!(0.14 * SIDE as f32 / w > 1.5);
            }
        }
    }
    #[test]
    fn walking_paint_stays_registered_across_updates() {
        let start = Vec2::new(4635.5, 2344.5);
        let shift = paint_centre(start + Vec2::splat(WALK_SHIFT), SPAN) - paint_centre(start, SPAN);
        let pixels = shift * (SIDE as f32 / SPAN);
        assert_eq!(pixels, pixels.round());
        // The 70 m shader fade finishes inside both atlases.
        assert!(shift.max_element() + 70. < SPAN * 0.5);
    }
    #[test]
    fn validate_paths_before_rasterizing() {
        let check = |json: &str| {
            let mut out = GzEncoder::new(Vec::new(), Compression::fast());
            out.write_all(json.as_bytes()).unwrap();
            decode(&out.finish().unwrap()).is_ok()
        };
        assert!(check("[[123,0.14,false,[2,4],[[3,0,17,0]]]]"));
        assert!(!check("[[123,0.14,false,[0,0],[[3,0,17,0]]]]"));
        assert!(!check("[[123,0,false,[],[[1,2,3]]]]"));
        assert!(!check("[[123,0,false,[],[[]]]]"));
    }
}
