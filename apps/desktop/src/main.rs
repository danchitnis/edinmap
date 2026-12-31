mod atlas;
mod daylight;
mod display;
mod glazing;
mod graphics;
mod graphics_check;
mod lamps;
use graphics::{Effects, Priority};
mod benchmark;
mod city;
#[cfg(target_os = "macos")]
mod engine;
mod gamepad;
use edinmap_travel::{walking, Input, Pose, TravelMode};
use render::Model;

mod horizon;
mod inspect;
mod interface;
mod map_check;
mod map_ui;
use interface::UI;
#[path = "../../../modes/cycling/macos/mod.rs"]
mod cycling;
mod navigation;
mod phone;
mod public_layers;
mod render;
mod replay;
mod share;
mod street_model;
mod streets;
mod survey;

use anyhow::{Context, Result};
use city::{City, Tile};
use glam::{Vec2, Vec3, Vec3Swizzles};
use render::{Frame, Renderer};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{mpsc, Arc},
    time::Instant,
};
use winit::{
    application::ApplicationHandler,
    event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent},
    event_loop::{ActiveEventLoop, EventLoop},
    keyboard::{KeyCode as Key, PhysicalKey},
    window::{Window, WindowId},
};

fn default_visibility_km() -> f32 {
    12.
}

#[derive(Clone, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(default)]
struct Settings {
    walk_speed: f32,
    controller_vibration: bool,
    vibration_strength: u8,
    wind_speed: f32,
    wind_from: f32,
    eye_height: f32,
    adaptive: bool,
    priority: Priority,
    #[serde(skip_serializing_if = "Option::is_none")]
    reflections: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    contact: Option<bool>,
    target: u32,
    scale: f32,
    #[serde(default = "default_visibility_km")]
    visibility_km: f32,
    range: f32,
    detail: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    shadows: Option<bool>,
    overlay: bool,
    levels: [u8; 7],
    atmosphere: [u8; 2],
    profile: graphics::Preset,
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            walk_speed: 2.6,
            controller_vibration: true,
            vibration_strength: 100,
            wind_speed: 0.,
            wind_from: 270.,
            eye_height: 1.68,
            adaptive: true,
            priority: Priority::Automatic,
            reflections: None,
            contact: None,
            target: 60,
            scale: 1.,
            visibility_km: default_visibility_km(),
            range: 1250.,
            detail: 500.,
            shadows: None,
            overlay: false,
            levels: [2; 7],
            atmosphere: [2, 2],
            profile: graphics::Preset::Ultra,
        }
    }
}
fn settings_path() -> PathBuf {
    std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_default()
        .join("Library/Application Support/Edinmap/settings.json")
}
impl Settings {
    fn save(&self) -> Result<()> {
        let path = settings_path();
        std::fs::create_dir_all(path.parent().unwrap())?;
        std::fs::write(path, serde_json::to_vec(self)?)?;
        Ok(())
    }
}
struct Camera {
    pos: Vec3,
    yaw: f32,
    look_offset: f32,
    pitch: f32,
    fly: bool,
}
impl Camera {
    fn at(view: &city::View) -> Self {
        Self {
            pos: view.pos.into(),
            yaw: view.yaw,
            look_offset: 0.,
            pitch: view.pitch,
            fly: !view.walk,
        }
    }
    fn bearing(&self) -> f32 {
        self.yaw + self.look_offset
    }
    fn look(&mut self, dx: f32, dy: f32) {
        if self.fly {
            self.look_offset += dx;
        } else {
            self.yaw += dx;
        }
        self.pitch = (self.pitch + dy).clamp(-1.5, 1.5);
    }
    fn forward(&self) -> Vec2 {
        Vec2::new(self.yaw.sin(), -self.yaw.cos())
    }
    fn direction(&self) -> Vec3 {
        Vec3::new(
            self.bearing().sin() * self.pitch.cos(),
            self.pitch.sin(),
            -self.bearing().cos() * self.pitch.cos(),
        )
    }
    fn eye(&self) -> Vec3 {
        self.pos + Vec3::Y * if self.fly { 0. } else { 1.68 }
    }
}
fn adapter(instance: &wgpu::Instance, surface: Option<&wgpu::Surface>) -> Result<wgpu::Adapter> {
    pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
        compatible_surface: surface,
        ..Default::default()
    }))
    .context("No compatible graphics adapter")
}
type LoadedTile = Result<(Tile, render::Mesh)>;
struct Game {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    config: wgpu::SurfaceConfiguration,
    renderer: Renderer,
    frame: Frame,
    texture: egui::TextureId,
    ctx: egui::Context,
    ui: egui_winit::State,
    paint: egui_wgpu::Renderer,
    extended_paint: Option<egui_wgpu::Renderer>,
    standard_format: wgpu::TextureFormat,
    hdr_unavailable: bool,
    city: Arc<City>,
    tiles: HashMap<i32, Tile>,
    requests: mpsc::Sender<i32>,
    results: mpsc::Receiver<(i32, LoadedTile)>,
    street_worker: streets::Worker,
    pending: Option<i32>,
    failed: HashSet<i32>,
    driving: Option<Box<dyn TravelMode>>,
    gamepad: gamepad::Adapter,
    vibration_active: bool,
    occluded: bool,
    bike: cycling::Panel,
    #[cfg(target_os = "macos")]
    engine: Option<engine::Engine>,
    camera: Camera,
    nav: navigation::Navigation,
    show_minimap: bool,
    phone: phone::Phone,
    keys: HashSet<Key>,
    pointer: Vec2,
    stick: Vec2,
    speed: f32,
    drag: bool,
    settings: Settings,
    save_pending: bool,
    menu: bool,
    settings_expanded: bool,
    survey: survey::Browser,
    share: share::Panel,
    notice: String,
    last: Instant,
    stats: Instant,
    frames: u32,
    distant: usize,
    ms: f32,
    scale: f32,
    effects: Effects,
    clock: daylight::Clock,
    shutter_time: Option<f64>,
    benchmark: bool,
    motion: Instant,
    last_pose: [Vec3; 2],
    cpu: [f32; 2],
    display_wait: f32,
    collapsed: bool,
    selected: Option<usize>,
}
fn nearby(city: &City, pos: Vec2, range: f32, failed: &HashSet<i32>) -> Vec<(i32, f32)> {
    let grid = &city.grid;
    let r = grid.span as f32 * 0.5;
    let mut near: Vec<_> = (0..grid.cols * grid.rows)
        .filter(|id| city.has(*id) && !failed.contains(id))
        .map(|id| {
            let dist = ((grid.origin(id) + Vec2::splat(r) - pos).abs() - Vec2::splat(r))
                .max(Vec2::ZERO)
                .length();
            (id, dist)
        })
        .filter(|(_, dist)| *dist < range)
        .collect();
    near.sort_by(|a, b| a.1.total_cmp(&b.1));
    near.truncate(48);
    near
}
impl Game {
    fn new(window: Arc<Window>, city: Arc<City>) -> Result<Self> {
        let instance = wgpu::Instance::default();
        let surface = instance.create_surface(window.clone())?;
        let adapter = adapter(&instance, Some(&surface))?;
        let renderer = pollster::block_on(Renderer::new(&adapter, &city))?;
        let size = window.inner_size();
        let mut config = surface
            .get_default_config(&adapter, size.width.max(1), size.height.max(1))
            .context("No display format")?;
        if let Some(format) = surface
            .get_capabilities(&adapter)
            .formats
            .into_iter()
            .find(|f| !f.is_srgb() && *f != render::HDR)
        {
            config.format = format;
        }
        surface.configure(&renderer.device, &config);
        let ctx = egui::Context::default();
        ctx.style_mut(|style| {
            style.visuals.override_text_color = Some(egui::Color32::from_rgb(235, 242, 250));
            style.visuals.selection.bg_fill = egui::Color32::from_rgb(26, 88, 127);
            style.animation_time = 0.;
        });
        let ui = egui_winit::State::new(
            ctx.clone(),
            egui::ViewportId::ROOT,
            window.as_ref(),
            Some(window.scale_factor() as f32),
            None,
            None,
        );
        let mut paint = egui_wgpu::Renderer::new(&renderer.device, config.format, None, 1, false);
        let frame = Frame::new(&renderer.device, [config.width, config.height]);
        let texture = paint.register_native_texture(
            &renderer.device,
            &frame.display,
            wgpu::FilterMode::Linear,
        );
        let standard_format = config.format;
        // Keep egui's texture IDs stable across display and profile changes.
        let extended_paint = surface
            .get_capabilities(&adapter)
            .formats
            .contains(&render::HDR)
            .then(|| {
                let mut p = egui_wgpu::Renderer::new(&renderer.device, render::HDR, None, 1, false);
                let id = p.register_native_texture(
                    &renderer.device,
                    &frame.display,
                    wgpu::FilterMode::Linear,
                );
                debug_assert_eq!(id, texture);
                p
            });
        let (requests, inbox) = mpsc::channel();
        let (outbox, results) = mpsc::channel();
        let source = city.clone();
        let uploader = renderer.uploader();
        std::thread::spawn(move || {
            while let Ok(id) = inbox.recv() {
                let result = source.load(id).map(|mut tile| {
                    let mesh = uploader.prepare(&source, &mut tile);
                    (tile, mesh)
                });
                if outbox.send((id, result)).is_err() {
                    break;
                }
            }
        });
        let mut settings: Settings = std::fs::read(settings_path())
            .ok()
            .and_then(|v| serde_json::from_slice(&v).ok())
            .unwrap_or_default();
        settings.migrate();
        let scale = settings.scale;
        let camera = Camera::at(&city.views[0]);
        let street_worker = streets::Worker::new(city.clone(), renderer.device.clone());
        Ok(Self {
            window,
            surface,
            config,
            renderer,
            frame,
            texture,
            ctx,
            ui,
            paint,
            extended_paint,
            standard_format,
            hdr_unavailable: false,
            street_worker,
            nav: navigation::Navigation::new(&city),
            show_minimap: true,
            phone: phone::Phone::default(),
            city,
            tiles: HashMap::new(),
            requests,
            results,
            pending: None,
            failed: HashSet::new(),
            camera,
            driving: None,
            gamepad: Default::default(),
            vibration_active: false,
            occluded: false,
            bike: cycling::Panel::default(),
            #[cfg(target_os = "macos")]
            engine: None,
            keys: HashSet::new(),
            pointer: Vec2::ZERO,
            stick: Vec2::ZERO,
            speed: 0.,
            drag: false,
            settings,
            save_pending: false,
            menu: false,
            settings_expanded: false,
            survey: survey::Browser::default(),
            share: share::Panel::default(),
            notice: String::new(),
            last: Instant::now(),
            stats: Instant::now(),
            frames: 0,
            distant: 0,
            ms: 16.7,
            effects: Effects::default(),
            clock: daylight::Clock::default(),
            shutter_time: None,
            benchmark: false,
            motion: Instant::now(),
            last_pose: [Vec3::ZERO; 2],
            cpu: [0.; 2],
            display_wait: 0.,
            collapsed: false,
            selected: None,
            scale,
        })
    }
    fn stream(&mut self) {
        if let Ok((id, result)) = self.results.try_recv() {
            self.pending = None;
            match result {
                Ok((tile, mesh)) => {
                    self.renderer.install(id, &tile, mesh);
                    self.tiles.insert(id, tile);
                }
                Err(e) => {
                    self.notice = format!("{e:#}");
                    self.failed.insert(id);
                }
            }
        }
        if self.pending.is_some() {
            return;
        }
        let near = nearby(
            &self.city,
            self.target(),
            if self.nav.active && self.nav.orbit.distance > 6500. {
                400.
            } else {
                self.settings.range
            },
            &self.failed,
        );
        self.tiles.retain(|id, _| near.iter().any(|v| v.0 == *id));
        self.renderer.retain(&self.tiles);
        if let Some(&(id, _)) = near.iter().find(|(id, _)| !self.tiles.contains_key(id)) {
            if self.requests.send(id).is_ok() {
                self.pending = Some(id)
            }
        }
    }
    fn stop_vibration(&mut self) {
        self.vibration_active = false;
        gamepad::set_enabled(false);
        self.gamepad.feedback = Default::default();
    }
    fn leave_vehicle(&mut self) {
        self.bike.close();
        self.renderer.model = Model::Car;
        self.gamepad = Default::default();
        self.driving = None;
        self.renderer.vehicle_frame = None;
        #[cfg(target_os = "macos")]
        {
            self.engine = None;
        }
    }
    fn toggle(&mut self) {
        self.leave_vehicle();
        self.keys.clear();
        self.drag = false;
        if self.camera.fly {
            let pos = self.camera.pos.xz();
            for step in 0..=40 {
                let r = step as f32 * 1.5;
                for i in 0..(step * 5).max(1) {
                    let p = pos
                        + Vec2::from_angle(
                            i as f32 * std::f32::consts::TAU / (step * 5).max(1) as f32,
                        ) * r;
                    if let Some(y) = self.city.floor(&self.tiles, p, None) {
                        self.camera = Camera {
                            pos: Vec3::new(p.x, y, p.y),
                            pitch: 0.,
                            yaw: self.camera.bearing(),
                            look_offset: 0.,
                            fly: false,
                        };
                        self.notice.clear();
                        return;
                    }
                }
            }
            self.notice = "No open street nearby. Fly closer or wait for tiles.".to_string();
        } else {
            self.camera.fly = true;
            self.camera.pos.y += 45.;
            self.camera.pitch = -0.46;
            self.notice.clear();
        }
    }
    fn update(&mut self, dt: f32) {
        self.bike.service();
        if self.bike.riding {
            if self.menu || self.survey.open || self.share.open {
                self.bike.pause();
            }
            let now = self.bike.now();
            let frame = self.bike.ride.tick(dt, now, self.camera.pos.y, &|p, y| {
                self.city.floor(&self.tiles, p, Some(y))
            });
            self.bike.blocked = frame.is_none();
            if let Some(frame) = frame {
                self.camera.pos = frame.body.position;
                self.camera.pitch = frame.body.pitch;
                self.camera.yaw = frame.body.yaw;
                self.speed = frame.speed;
                self.renderer.vehicle_frame = Some(frame);
            } else {
                self.speed = 0.;
            }
            return;
        }
        if self.phone.active {
            self.speed = 0.;
            self.gamepad = Default::default();
            self.stick = Vec2::ZERO;
            if self.phone.live() {
                let held = |k| f32::from(self.keys.contains(&k));
                let step = dt * 0.9 / self.phone.zoom;
                self.camera.look(
                    (held(Key::ArrowRight) - held(Key::ArrowLeft)) * step,
                    (held(Key::ArrowUp) - held(Key::ArrowDown)) * step,
                );
            }
            return;
        }
        if self.menu || self.survey.open || self.share.open {
            self.gamepad = Default::default();
            self.speed = 0.;
            self.stick = Vec2::ZERO;
            return;
        }
        let pad = if self.window.has_focus()
            && !self.bike.editing
            && !self.nav.search
            && !self.nav.info
            && !self.nav.layers
            && !self.nav.measuring
            && self.nav.landing.is_none()
            && !self.ctx.wants_keyboard_input()
        {
            self.gamepad.poll()
        } else {
            self.gamepad = Default::default();
            Default::default()
        };
        if self.nav.active {
            if let Some(mode) = pad.select {
                self.start_travel(mode);
            } else {
                self.update_map(dt);
            }
            return;
        }
        if pad.map {
            self.back_to_map();
            return;
        }
        if let Some(mode) = self.driving.as_mut() {
            if pad.view {
                mode.change_view();
            }
            if pad.shift != 0 {
                mode.shift(pad.shift);
            }
        }
        let held = |key| f32::from(self.keys.contains(&key));
        let flying = self.camera.fly && self.driving.is_none();
        if flying && pad.view {
            self.camera.look_offset = 0.;
        }
        if !flying && self.driving.is_none() {
            self.camera.look(pad.look * dt * 1.9, pad.pitch * dt * 1.45);
        }
        let movement = |key, arrow| held(key).max(if flying { 0. } else { held(arrow) });
        let lift = held(Key::KeyE) - held(Key::KeyQ);
        let input = Input {
            dt,
            forward: movement(Key::KeyW, Key::ArrowUp)
                - movement(Key::KeyS, Key::ArrowDown)
                - self.stick.y
                + if self.driving.is_some() && pad.lift != 0. {
                    pad.lift
                } else {
                    pad.forward
                },
            right: movement(Key::KeyD, Key::ArrowRight) - movement(Key::KeyA, Key::ArrowLeft)
                + self.stick.x
                + pad.steer,
            turn: if self.driving.is_some() {
                lift + pad.look
            } else {
                held(Key::ArrowRight) - held(Key::ArrowLeft) + pad.look
            },
            pitch: held(Key::ArrowUp) - held(Key::ArrowDown) + pad.pitch,
            lift: lift + pad.lift,
            brake: self.keys.contains(&Key::Space) || pad.brake,
            fast: (self.driving.is_none() && pad.fast)
                || self.keys.contains(&Key::ShiftLeft)
                || self.keys.contains(&Key::ShiftRight),
            walk_speed: self.settings.walk_speed,
            wind: edinmap_travel::car::wind(self.settings.wind_speed, self.settings.wind_from),
        };
        let c = &mut self.camera;
        let before = c.pos;
        let mode: &mut dyn TravelMode = if let Some(mode) = self.driving.as_deref_mut() {
            mode
        } else if c.fly {
            &mut edinmap_travel::drone::Drone
        } else {
            &mut walking::Walk
        };
        let frame = mode.tick(
            Pose {
                position: c.pos,
                yaw: c.yaw,
                pitch: c.pitch,
            },
            input,
            &|p, y| self.city.floor(&self.tiles, p, Some(y)),
        );
        c.pos = frame.body.position;
        c.pitch = frame.body.pitch;
        c.yaw = frame.body.yaw;
        self.speed = frame.speed;
        if self.vibration_active && self.gamepad.connected {
            let feedback = &mut self.gamepad.feedback;
            let effect = if self.driving.is_some() {
                let controlling = pad.lift != 0.
                    || pad.forward != 0.
                    || pad.steer != 0.
                    || pad.brake
                    || pad.shift != 0;
                feedback.drive(dt, &frame, controlling, |p, h| {
                    self.city.road_cover(&self.tiles, p, h)
                })
            } else if flying {
                let moving = pad.forward != 0. || pad.steer != 0. || pad.lift != 0.;
                let speed = if moving && dt > 0. {
                    c.pos.distance(before) / dt
                } else {
                    0.
                };
                feedback.fly(dt, speed)
            } else {
                let stepping = pad.forward != 0. || pad.steer != 0.;
                feedback.walk(
                    dt,
                    if stepping {
                        c.pos.xz().distance(before.xz())
                    } else {
                        0.
                    },
                    stepping && frame.blocked,
                    pad.fast,
                )
            };
            if let Some(output) = effect {
                self.gamepad.play(output, self.settings.vibration_strength);
            }
        }
        if self.driving.is_some() {
            self.renderer.vehicle_frame = Some(frame);
            #[cfg(target_os = "macos")]
            if let Some(engine) = &self.engine {
                engine.update(if self.window.has_focus() {
                    frame.engine
                } else {
                    [32., 0.]
                });
            }
        }
        if c.fly {
            let g = &self.city.grid;
            c.pos.x = c
                .pos
                .x
                .clamp(g.west, g.west + (g.cols as usize * g.span) as f32 - 0.01);
            c.pos.z = c.pos.z.clamp(
                g.north - self.city.extension,
                g.north + (g.rows as usize * g.span) as f32 - 0.01,
            );
            if let Some(id) = g.tile(c.pos.xz()) {
                if !self.city.has(id) {
                    c.pos = before;
                }
                if let Some(t) = self.tiles.get(&id) {
                    c.pos.y = c.pos.y.max(t.height_at(c.pos.xz()) + 1.);
                }
            }
        }
    }
    fn controls(&mut self, ctx: &egui::Context) {
        if self.phone.active {
            self.phone_ui(ctx);
            return;
        }
        let rect = ctx.screen_rect();
        ctx.layer_painter(egui::LayerId::background()).image(
            self.texture,
            rect,
            egui::Rect::from_min_max(egui::Pos2::ZERO, egui::pos2(1., 1.)),
            egui::Color32::WHITE,
        );
        if self.share.open {
            self.share_panel(ctx);
            return;
        }
        if self.survey.open {
            self.survey_dialog(ctx);
            return;
        }
        self.map_ui(ctx);
        self.clock.ui(ctx, self.settings.overlay);
        if self.settings.overlay {
            self.performance_hud(ctx);
        }
        if self.menu {
            let (expanded, save) = graphics::settings_window(ctx, self.settings_expanded, |ui| {
                self.settings_contents(ui);
            });
            self.settings_expanded = expanded;
            if save {
                if let Err(e) = self.settings.save() {
                    self.notice = e.to_string();
                }
                self.menu = false;
            }
        }
    }
    fn settings_contents(&mut self, ui: &mut egui::Ui) {
        self.graphics_controls(ui);
        ui.collapsing("Travel demos", |ui| {
            for (id, label) in [
                ("walk", "Walk · South Bridge"),
                ("drone", "Drone · Old Town"),
                ("car", "Car · Broughton Street"),
                ("motorbike", "Motorbike · Broughton Street"),
            ] {
                if ui.button(label).clicked() {
                    self.demo(id);
                    self.menu = false;
                }
            }
        });
        let s = &mut self.settings;
        ui.checkbox(&mut s.controller_vibration, "Controller vibration");
        #[cfg(target_os = "macos")]
        if s.controller_vibration {
            gamepad::strength_control(ui, &mut s.vibration_strength);
        }
        if self.driving.is_some() {
            ui.collapsing("Driving wind", |ui| {
                ui.add(
                    egui::Slider::new(&mut s.wind_speed, 0.0..=30.0)
                        .step_by(1.)
                        .text("Speed (m/s)"),
                );
                ui.add(
                    egui::Slider::new(&mut s.wind_from, 0.0..=360.0)
                        .step_by(15.)
                        .text("From (°)"),
                );
                ui.small("0° north · 90° east · 180° south · 270° west");
            });
        }
        ui.collapsing("Navigation", |ui| {
            ui.add(
                egui::Slider::new(&mut s.walk_speed, 0.5..=8.)
                    .step_by(0.1)
                    .text("Walking speed (m/s)"),
            );
            ui.add(
                egui::Slider::new(
                    self.nav.shared_eye.as_mut().unwrap_or(&mut s.eye_height),
                    0.8..=2.5,
                )
                .step_by(0.01)
                .text("Eye height (m)"),
            );
            ui.separator();
        });
        ui.collapsing("Views", |ui| {
            ui.horizontal_wrapped(|ui| {
                for view in &self.city.views {
                    if ui.button(&view.label).clicked() {
                        self.nav.dismiss();
                        self.nav.active = false;
                        self.camera = Camera::at(view);
                        self.driving = None;
                        self.renderer.vehicle_frame = None;
                        #[cfg(target_os = "macos")]
                        {
                            self.engine = None;
                        }
                        self.menu = false;
                        self.keys.clear();
                        self.notice.clear();
                    }
                }
            });
        });
        ui.collapsing("Data credits", |ui| {
            egui::ScrollArea::vertical()
                .max_height(180.)
                .show(ui, |ui| {
                    ui.label(
                        std::fs::read_to_string(self.city.root.join("credits.txt"))
                            .unwrap_or_default(),
                    );
                });
        });
    }
    fn draw(&mut self, capture: Option<PathBuf>, interactive: bool) -> Result<()> {
        let now = Instant::now();
        self.clock.tick(now.duration_since(self.last).as_secs_f64());
        if self.phone.active || !self.window.has_focus() {
            self.stats = now;
            self.frames = 0;
        }
        let dt = now.duration_since(self.last).as_secs_f32().min(0.08);
        self.last = now;
        self.frames += 1;
        let elapsed = self.stats.elapsed().as_secs_f32();
        if elapsed >= 0.65 {
            if !self.benchmark {
                self.settings.target = self
                    .window
                    .current_monitor()
                    .and_then(|m| {
                        m.video_modes()
                            .map(|v| v.refresh_rate_millihertz())
                            .chain(m.refresh_rate_millihertz())
                            .max()
                    })
                    .map_or(60, |hz| hz.div_ceil(1000).max(24));
            }
            self.ms = 1000. * elapsed / self.frames as f32;
            self.stats = now;
            self.frames = 0;
            // Background presentation can be throttled by the window server.
            // Its frame times say nothing about foreground rendering capacity.
            if self.window.has_focus() {
                self.scale = self.effects.step(&self.settings, self.scale, self.ms);
            }
        }
        let still = now.duration_since(self.motion).as_millis() > 350;
        self.effects.settle(&self.settings, &mut self.scale, still);
        let focused = interactive && !self.occluded && self.window.has_focus();
        let allow =
            focused && self.settings.controller_vibration && self.settings.vibration_strength > 0;
        if allow != self.vibration_active {
            gamepad::set_enabled(allow);
            self.vibration_active = allow;
        }
        self.stream();
        self.update(dt);
        let after_update = Instant::now();
        self.cpu[0] += 0.09 * (now.elapsed().as_secs_f32() * 1000. - self.cpu[0]);
        let pos = self.target();
        let close = streets::available(&self.city)
            && if self.nav.active {
                self.nav.layer == atlas::Layer::Buildings && self.nav.orbit.distance < 900.
            } else {
                !self.camera.fly
                    || self
                        .city
                        .grid
                        .tile(pos)
                        .and_then(|id| self.tiles.get(&id))
                        .is_some_and(|tile| self.camera.pos.y - tile.height_at(pos) < 42.)
            };
        let width = if self.nav.active {
            let o = self.nav.orbit;
            streets::map_span(
                o.distance,
                self.size().x / self.size().y.max(1.),
                if o.flat { 0. } else { o.tilt },
            )
        } else {
            streets::SPAN
        };
        match self.street_worker.update(close.then_some((pos, width))) {
            Ok(Some(patch)) => self.renderer.paint(patch),
            Err(e) => self.notice = e.to_string(),
            Ok(None) => {}
        }
        let previous = self.settings.clone();
        let input = self.ui.take_egui_input(&self.window);
        let output = self.ctx.clone().run(input, |ctx| self.controls(ctx));
        self.ui
            .handle_platform_output(&self.window, output.platform_output);
        let jobs = self.ctx.tessellate(output.shapes, output.pixels_per_point);
        // Sliders in the menu and the pinned HUD share this path. Update
        // resolution in the same draw as the effect uniforms.
        // Apply opt-out and level changes before returning from the UI frame.
        // The Test button also owns output when the gameplay adapter is idle.
        if previous.controller_vibration != self.settings.controller_vibration
            || previous.vibration_strength != self.settings.vibration_strength
        {
            self.stop_vibration();
        }
        self.save_pending |= interactive && previous != self.settings;
        if self.save_pending && !self.ctx.input(|i| i.pointer.any_down()) {
            self.save_pending = false;
            if let Err(error) = self.settings.save() {
                eprintln!("{error:#}");
            }
        }
        let gpu = &self.renderer;
        let dims = if self.phone.active {
            phone::finder_size(self.size(), self.ctx.pixels_per_point())
        } else {
            [self.config.width, self.config.height].map(|v| ((v as f32 * self.scale) as u32).max(1))
        };
        let hdr =
            !self.hdr_unavailable && self.settings.profile.hdr() && self.nav.uniforms()[0] < 2.;
        // Photo and UI readbacks use the tone-mapped 8-bit path.
        let headroom = display::headroom(
            &self.window,
            hdr && !self.phone.active && capture.is_none() && self.extended_paint.is_some(),
        );
        let extended = headroom > 0.;
        if dims != self.frame.size || self.frame.hdr != hdr || self.frame.extended != extended {
            if hdr {
                gpu.device.push_error_scope(wgpu::ErrorFilter::OutOfMemory);
            }
            let next = Frame::with_output(&gpu.device, dims, hdr, extended);
            self.frame = if hdr && pollster::block_on(gpu.device.pop_error_scope()).is_some() {
                // Don't continuously retry a failed large allocation on every redraw.
                self.hdr_unavailable = true;
                eprintln!("HDR allocation failed. Using SDR for the rest of this session.");
                display::headroom(&self.window, false);
                drop(next);
                Frame::new(&gpu.device, dims)
            } else {
                next
            };
            let format = if self.frame.extended {
                render::HDR
            } else {
                self.standard_format
            };
            if self.config.format != format {
                if self.benchmark {
                    println!("Display {format:?}, headroom {headroom}");
                }
                self.config.format = format;
                self.surface.configure(&gpu.device, &self.config);
            }
            for paint in std::iter::once(&mut self.paint).chain(self.extended_paint.iter_mut()) {
                paint.update_egui_texture_from_wgpu_texture(
                    &gpu.device,
                    &self.frame.display,
                    wgpu::FilterMode::Linear,
                    self.texture,
                );
            }
        }
        let gpu = &mut self.renderer;
        gpu.headroom = headroom;
        let (eye, direction, range) = if self.nav.active {
            let o = self.nav.orbit;
            (
                o.eye(),
                o.direction(),
                (o.distance * 2.1).max(self.settings.visibility_km * 1000.),
            )
        } else {
            if let Some(f) = gpu.vehicle_frame {
                let eye = f.eye;
                let forward = Vec3::new(
                    eye.yaw.sin() * eye.pitch.cos(),
                    eye.pitch.sin(),
                    -eye.yaw.cos() * eye.pitch.cos(),
                );
                (eye.position, forward, self.settings.visibility_km * 1000.)
            } else {
                (
                    self.camera.pos
                        + Vec3::Y
                            * if self.camera.fly {
                                0.
                            } else {
                                self.nav.shared_eye.unwrap_or(self.settings.eye_height)
                            },
                    self.camera.direction(),
                    self.phone.visibility(self.settings.visibility_km * 1000.),
                )
            }
        };
        gpu.map = self.nav.uniforms();
        gpu.travel_fov = gpu
            .vehicle_frame
            .map_or(self.nav.travel_fov, |f| f.fov_degrees.to_radians());
        gpu.lens = if self.phone.active {
            Some(self.phone.zoom)
        } else {
            None
        };
        let cost = if self.phone.active {
            0
        } else {
            self.effects.level
        };
        let moved = self.last_pose != [eye, direction];
        if moved {
            self.last_pose = [eye, direction];
            self.motion = now;
        }
        let utc = if self.phone.shutter.is_some() {
            *self.shutter_time.get_or_insert_with(|| {
                self.clock.utc
                    - self.phone.shutter.map_or(0., |press| {
                        now.saturating_duration_since(press).as_secs_f64()
                    }) * f64::from(self.clock.rate)
            })
        } else {
            self.shutter_time = None;
            self.clock.utc
        };
        gpu.sky = daylight::Sky::at(utc);
        // A paused clock and a settled pose must be independent of the
        // previous frame's exposure, shadow cache and adaptive load.
        gpu.static_view = still && !moved && self.clock.rate == 0;
        gpu.adapt_seconds = if self.phone.shutter.is_some() {
            Some(0.)
        } else if gpu.static_view {
            None
        } else {
            Some(dt)
        };
        gpu.atmosphere = self.settings.atmosphere;
        if self.phone.active {
            gpu.configure(self.settings.levels);
        } else {
            let idle = now.saturating_duration_since(self.motion).as_secs_f32();
            self.effects.fade_facades(&self.settings, dt, idle);
            gpu.configure_motion(&self.settings, cost, dt, idle);
        }
        let before_wait = Instant::now();
        let image = match self.surface.get_current_texture() {
            Ok(v) => v,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                self.surface.configure(&gpu.device, &self.config);
                return Ok(());
            }
            Err(wgpu::SurfaceError::Timeout) => return Ok(()),
            Err(e) => return Err(e.into()),
        };
        let after_wait = Instant::now();
        self.display_wait += 0.09
            * (after_wait.duration_since(before_wait).as_secs_f32() * 1000. - self.display_wait);
        gpu.timings.begin(
            &gpu.device,
            self.settings.overlay && !self.phone.active && self.window.has_focus(),
        );
        let view = image.texture.create_view(&Default::default());
        let screen = egui_wgpu::ScreenDescriptor {
            size_in_pixels: [self.config.width, self.config.height],
            pixels_per_point: output.pixels_per_point,
        };
        let mut encoder = gpu.device.create_command_encoder(&Default::default());
        if !self.phone.reviewing() {
            self.distant = gpu.draw(
                &self.frame,
                eye,
                direction,
                range,
                if self.phone.active {
                    self.settings.detail.max(500.) * self.phone.zoom.max(1.)
                } else {
                    self.effects.distance(&self.settings)
                },
                &mut encoder,
            );
        }
        for (id, delta) in &output.textures_delta.set {
            for paint in std::iter::once(&mut self.paint).chain(self.extended_paint.iter_mut()) {
                paint.update_texture(&gpu.device, &gpu.queue, *id, delta);
            }
        }
        let paint = if self.frame.extended {
            self.extended_paint.as_mut().unwrap()
        } else {
            &mut self.paint
        };
        let commands = paint.update_buffers(&gpu.device, &gpu.queue, &mut encoder, &jobs, &screen);
        let copy = capture.as_ref().map(|_| {
            gpu.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("UI check"),
                size: image.texture.size(),
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: self.config.format,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
            })
        });
        let copy_view = copy.as_ref().map(|t| t.create_view(&Default::default()));
        for (i, target) in std::iter::once(&view).chain(copy_view.as_ref()).enumerate() {
            let pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                timestamp_writes: if i == 0 { gpu.timings.pass(3) } else { None },
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: target,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                ..Default::default()
            });
            paint.render(&mut pass.forget_lifetime(), &jobs, &screen);
        }
        gpu.timings.resolve(&mut encoder);
        gpu.queue
            .submit(commands.into_iter().chain([encoder.finish()]));
        gpu.timings.submitted();
        self.cpu[1] += 0.09
            * ((before_wait.duration_since(after_update) + after_wait.elapsed()).as_secs_f32()
                * 1000.
                - self.cpu[1]);
        self.window.pre_present_notify();
        image.present();
        if self.phone.ready(self.pending.is_none()) {
            let rgb = gpu.read_rgb(&self.frame)?;
            self.phone
                .finish(&self.ctx, self.frame.size, rgb, &self.city.name);
        }
        if let (Some(texture), Some(file)) = (copy, capture) {
            use std::io::Write;
            let mut f = std::fs::File::create_new(file)?;
            writeln!(f, "P6\n{} {}\n255", texture.width(), texture.height())?;
            f.write_all(&gpu.read_texture(&texture)?)?;
        }
        for id in &output.textures_delta.free {
            self.paint.free_texture(id);
            if let Some(p) = &mut self.extended_paint {
                p.free_texture(id);
            }
        }
        Ok(())
    }
}
struct App {
    city: Arc<City>,
    game: Option<Game>,
    benchmark: Option<benchmark::Run>,
    check: Option<map_check::Check>,
    error: Option<anyhow::Error>,
}
impl ApplicationHandler for App {
    fn resumed(&mut self, event: &ActiveEventLoop) {
        if self.game.is_some() {
            return;
        }
        let window = event
            .create_window(
                Window::default_attributes()
                    .with_title(format!("Edinmap  ·  {}", self.city.name))
                    .with_inner_size(
                        if self.benchmark.as_ref().is_some_and(|b| b.site.is_some()) {
                            winit::dpi::Size::Physical(winit::dpi::PhysicalSize::new(1280, 800))
                        } else {
                            winit::dpi::Size::Logical(winit::dpi::LogicalSize::new(1180., 760.))
                        },
                    ),
            )
            .unwrap();
        let mut game =
            Game::new(Arc::new(window), self.city.clone()).expect("Desktop initialization");
        if self.benchmark.is_some() && std::env::var_os("EDINMAP_FULLSCREEN").is_some() {
            game.window
                .set_fullscreen(Some(winit::window::Fullscreen::Borderless(None)));
        }
        if let Some(run) = &self.benchmark {
            if let Err(e) = run.prepare(&mut game) {
                self.error = Some(e);
                event.exit();
                return;
            }
        }
        if self.check.is_some() {
            game.settings = Settings::default();
            game.scale = 1.;
        }
        self.game = Some(game);
    }
    fn exiting(&mut self, _: &ActiveEventLoop) {
        // macOS Cmd-Q can go straight to LoopExiting without CloseRequested.
        gamepad::set_enabled(false);
    }
    fn about_to_wait(&mut self, event: &ActiveEventLoop) {
        use winit::event_loop::ControlFlow;
        let Some(g) = self.game.as_ref() else { return };
        event.set_control_flow(ControlFlow::Wait);
        if self.benchmark.is_none() && self.check.is_none() {
            if g.window.is_minimized() == Some(true) {
                return;
            }
            if !g.window.has_focus() {
                let next = g.last + std::time::Duration::from_millis(100);
                if Instant::now() < next {
                    event.set_control_flow(ControlFlow::WaitUntil(next));
                    return;
                }
            }
        }
        g.window.request_redraw();
    }
    fn window_event(&mut self, event: &ActiveEventLoop, _: WindowId, e: WindowEvent) {
        let Some(g) = self.game.as_mut() else { return };
        // The check feeds egui its own pointer events. Real pointer movement
        // between a synthetic press and the next redraw can redirect that tap.
        if self.check.is_some()
            && matches!(
                e,
                WindowEvent::CursorMoved { .. }
                    | WindowEvent::CursorEntered { .. }
                    | WindowEvent::CursorLeft { .. }
                    | WindowEvent::MouseInput { .. }
                    | WindowEvent::MouseWheel { .. }
                    | WindowEvent::PinchGesture { .. }
            )
        {
            return;
        }
        // The offline macOS build uses the system pasteboard without
        // activating a global clipboard listener.
        if g.share.open {
            if let WindowEvent::KeyboardInput { event: k, .. } = &e {
                if k.state == ElementState::Pressed
                    && !k.repeat
                    && k.physical_key == PhysicalKey::Code(Key::KeyV)
                    && g.ui.egui_input().modifiers.command
                {
                    g.share.paste();
                    return;
                }
            }
        }
        let response = g.ui.on_window_event(&g.window, &e);
        if g.share.open {
            match &e {
                WindowEvent::KeyboardInput { event: k, .. } => {
                    if k.state == ElementState::Pressed
                        && k.physical_key == PhysicalKey::Code(Key::Escape)
                    {
                        g.share.open = false;
                    }
                    return;
                }
                WindowEvent::MouseInput { .. }
                | WindowEvent::PinchGesture { .. }
                | WindowEvent::RotationGesture { .. }
                | WindowEvent::MouseWheel { .. }
                | WindowEvent::CursorMoved { .. } => return,
                _ => {}
            }
        }
        if g.survey.open {
            match &e {
                WindowEvent::KeyboardInput { event, .. } => {
                    if event.state == ElementState::Pressed
                        && event.physical_key == PhysicalKey::Code(Key::Escape)
                    {
                        g.survey.close();
                    }
                    return;
                }
                WindowEvent::MouseInput { .. }
                | WindowEvent::PinchGesture { .. }
                | WindowEvent::RotationGesture { .. }
                | WindowEvent::MouseWheel { .. }
                | WindowEvent::CursorMoved { .. } => return,
                _ => {}
            }
        }
        match e {
            WindowEvent::CloseRequested => {
                g.stop_vibration();
                g.bike.close();
                let start = Instant::now();
                while g.bike.ride.trainer.stopping && start.elapsed().as_secs_f32() < 3.2 {
                    std::thread::sleep(std::time::Duration::from_millis(15));
                    g.bike.service();
                }
                if self.check.is_some() {
                    self.error = Some(anyhow::anyhow!("Map check interrupted"));
                }
                if self.benchmark.is_none() && self.check.is_none() {
                    if let Err(e) = g.settings.save() {
                        eprintln!("{e:#}");
                    }
                }
                event.exit()
            }
            WindowEvent::Resized(size) if size.width > 0 && size.height > 0 => {
                g.config.width = size.width;
                g.config.height = size.height;
                g.surface.configure(&g.renderer.device, &g.config);
            }
            WindowEvent::Occluded(hidden) => {
                g.occluded = hidden;
                if hidden {
                    g.stop_vibration();
                    g.bike.pause();
                }
            }
            WindowEvent::Destroyed => g.stop_vibration(),
            WindowEvent::Focused(focused) => {
                if !focused {
                    g.stop_vibration();
                    g.bike.pause();
                    g.bike.shift = false;
                    g.gamepad = Default::default();
                    g.bike.ride.route.end_drag(false);
                    #[cfg(target_os = "macos")]
                    if let Some(engine) = &g.engine {
                        engine.update([32., 0.]);
                    }
                    g.keys.clear();
                    g.drag = false;
                    g.nav.press = None;
                    g.nav.ctrl = false;
                    g.stick = Vec2::ZERO;
                }
                g.stats = Instant::now();
                g.last = g.stats;
                g.frames = 0;
            }
            WindowEvent::RedrawRequested => {
                if event.exiting() {
                    return;
                }
                if let Err(e) = g.draw(
                    self.check.as_ref().and_then(map_check::Check::capture),
                    self.check.is_none() && self.benchmark.is_none(),
                ) {
                    self.error = Some(e);
                    event.exit();
                    return;
                }
                let step = if let Some(run) = &mut self.benchmark {
                    Some(run.tick(g))
                } else {
                    self.check.as_mut().map(|check| check.tick(g))
                };
                if let Some(result) = step {
                    match result {
                        Ok(false) => {}
                        Ok(true) => event.exit(),
                        Err(e) => {
                            self.error = Some(e);
                            event.exit();
                        }
                    }
                }
            }
            WindowEvent::KeyboardInput { event: k, .. } => {
                if let PhysicalKey::Code(code) = k.physical_key {
                    if k.state == ElementState::Released {
                        g.keys.remove(&code);
                    } else if !k.repeat && g.phone.active {
                        g.phone_key(code);
                    } else if !k.repeat {
                        let map = g.nav.active;
                        match code {
                            Key::Escape if g.bike.editing => {
                                if g.bike.ride.route.dragged().is_some() {
                                    g.bike.ride.route.end_drag(false);
                                } else {
                                    g.bike.editing = false;
                                }
                            }
                            Key::Escape if g.clock.open => g.clock.open = false,
                            Key::Escape if g.selected.take().is_some() => {}
                            Key::Escape => {
                                g.keys.clear();
                                g.drag = false;
                                if g.menu {
                                    g.menu = false;
                                    let _ = g.settings.save();
                                } else if !g.nav.dismiss() {
                                    if map {
                                        g.menu = true
                                    } else {
                                        g.back_to_map()
                                    }
                                }
                            }
                            Key::F3 => {
                                g.selected = None;
                                g.settings.overlay = !g.settings.overlay;
                            }
                            _ if g.menu || g.ctx.wants_keyboard_input() => {}
                            Key::BracketLeft | Key::BracketRight if g.bike.riding => g
                                .bike
                                .ride
                                .gears
                                .shift(if code == Key::BracketRight { 1 } else { -1 }),
                            Key::KeyM if g.bike.riding => g.back_to_map(),
                            _ if g.bike.riding => {}
                            Key::KeyP if g.city.survey.is_some() => g.open_survey(),
                            Key::BracketLeft | Key::BracketRight if g.driving.is_some() => {
                                g.driving
                                    .as_mut()
                                    .unwrap()
                                    .shift(if code == Key::BracketRight { 1 } else { -1 });
                            }
                            Key::KeyV if g.driving.is_some() => {
                                g.driving.as_mut().unwrap().change_view()
                            }
                            Key::KeyC if !map && !g.camera.fly => g.open_phone(),
                            Key::KeyF if !map && g.camera.fly => g.camera.look_offset = 0.,
                            Key::KeyM if !map => g.back_to_map(),
                            Key::Tab if !map => g.select_travel(if g.camera.fly {
                                interface::TravelChoice::Walk
                            } else {
                                interface::TravelChoice::Drone
                            }),
                            Key::KeyR if map => {
                                g.nav = navigation::Navigation::new(&g.city);
                                g.notice.clear();
                                g.keys.clear();
                            }
                            Key::Home if map => g.home(),
                            Key::Equal | Key::NumpadAdd if map => g.zoom(g.size() * 0.5, UI.zoom),
                            Key::Minus | Key::NumpadSubtract if map => {
                                g.zoom(g.size() * 0.5, 1. / UI.zoom)
                            }
                            Key::KeyR if g.driving.is_some() => {
                                if let Some(mode) = g.travel_choice() {
                                    g.start_travel(mode);
                                }
                            }
                            Key::KeyR => {
                                g.camera = Camera::at(&g.city.views[0]);
                                g.keys.clear();
                                g.notice.clear();
                            }
                            _ if !response.consumed => {
                                g.keys.insert(code);
                            }
                            _ => {}
                        }
                    }
                }
            }
            WindowEvent::ModifiersChanged(m) => {
                g.nav.ctrl = m.state().control_key();
                g.bike.shift = m.state().shift_key();
            }
            WindowEvent::MouseInput {
                button: button @ (MouseButton::Left | MouseButton::Right),
                state,
                ..
            } => {
                if state == ElementState::Released {
                    g.drag = false;
                    if g.nav.active {
                        g.release_map()
                    }
                } else if !response.consumed && !g.menu {
                    g.clock.open = false;
                    if g.nav.active {
                        g.press_map(button == MouseButton::Right)
                    } else {
                        g.drag = true
                    }
                }
            }
            WindowEvent::PinchGesture { delta, .. } if g.phone.active => {
                g.phone.magnify((delta as f32).exp())
            }
            WindowEvent::PinchGesture { delta, .. }
                if g.nav.active && !g.menu && !response.consumed =>
            {
                g.zoom(g.pointer, (-delta as f32).exp())
            }
            WindowEvent::RotationGesture { delta, .. }
                if g.nav.active && !g.menu && !response.consumed =>
            {
                g.nav.orbit.yaw += delta.to_radians()
            }
            WindowEvent::CursorMoved { position, .. } => {
                let next = Vec2::new(position.x as f32, position.y as f32);
                if g.nav.active {
                    g.drag_map(next)
                } else if g.drag && !g.phone.active && g.driving.is_none() && !g.bike.riding {
                    let d = (next - g.pointer) * 0.003;
                    g.camera.look(d.x, -d.y);
                }
                g.pointer = next;
            }
            WindowEvent::MouseWheel { delta, .. }
                if !g.menu && (g.phone.active || !response.consumed) =>
            {
                let (x, y) = match delta {
                    MouseScrollDelta::LineDelta(x, y) => (x * 20., y * 20.),
                    MouseScrollDelta::PixelDelta(p) => (p.x as f32, p.y as f32),
                };
                if g.nav.active {
                    g.zoom(g.pointer, (-y * 0.003).exp());
                    return;
                }
                if g.driving.is_some() || g.bike.riding {
                    return;
                }
                if g.phone.active {
                    g.phone.magnify((y * 0.003).exp())
                } else if !g.camera.fly && y > 0. && y > x.abs() {
                    g.open_phone()
                } else {
                    g.camera.look(x * 0.003, y * 0.003)
                }
            }
            _ => {}
        }
    }
}
fn main() -> Result<()> {
    let mut args = std::env::args()
        .skip(1)
        .filter(|a| !a.starts_with("-psn_"))
        .peekable();
    let path = if let Some(p) = args.next_if(|a| !a.starts_with("--")) {
        PathBuf::from(p)
    } else {
        let exe = std::env::current_exe()?;
        let contents = exe.ancestors().nth(2).context("No app resources")?;
        // Finder launches must never fall through to an unrelated pack.
        let bundled = contents.join("Resources/edinburgh");
        anyhow::ensure!(
            bundled.join("city.json").is_file(),
            "Missing bundled map. Rebuild Edinmap.app or pass an explicit city directory."
        );
        bundled
    };
    let city = Arc::new(City::open(&path)?);
    println!("Edinmap · {} · {}", city.city, city.revision);
    match args.next().as_deref() {
        Some("--verify") => city.verify(),
        Some("--check-graphics") => graphics_check::run(&city),
        Some("--verify-floodlights") => {
            let file = PathBuf::from(args.next().context("Cache file required")?);
            render::floodlights::verify(&city, &file)
        }
        Some("--export-floodlights") => {
            let file = PathBuf::from(args.next().context("Output file required")?);
            render::floodlights::export(&city, &file)
        }
        Some("--export-lights")=>lamps::export(&city,std::path::Path::new(&args.next().context("Output file required")?)),
        Some("--walk-route") => replay::walk_route(&city, &args.next().context("Pass a route file")?),
        Some("--replay") => replay::compare(&city, &args.next().context("Pass a route file")?),
        Some(mode @ ("--snapshot" | "--profile" | "--snapshots" | "--lighting-views")) => inspect::run(&city, mode, args),
        action @ (None | Some("--benchmark"|"--check-map")) => {
            let events = EventLoop::new()?;
            let mut app = App {
                city,
                game: None,
                check: if action==Some("--check-map"){Some(map_check::Check::new(args.next().context("Pass a new directory")?.into(),args.next())?)}else{None},
                benchmark: if action==Some("--benchmark") {
                    let target = args.next().map(|v| v.parse()).transpose()?.unwrap_or(60);
                    let seconds = args.next().map(|v| v.parse()).transpose()?.unwrap_or(20);
                    Some(benchmark::Run::new(target, seconds,&args.next().unwrap_or_else(||"high".into()),args.next())?)
                } else {
                    None
                },
                error: None,
            };
            events.run_app(&mut app)?;
            if let Some(err) = app.error {
                return Err(err);
            }
            if let Some(run) = app.benchmark {
                anyhow::ensure!(run.finished, "Benchmark interrupted");
            }
            Ok(())
        }
        _ => anyhow::bail!(
            "Expected a pack directory and optionally --verify, --check-graphics, --replay FILE, --walk-route FILE, --benchmark, --check-map DIRECTORY or --lighting-views DIRECTORY [km], --snapshot OUTPUT.ppm [view] [km], --snapshots DIRECTORY [km] or --profile [view] [km] [low]"
        ),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn drone_free_look_preserves_travel() {
        let mut c = Camera {
            pos: Vec3::ZERO,
            yaw: 0.3,
            pitch: 0.,
            look_offset: 0.,
            fly: true,
        };
        let before = c.forward();
        c.look(std::f32::consts::FRAC_PI_2, 0.15);
        assert!(before.dot(c.direction().xz()).abs() < 0.0001);
        assert_eq!(before, c.forward());
        c.pos = edinmap_travel::drone::Drone
            .tick(
                Pose {
                    position: c.pos,
                    yaw: c.yaw,
                    pitch: c.pitch,
                },
                Input {
                    dt: 10. / 24.,
                    forward: 1.,
                    ..Default::default()
                },
                &|_, _| None,
            )
            .body
            .position;
        assert!(c.pos.xz().distance(before * 10.) < 0.0001);
        c.look_offset = 0.;
        assert!(before.dot(c.direction().xz()) > 0.98);
        c.fly = false;
        c.look(1., 0.);
        assert!(before.distance(c.forward()) > 0.5);
    }
    #[test]
    fn vibration_preferences_keep_opt_out_and_bound_strength() {
        let defaults: Settings = serde_json::from_str("{}").unwrap();
        assert!(defaults.controller_vibration);
        assert_eq!(defaults.vibration_strength, 100);
        let mut s: Settings = serde_json::from_str(r#"{"controller_vibration":false}"#).unwrap();
        assert!(!s.controller_vibration);
        assert_eq!(s.vibration_strength, 100);
        for (input, expected) in [(0, 0), (65, 65), (110, 100)] {
            s.vibration_strength = input;
            s.migrate();
            assert_eq!(s.vibration_strength, expected);
            assert!(!s.controller_vibration);
        }
    }
    #[test]
    fn old_preferences_do_not_limit_visibility() {
        let mut json = serde_json::to_value(Settings::default()).unwrap();
        json.as_object_mut().unwrap().remove("visibility_km");
        json["range"] = serde_json::json!(500.);
        let s: Settings = serde_json::from_value(json).unwrap();
        assert_eq!(s.range, 500.);
        assert_eq!(s.visibility_km, 12.);
    }
    #[test]
    fn adaptation() {
        let peak = || Effects {
            level: 3,
            ..Effects::default()
        };
        let s = Settings::default();
        assert!(peak().step(&s, 1., 30.) < 1.);
        assert_eq!(peak().step(&s, 0.45, 60.), 0.45);
        assert!(peak().step(&s, 0.6, 12.) > 0.6);
        for target in [30, 60] {
            let s = Settings {
                target,
                ..Settings::default()
            };
            let mut scale = 1.;
            for _ in 0..16 {
                scale = peak().step(&s, scale, 2000. / target as f32)
            }
            assert_eq!(scale, 0.45);
            for _ in 0..32 {
                scale = peak().step(&s, scale, 800. / target as f32)
            }
            assert_eq!(scale, 1.);
            assert_eq!(peak().step(&s, 0.8, 1080. / target as f32), 0.8);
        }
    }
}
