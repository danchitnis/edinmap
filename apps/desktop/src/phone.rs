// Walking camera. The lens changes the perspective projection before
// rendering, so the on-screen viewfinder and exported pixels agree.
mod photo;
mod view;
use crate::{Game, Key, Vec2};
use photo::Photo;
use std::{path::PathBuf, time::Instant};
pub(crate) use view::Layout;

#[derive(Default)]
pub struct Phone {
    pub active: bool,
    pub zoom: f32,
    grid: bool,
    review: bool,
    pub(crate) shutter: Option<Instant>,
    last: Option<Photo>,
    message: String,
}
pub fn fov(zoom: f32) -> f32 {
    2. * ((1.06_f32 * 0.5).tan() / zoom).atan()
}
pub fn finder_size(size: Vec2, scale: f32) -> [u32; 2] {
    let layout = Layout::new(egui::vec2(size.x / scale, size.y / scale));
    [layout.finder.width(), layout.finder.height()].map(|n| (n * scale).round().max(1.) as u32)
}
impl Phone {
    // Keep distant subjects in frame with the same lens-dependent range as the web camera.
    pub fn visibility(&self, walking: f32) -> f32 {
        if self.active {
            walking.max((3500. + self.zoom * 650.).min(10000.))
        } else {
            walking
        }
    }
    pub fn reviewing(&self) -> bool {
        self.active && self.review
    }
    pub fn live(&self) -> bool {
        self.active && !self.review && self.shutter.is_none()
    }
    pub fn magnify(&mut self, k: f32) {
        if self.live() && k.is_finite() {
            self.zoom = (self.zoom * k).clamp(0.5, 50.)
        }
    }
    fn shoot(&mut self) {
        if self.live() {
            self.shutter = Some(Instant::now());
            self.message.clear();
        }
    }
    pub fn ready(&self, loaded: bool) -> bool {
        self.active
            && self
                .shutter
                .is_some_and(|start| loaded || start.elapsed().as_secs() >= 4)
    }
    pub fn finish(&mut self, ctx: &egui::Context, size: [u32; 2], rgb: Vec<u8>, city: &str) {
        self.last = Some(Photo::new(ctx, size, rgb, city, self.zoom));
        self.shutter = None;
        self.review = true;
    }
    pub fn save_to(&self, folder: &std::path::Path) -> anyhow::Result<PathBuf> {
        anyhow::ensure!(self.review, "Open a photo first");
        self.last
            .as_ref()
            .ok_or_else(|| anyhow::anyhow!("No photo"))?
            .save(folder)
    }
    fn save(&mut self) {
        self.message = match std::env::var_os("HOME").map(PathBuf::from) {
            None => "Cannot locate Pictures".into(),
            Some(home) => match self.save_to(&home.join("Pictures/Edinmap")) {
                Ok(_) => "Saved to Pictures/Edinmap".into(),
                Err(e) => format!("Could not save photo · {e}"),
            },
        };
    }
}
impl Game {
    pub fn open_phone(&mut self) {
        if self.driving.is_some()
            || self.camera.fly
            || self.nav.active
            || self.menu
            || self.phone.active
        {
            return;
        }
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        self.phone.active = true;
        self.phone.review = false;
        self.phone.message.clear();
        self.phone.zoom = 1.;
    }
    fn close_phone(&mut self) {
        self.keys.clear();
        self.drag = false;
        self.phone.active = false;
        self.phone.review = false;
        self.phone.shutter = None;
    }
    pub fn phone_key(&mut self, code: Key) {
        match code {
            Key::Escape if self.phone.review => self.phone.review = false,
            Key::Escape | Key::KeyC => self.close_phone(),
            Key::Space => self.phone.shoot(),
            Key::Equal | Key::NumpadAdd => self.phone.magnify(1.25),
            Key::Minus | Key::NumpadSubtract => self.phone.magnify(0.8),
            Key::KeyG if self.phone.live() => self.phone.grid = !self.phone.grid,
            Key::ArrowUp | Key::ArrowDown | Key::ArrowLeft | Key::ArrowRight
                if self.phone.live() =>
            {
                self.keys.insert(code);
            }
            _ => {}
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn controls_fit_portrait_and_landscape() {
        for size in [
            egui::vec2(390., 844.),
            egui::vec2(1180., 760.),
            egui::vec2(640., 400.),
        ] {
            let l = Layout::new(size);
            for i in 0..6 {
                assert!(l.finder.contains(l.lens_position(i)));
            }
            assert!(!l.finder.contains(l.rail.center()));
            assert_eq!(l.vertical, size.x < size.y);
        }
    }
    #[test]
    fn lens_and_shutter() {
        let mut p = Phone {
            active: true,
            zoom: 1.,
            ..Default::default()
        };
        assert!((fov(1.) - 1.06).abs() < 0.0001);
        p.magnify(0.01);
        assert_eq!(p.zoom, 0.5);
        p.magnify(200.);
        assert_eq!(p.zoom, 50.);
        assert_eq!(p.visibility(2000.), 10000.);
        assert_eq!(p.visibility(12000.), 12000.);
        assert!(((fov(1.) * 0.5).tan() / (fov(50.) * 0.5).tan() - 50.).abs() < 0.001);
        p.shoot();
        p.magnify(0.1);
        assert_eq!(p.zoom, 50.);
        assert!(!p.ready(false) && p.ready(true));
    }
}
