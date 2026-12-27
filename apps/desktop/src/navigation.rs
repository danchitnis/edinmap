// Map and travel share the resident city. Resolve a landing only once the
// selected tile and its neighbours have collision data.
use crate::{
    atlas::{Layer, Orbit},
    nearby, Camera, City, Game, Key,
};
use glam::{Vec2, Vec3, Vec3Swizzles};
use std::time::Instant;

pub enum Landing {
    Standard(bool),
    Car { yaw: f32 },
    Demo(String),
    Link(crate::share::View),
}
pub struct Navigation {
    pub public: crate::public_layers::Explorer,
    pub active: bool,
    pub orbit: Orbit,
    pub layer: Layer,
    pub scale: f32,
    pub network: bool,
    pub names: bool,
    pub layers: bool,
    pub search: bool,
    pub query: String,
    pub info: bool,
    pub measuring: bool,
    pub street_measure: bool,
    pub lower_street: bool,
    pub points: Vec<Vec2>,
    pub landing: Option<Landing>,
    pub buildings: bool,
    pub travel_fov: f32,
    pub shared_eye: Option<f32>,
    pub ctrl: bool,
    pub press: Option<(Vec2, bool)>,
    moved: bool,
    panned: bool,
    click: Option<(Instant, Vec2)>,
}
impl Navigation {
    pub fn new(city: &City) -> Self {
        Self {
            public: crate::public_layers::Explorer::new(city),
            active: true,
            orbit: Orbit::new(city),
            layer: Layer::Buildings,
            scale: city.atlas.as_ref().map_or(1., |m| m.opening.terrain_scale),
            names: true,
            network: true,
            layers: false,
            search: false,
            query: String::new(),
            info: false,
            measuring: false,
            street_measure: false,
            lower_street: false,
            points: vec![],
            landing: None,
            buildings: false,
            travel_fov: 1.06,
            shared_eye: None,
            ctrl: false,
            press: None,
            moved: false,
            panned: false,
            click: None,
        }
    }
    pub fn exaggeration(&self) -> f32 {
        if self.layer == Layer::Buildings {
            1.
        } else {
            self.scale
        }
    }
    pub fn uniforms(&self) -> [f32; 4] {
        if !self.active {
            return [0., 1., 0., 1.];
        }
        [
            // Terrain layers 4 and 5 include the building overlay.
            self.layer as u8 as f32
                + if self.layer != Layer::Buildings && self.buildings {
                    2.
                } else {
                    0.
                },
            self.exaggeration(),
            self.orbit.focus.y,
            self.network as u8 as f32,
        ]
    }
    pub fn dismiss(&mut self) -> bool {
        let open =
            self.layers || self.search || self.info || self.measuring || self.landing.is_some();
        self.layers = false;
        self.search = false;
        self.info = false;
        self.measuring = false;
        self.landing = None;
        self.press = None;
        open
    }
}
impl Game {
    pub fn target(&self) -> Vec2 {
        if self.nav.active {
            self.nav.orbit.focus.xz()
        } else {
            self.camera.pos.xz()
        }
    }
    pub fn ground(&self, p: Vec2) -> f32 {
        self.city
            .grid
            .tile(p)
            .and_then(|id| self.tiles.get(&id))
            .map_or_else(|| self.city.overview_height(p), |t| t.height_at(p))
    }
    pub fn size(&self) -> Vec2 {
        Vec2::new(self.config.width as f32, self.config.height as f32)
    }
    // A pan translates a horizontal plane. Changing its height as tiles
    // stream in would move the camera even after the user stopped dragging.
    fn pan_to(&mut self, p: Vec2) {
        self.nav.panned = true;
        self.nav.landing = None;
        self.notice.clear();
        let (min, max) = self.city.bounds();
        let p = p.clamp(min, max - Vec2::splat(0.01));
        self.nav.orbit.focus.x = p.x;
        self.nav.orbit.focus.z = p.y;
    }
    pub fn select(&mut self, p: Vec2) {
        // Explicit jumps (search, clicks and returning from travel) acquire
        // their own reference height once, independent of later tile loads.
        self.pan_to(p);
        self.nav.panned = false;
        self.nav.orbit.focus.y = self.ground(self.target());
    }
    pub fn home(&mut self) {
        let (min, max) = self.city.bounds();
        self.select((min + max) * 0.5);
        let extent = max - min;
        let size = self.size();
        self.nav.orbit.flat = true;
        self.nav.orbit.yaw = 0.;
        self.nav.orbit.distance = (extent.x * size.y / size.x).max(extent.y) * 2.05;
    }
    pub fn zoom(&mut self, p: Vec2, factor: f32) {
        let size = self.size();
        let anchor = if factor < 1. {
            self.pick_at(p).map(|q| Vec3::new(q.x, self.ground(q), q.y))
        } else {
            None
        };
        self.nav.orbit.zoom(p, size, factor, anchor);
        self.pan_to(self.target());
    }
    pub fn press_map(&mut self, rotate: bool) {
        self.nav.press = Some((self.pointer, rotate || self.nav.ctrl));
        self.nav.moved = false;
    }
    pub fn drag_map(&mut self, next: Vec2) {
        let Some((start, rotate)) = self.nav.press else {
            return;
        };
        if !self.nav.moved && start.distance(next) < 4. {
            return;
        }
        let old = if self.nav.moved { self.pointer } else { start };
        self.nav.click = None;
        self.nav.moved = true;
        let size = self.size();
        let orbit = &mut self.nav.orbit;
        if rotate {
            let delta = (next - old) * 3. / size.y;
            orbit.yaw += delta.x;
            if !orbit.flat {
                orbit.tilt = (orbit.tilt - delta.y).clamp(0.01, 1.25);
            }
        } else {
            let delta = orbit.at_plane(old, size) - orbit.at_plane(next, size);
            let next = orbit.focus.xz() + delta;
            self.pan_to(next);
        }
    }
    // Intersect the displayed terrain in front-to-back order. Measurements
    // and landings always use the real unscaled height at that location.
    fn pick_at(&self, pointer: Vec2) -> Option<Vec2> {
        let orbit = self.nav.orbit;
        let eye = orbit.eye();
        let ray = orbit.ray(pointer, self.size());
        let (min, max) = self.city.bounds();
        let above = |t: f32| {
            let p = eye + ray * t;
            let h = if self.nav.measuring && self.nav.street_measure {
                self.city
                    .street_height(&self.tiles, p.xz(), self.nav.lower_street)
                    .unwrap_or_else(|| self.ground(p.xz()))
            } else {
                self.ground(p.xz())
            };
            p.y - orbit.focus.y - (h - orbit.focus.y) * self.nav.exaggeration()
        };
        let far = (eye.y + 5000.) / (-ray.y).max(0.04);
        let step = (orbit.distance / 160.).clamp(1., 60.);
        let mut lo = 0.;
        for _ in 0..4096 {
            let mut hi = lo + step;
            if hi > far {
                break;
            }
            if above(hi) <= 0. {
                for _ in 0..14 {
                    let mid = (lo + hi) * 0.5;
                    if above(mid) > 0. {
                        lo = mid
                    } else {
                        hi = mid
                    }
                }
                let p = (eye + ray * hi).xz();
                return (p.cmpge(min).all() && p.cmplt(max).all()).then_some(p);
            }
            lo = hi;
        }
        None
    }
    pub fn release_map(&mut self) {
        if !matches!(self.nav.press.take(), Some((_, false))) || self.nav.moved {
            return;
        }
        let Some(p) = self.pick_at(self.pointer) else {
            return;
        };
        if self.nav.measuring {
            let pts = &mut self.nav.points;
            if pts.len() == 2 {
                pts.clear()
            }
            pts.push(p);
        } else {
            let radius = (self.nav.orbit.distance / self.size().y * 9.).clamp(0.5, 25.);
            let cursor = self.pointer / self.ctx.pixels_per_point();
            if let Some(place) =
                self.nav
                    .public
                    .pick(&self.city, p, radius, egui::pos2(cursor.x, cursor.y))
            {
                self.select(place);
                self.nav.layers = true;
                return;
            }
            let now = Instant::now();
            if self.nav.click.take().is_some_and(|(t, p)| {
                t.elapsed().as_millis() < 350 && p.distance(self.pointer) < 8.
            }) {
                self.zoom(self.size() * 0.5, 0.5);
            } else {
                self.select(p);
                self.nav.click = Some((now, self.pointer));
            }
        }
    }
    pub fn demo(&mut self, id: &str) {
        self.leave_car();
        self.keys.clear();
        self.nav.dismiss();
        self.nav.active = true;
        let pose = edinmap_travel::demo(id).unwrap();
        self.select(pose.position.xz());
        self.nav.landing = Some(Landing::Demo(id.to_owned()));
        self.try_landing();
    }
    pub fn drive(&mut self) {
        if !self.nav.active {
            self.nav.orbit.yaw = self.camera.bearing();
            self.back_to_map();
        } else if self.nav.panned {
            // Resolve the visible centre after a level pan across a hill.
            if let Some(p) = self.pick_at(self.size() * 0.5) {
                self.select(p);
            }
        }
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        self.nav.landing = Some(Landing::Car {
            yaw: self.nav.orbit.yaw,
        });
        self.try_landing();
    }
    fn land_car(&mut self, focus: Vec2, yaw: f32) {
        let Some(pose) = edinmap_travel::car::landing(focus, yaw, |p, last| {
            self.city.floor(&self.tiles, p, last)
        }) else {
            self.notice = "No room for the car here. Select a nearby street.".into();
            return;
        };
        self.camera = Camera {
            pos: pose.position,
            fly: false,
            yaw: pose.yaw,
            pitch: pose.pitch,
            look_offset: 0.,
        };
        self.car = Some(Default::default());
        self.nav.travel_fov = 1.06;
        self.nav.shared_eye = None;
        self.nav.active = false;
        self.notice.clear();
        #[cfg(target_os = "macos")]
        match crate::engine::Engine::start() {
            Ok(engine) => self.engine = Some(engine),
            Err(e) => self.notice = format!("Audio unavailable: {e}"),
        }
    }
    pub fn back_to_map(&mut self) {
        if self.car.is_some() {
            self.nav.orbit.yaw = self.camera.yaw;
        }
        self.leave_car();
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        self.nav.active = true;
        self.nav.shared_eye = None;
        self.nav.travel_fov = 1.06;
        self.select(self.camera.pos.xz());
    }
    pub fn travel(&mut self, fly: bool) {
        if self.car.is_some() {
            self.back_to_map();
        }
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        if !self.nav.active {
            if self.camera.fly != fly {
                self.toggle()
            }
            return;
        }
        // After a level pan on a hill, the terrain under the centre ring
        // can be in front of or behind the virtual pan plane.
        if let Some(p) = self.pick_at(self.size() * 0.5) {
            self.select(p);
        }
        self.nav.landing = Some(Landing::Standard(fly));
        self.try_landing();
    }
    fn try_landing(&mut self) {
        if self.nav.landing.is_none() {
            return;
        }
        let p = self.target();
        let cells = nearby(&self.city, p, 61., &Default::default());
        let north_bank = p.y < self.city.grid.north;
        if (!north_bank && !self.city.grid.tile(p).is_some_and(|id| self.city.has(id)))
            || cells.iter().any(|(id, _)| self.failed.contains(id))
        {
            self.notice = "Choose a point inside the detailed city area.".into();
            self.nav.landing = None;
            return;
        }
        if cells.iter().any(|(id, _)| !self.tiles.contains_key(id)) {
            return;
        }
        let fly = match self.nav.landing.take() {
            Some(Landing::Car { yaw }) => return self.land_car(p, yaw),
            Some(Landing::Demo(id)) => {
                let pose = edinmap_travel::demo(&id).unwrap();
                if id == "car" {
                    return self.land_car(p, pose.yaw);
                }
                let mut pos = pose.position;
                if id != "drone" {
                    let Some(h) = self.city.floor(&self.tiles, p, Some(pos.y)) else {
                        self.notice = "Demo surface unavailable".into();
                        return;
                    };
                    pos.y = h;
                }
                self.camera = Camera {
                    pos,
                    fly: id == "drone",
                    yaw: pose.yaw,
                    pitch: pose.pitch,
                    look_offset: 0.,
                };
                self.nav.travel_fov = 1.06;
                self.nav.shared_eye = None;
                self.nav.active = false;
                return;
            }
            Some(Landing::Link(v)) => return self.land_shared(v),
            Some(Landing::Standard(fly)) => fly,
            None => return,
        };
        self.nav.travel_fov = 1.06;
        self.nav.shared_eye = None;
        self.camera = Camera {
            pos: Vec3::new(
                p.x,
                self.ground(p) + crate::interface::UI.flight.height,
                p.y,
            ),
            fly: true,
            yaw: self.nav.orbit.yaw,
            look_offset: 0.,
            pitch: crate::interface::UI.flight.pitch,
        };
        self.notice.clear();
        if !fly {
            self.toggle();
            if self.camera.fly {
                self.notice = "No clear walking surface here. Select a nearby street.".into();
                return;
            }
        }
        self.nav.active = false;
    }
    pub fn update_map(&mut self, dt: f32) {
        let held = |k| i32::from(self.keys.contains(&k)) as f32;
        let orbit = self.nav.orbit;
        let right = orbit.right().xz();
        let delta = right * (held(Key::ArrowRight) - held(Key::ArrowLeft))
            + right.perp() * (held(Key::ArrowDown) - held(Key::ArrowUp));
        if delta != Vec2::ZERO {
            self.pan_to(self.target() + delta * orbit.distance * 0.45 * dt)
        }
        self.try_landing();
    }
}
