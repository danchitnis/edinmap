// Map and travel share the resident city. Resolve a landing only once the
// selected tile and its neighbours have collision data.
use crate::{
    atlas::{Layer, Orbit},
    interface::TravelChoice,
    nearby, Camera, City, Game, Key, Model,
};
use glam::{Vec2, Vec3, Vec3Swizzles};
use std::time::Instant;

pub enum Landing {
    Standard(bool),
    Cycling,
    Driving { yaw: f32, model: Model },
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
    fn place_bike_pin(&mut self, p: Vec2, moving: bool) {
        let route = &mut self.bike.ride.route;
        if !route.freehand {
            for dx in [-20., 0., 20.] {
                for dz in [-20., 0., 20.] {
                    if let Some(id) = self.city.grid.tile(p + Vec2::new(dx, dz)) {
                        if !self.bike.cells.contains(&id)
                            && self.city.cycling_surfaces(id, route).is_ok()
                        {
                            self.bike.cells.insert(id);
                        }
                    }
                }
            }
        }
        let ok = if moving {
            route.drag_to(p)
        } else {
            route.add(p)
        };
        self.notice = if ok {
            String::new()
        } else if route.freehand {
            "Keep neighbouring points at least 1 m apart".into()
        } else {
            "Move farther from the next point or turn off snapping".into()
        };
    }
    pub fn press_map(&mut self, rotate: bool) {
        if self.bike.editing && !rotate && !self.nav.ctrl {
            let orbit = self.nav.orbit;
            let hit = self
                .bike
                .ride
                .route
                .pins()
                .enumerate()
                .filter_map(|(i, p)| {
                    let y =
                        orbit.focus.y + (self.ground(p) - orbit.focus.y) * self.nav.exaggeration();
                    let q = orbit.project(Vec3::new(p.x, y, p.y), self.size())?;
                    let offset = q - self.pointer;
                    (offset.length() <= 14. * self.ctx.pixels_per_point()).then_some((i, offset))
                })
                .min_by(|a, b| a.1.length_squared().total_cmp(&b.1.length_squared()));
            if let Some((i, delta)) = hit {
                self.bike.ride.route.begin_drag(i);
                self.bike.pin_offset = delta;
            }
        }
        self.bike.removing = self.bike.shift;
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
        if self.bike.ride.route.dragged().is_some() {
            if self.bike.editing && !self.bike.removing {
                if let Some(p) = self.pick_at(next + self.bike.pin_offset) {
                    self.place_bike_pin(p, true);
                }
            }
            return;
        }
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
        if let Some(i) = self.bike.ride.route.dragged() {
            self.nav.press = None;
            self.bike.ride.route.end_drag(self.bike.editing);
            if self.bike.editing && self.bike.removing && !self.nav.moved {
                self.bike.ride.route.remove(i);
                self.notice.clear();
            }
            return;
        }
        if !matches!(self.nav.press.take(), Some((_, false))) || self.nav.moved {
            return;
        }
        if self.bike.editing && self.bike.removing {
            return;
        }
        let Some(p) = self.pick_at(self.pointer) else {
            return;
        };
        if self.bike.editing {
            self.place_bike_pin(p, false);
            return;
        }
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
        self.leave_vehicle();
        self.keys.clear();
        self.nav.dismiss();
        self.nav.active = true;
        let pose = edinmap_travel::demo(id).unwrap();
        self.select(pose.position.xz());
        self.nav.landing = Some(Landing::Demo(id.to_owned()));
        self.try_landing();
    }
    /// The route editor and a confirmed ride are both the Bike selection.
    pub fn travel_choice(&self) -> Option<TravelChoice> {
        use TravelChoice::*;
        if self.bike.editing || self.bike.riding {
            Some(Bike)
        } else if self.nav.active {
            None
        } else if self.driving.is_some() {
            Some(if self.renderer.model == Model::Motorbike {
                Motorbike
            } else {
                Car
            })
        } else {
            Some(if self.camera.fly { Drone } else { Walk })
        }
    }

    pub fn select_travel(&mut self, next: TravelChoice) {
        if self.travel_choice() == Some(next) {
            if self.bike.editing {
                self.bike.ride.route.end_drag(false);
                self.bike.editing = false;
            } else {
                self.back_to_map();
            }
            return;
        }
        self.start_travel(next);
    }

    /// Resolve the live position once, before changing renderer, input or
    /// trainer state. The chase camera can be looking at a different street.
    pub fn start_travel(&mut self, next: TravelChoice) {
        use TravelChoice::*;
        self.gamepad = Default::default();
        if self.bike.editing {
            self.bike.ride.route.end_drag(false);
            self.bike.editing = false;
        }
        if !self.nav.active {
            if next == Bike {
                self.nav.orbit.distance = self.nav.orbit.distance.min(180.);
            }
            self.nav.orbit.yaw = self.camera.bearing();
            self.back_to_map();
        } else if self.nav.panned {
            if let Some(p) = self.pick_at(self.size() * 0.5) {
                self.select(p);
            }
        }
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        self.notice.clear();
        self.nav.landing = Some(match next {
            Bike => {
                self.nav.orbit.flat = true;
                self.bike.editing = true;
                return;
            }
            Drone | Walk => Landing::Standard(next == Drone),
            Car | Motorbike => Landing::Driving {
                model: if next == Car {
                    Model::Car
                } else {
                    Model::Motorbike
                },
                yaw: self.nav.orbit.yaw,
            },
        });
        self.try_landing();
    }
    fn land_vehicle(&mut self, focus: Vec2, yaw: f32, model: Model) {
        let sample = |p, last| {
            self.city.floor_with_clearance(
                &self.tiles,
                p,
                last,
                if model == Model::Car { 1.38 } else { 0. },
            )
        };
        let (pose, id) = match model {
            Model::Car => (edinmap_travel::car::landing(focus, yaw, sample), "car"),
            Model::Motorbike => (
                edinmap_travel::motorbike::landing(focus, yaw, sample),
                "motorbike",
            ),
            Model::Cycling => unreachable!(),
        };
        let Some(pose) = pose else {
            self.notice = format!("No room for the {id} here. Select a nearby street.");
            return;
        };
        self.camera = Camera {
            pos: pose.position,
            fly: false,
            yaw: pose.yaw,
            pitch: pose.pitch,
            look_offset: 0.,
        };
        self.driving = edinmap_travel::enter(id);
        self.renderer.model = model;
        self.gamepad = Default::default();
        self.nav.travel_fov = 1.06;
        self.nav.shared_eye = None;
        self.nav.active = false;
        self.notice.clear();
        #[cfg(target_os = "macos")]
        match crate::engine::Engine::start(model == Model::Motorbike) {
            Ok(engine) => self.engine = Some(engine),
            Err(e) => self.notice = format!("Audio unavailable: {e}"),
        }
    }
    pub fn back_to_map(&mut self) {
        if self.driving.is_some() || self.bike.riding {
            self.nav.orbit.yaw = self.camera.yaw;
        }
        self.leave_vehicle();
        self.keys.clear();
        self.drag = false;
        self.nav.dismiss();
        self.nav.active = true;
        self.nav.shared_eye = None;
        self.nav.travel_fov = 1.06;
        self.select(self.camera.pos.xz());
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
            Some(Landing::Cycling) => {
                let Some(y) = self.city.floor(&self.tiles, p, None) else {
                    self.bike.editing = true;
                    self.notice = "Choose a starting point with road clearance".into();
                    return;
                };
                self.camera = Camera {
                    pos: Vec3::new(p.x, y, p.y),
                    fly: false,
                    yaw: 0.,
                    pitch: 0.,
                    look_offset: 0.,
                };
                self.nav.active = false;
                self.bike.ride.confirm();
                self.bike.ride.demo_rpm = 80.;
                self.bike.riding = true;
                self.bike.blocked = false;
                self.renderer.model = Model::Cycling;
                return;
            }
            Some(Landing::Driving { yaw, model }) => return self.land_vehicle(p, yaw, model),
            Some(Landing::Demo(id)) => {
                let pose = edinmap_travel::demo(&id).unwrap();
                if id == "car" || id == "motorbike" {
                    return self.land_vehicle(
                        p,
                        pose.yaw,
                        if id == "car" {
                            Model::Car
                        } else {
                            Model::Motorbike
                        },
                    );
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
    pub fn update_map(&mut self, dt: f32, pad: crate::gamepad::Controls) {
        // Land at the displayed centre, without moving it on the button frame.
        if let Some(mode) = pad.select {
            self.start_travel(mode);
            return;
        }
        let held = |k| i32::from(self.keys.contains(&k)) as f32;
        let arrows = Vec2::new(
            held(Key::ArrowRight) - held(Key::ArrowLeft),
            held(Key::ArrowUp) - held(Key::ArrowDown),
        );
        let orbit = self.nav.orbit;
        let stick = Vec2::new(pad.steer, pad.forward).clamp_length_max(1.);
        let pan = arrows * 0.45 + stick * 0.55;
        if pan != Vec2::ZERO {
            let right = orbit.right().xz();
            let delta = right * pan.x - right.perp() * pan.y;
            self.pan_to(self.target() + delta * orbit.distance * dt);
        }
        self.nav.orbit.yaw += pad.look * dt * 1.7;
        if pad.pitch != 0. && (!orbit.flat || pad.pitch > 0.) {
            // Leave the overhead view gradually instead of restoring the old tilt.
            let tilt = if orbit.flat { 0. } else { orbit.tilt };
            self.nav.orbit.flat = false;
            self.nav.orbit.tilt = (tilt + pad.pitch * dt).clamp(0.01, 1.25);
        }
        if pad.lift != 0. {
            self.zoom(self.size() * 0.5, (-pad.lift * dt * 1.8).exp());
        }
        self.try_landing();
    }
}
