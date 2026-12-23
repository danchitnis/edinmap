mod atlas;
mod graphics;
use graphics::{Effects, Priority};
mod benchmark;
mod city;
#[path = "../../../modes/drone/mod.rs"]
mod drone;
mod horizon;
mod inspect;
mod interface;
mod map_check;
mod map_ui;
use interface::UI;
mod navigation;
mod phone;
mod render;
mod replay;
mod share;
mod streets;
mod survey;
#[path = "../../../modes/walking/mod.rs"]
mod walking;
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

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(default)]
struct Settings {
    walk_speed: f32,
    eye_height: f32,
    adaptive: bool,
    priority: Priority,
    reflections: bool,
    contact: bool,
    target: u32,
    scale: f32,
    #[serde(default = "default_visibility_km")]
    visibility_km: f32,
    range: f32,
    detail: f32,
    #[serde(default = "shadows_default")]
    shadows: bool,
    overlay: bool,
}
fn shadows_default() -> bool {
    true
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            walk_speed: 2.6,
            eye_height: 1.68,
            adaptive: true,
            priority: Priority::Balanced,
            reflections: true,
            contact: true,
            target: 60,
            scale: 1.,
            visibility_km: default_visibility_km(),
            range: 1250.,
            detail: 500.,
            shadows: true,
            overlay: false,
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
    city: Arc<City>,
    tiles: HashMap<i32, Tile>,
    requests: mpsc::Sender<i32>,
    results: mpsc::Receiver<(i32, LoadedTile)>,
    street_worker: streets::Worker,
    pending: Option<i32>,
    failed: HashSet<i32>,
    camera: Camera,
    nav: navigation::Navigation,
    phone: phone::Phone,
    keys: HashSet<Key>,
    pointer: Vec2,
    stick: Vec2,
    speed: f32,
    drag: bool,
    settings: Settings,
    menu: bool,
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
            .find(|f| !f.is_srgb())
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
        settings.target = settings.target.clamp(24, 120);
        settings.eye_height = settings.eye_height.clamp(0.8, 2.5);
        settings.walk_speed = settings.walk_speed.clamp(0.5, 8.);
        settings.scale = settings.scale.clamp(0.5, 1.);
        settings.visibility_km = settings.visibility_km.clamp(2., 30.);
        settings.range = settings.range.clamp(400., 2000.);
        settings.detail = settings.detail.clamp(60., 1000.);
        let scale = settings.scale;
        let camera = Camera::at(&city.views[0]);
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
            street_worker: streets::Worker::new(city.clone()),
            nav: navigation::Navigation::new(&city),
            phone: phone::Phone::default(),
            city,
            tiles: HashMap::new(),
            requests,
            results,
            pending: None,
            failed: HashSet::new(),
            camera,
            keys: HashSet::new(),
            pointer: Vec2::ZERO,
            stick: Vec2::ZERO,
            speed: 0.,
            drag: false,
            settings,
            menu: false,
            survey: survey::Browser::default(),
            share: share::Panel::default(),
            notice: String::new(),
            last: Instant::now(),
            stats: Instant::now(),
            frames: 0,
            distant: 0,
            ms: 16.7,
            effects: Effects::default(),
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
    fn toggle(&mut self) {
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
        if self.phone.active {
            self.speed = 0.;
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
            self.speed = 0.;
            self.stick = Vec2::ZERO;
            return;
        }
        if self.nav.active {
            self.update_map(dt);
            return;
        }
        let held = |k| f32::from(self.keys.contains(&k));
        let c = &mut self.camera;
        if c.fly {
            c.yaw += (held(Key::ArrowRight) - held(Key::ArrowLeft)) * dt * UI.flight.turn;
            c.pitch = (c.pitch + (held(Key::ArrowUp) - held(Key::ArrowDown)) * dt).clamp(-1.5, 1.5);
        }
        let f = c.forward();
        let down = |k, arrow| held(k).max(if c.fly { 0. } else { held(arrow) });
        let dir = (f
            * (down(Key::KeyW, Key::ArrowUp) - down(Key::KeyS, Key::ArrowDown) - self.stick.y)
            + f.perp()
                * (down(Key::KeyD, Key::ArrowRight) - down(Key::KeyA, Key::ArrowLeft)
                    + self.stick.x))
            .normalize_or_zero();
        let fast = held(Key::ShiftLeft) > 0. || held(Key::ShiftRight) > 0.;
        if c.fly {
            let before = c.pos;
            drone::advance(
                &mut c.pos,
                dir,
                held(Key::KeyE) - held(Key::KeyQ),
                dt * if fast {
                    UI.flight.fast
                } else {
                    UI.flight.speed
                },
            );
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
        } else {
            let before = c.pos;
            walking::advance(
                &mut c.pos,
                dir,
                dt * self.settings.walk_speed * if fast { 2. } else { 1. },
                |p, y| self.city.floor(&self.tiles, p, Some(y)),
            );
            self.speed = c.pos.xz().distance(before.xz()) / dt.max(0.0001);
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
        if self.settings.overlay {
            self.performance_hud(ctx);
        }
        if self.menu {
            egui::Window::new("Graphics & navigation")
                .frame(map_ui::panel().inner_margin(16.))
                .collapsible(false)
                .resizable(false)
                .vscroll(true)
                .max_height((ctx.screen_rect().height()-100.).max(160.))
                .default_width(342.)
                .anchor(egui::Align2::CENTER_CENTER, [0., 0.])
                .show(ctx, |ui| {
                    let s = &mut self.settings;
                    ui.checkbox(&mut s.adaptive, "Adaptive resolution and detail");
                    ui.add_enabled_ui(s.adaptive,|ui|{
                        ui.horizontal(|ui|{
                            for (label,p) in [("Quality",Priority::Quality),("Balanced",Priority::Balanced),("Performance",Priority::Performance)]{
                                if ui.selectable_value(&mut s.priority,p,label).changed(){self.effects=Effects::default();self.scale=s.scale;}
                            }
                        });
                    });
                    ui.add(egui::Slider::new(&mut s.target, 24..=120).text("Target FPS"));
                    ui.add(egui::Slider::new(&mut s.scale, 0.5..=1.).text("Render scale"));
                    if self.city.horizon.is_some(){
                        ui.add(egui::Slider::new(&mut s.visibility_km,2.0..=30.).text("View distance (km)"));
                    }else{
                        ui.label("Near view only. Install a city pack with horizon data for longer views.");
                    }
                    ui.add(
                        egui::Slider::new(&mut s.range, 400.0..=2000.).text("Full detail radius (m)"),
                    );
                    ui.add(egui::Slider::new(&mut s.detail, 60.0..=1000.).text("Walk / drone façades (m)"));
                    ui.checkbox(&mut s.shadows,"Local building shadows");
                    ui.horizontal(|ui|{
                        ui.checkbox(&mut s.reflections,"Glass reflections");
                        ui.checkbox(&mut s.contact,"Contact shading");
                    });
                    ui.checkbox(&mut s.overlay, "Show performance");
                    ui.horizontal(|ui| {
                        for preset in graphics::Preset::ALL {
                            if ui.button(preset.label()).clicked() {
                                preset.apply(s);
                                self.effects=Effects::default();
                                self.scale = s.scale;
                            }
                        }
                    });
                    ui.separator();
                    ui.add(egui::Slider::new(&mut s.walk_speed,0.5..=8.).step_by(0.1).text("Walking speed (m/s)"));
                    ui.add(egui::Slider::new(self.nav.shared_eye.as_mut().unwrap_or(&mut s.eye_height),0.8..=2.5).step_by(0.01).text("Eye height (m)"));
                    ui.separator();
                    ui.label("Jump to a view");
                    ui.horizontal_wrapped(|ui| {
                        for view in &self.city.views {
                            if ui.button(&view.label).clicked() {
                                self.nav.dismiss(); self.nav.active=false;
                                self.camera = Camera::at(view);
                                self.menu = false;
                                self.keys.clear();
                                self.notice.clear();
                            }
                        }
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
                    if ui.button("Save and return").clicked() {
                        if let Err(e) = s.save() {
                            self.notice = e.to_string()
                        }
                        self.menu = false;
                    }
                });
        }
    }
    fn draw(&mut self, capture: Option<PathBuf>) -> Result<()> {
        let now = Instant::now();
        let dt = now.duration_since(self.last).as_secs_f32().min(0.08);
        self.last = now;
        self.frames += 1;
        let elapsed = self.stats.elapsed().as_secs_f32();
        if elapsed >= 0.65 {
            self.ms = 1000. * elapsed / self.frames as f32;
            self.stats = now;
            self.frames = 0;
            // Background presentation can be throttled by the window server.
            // Its frame times say nothing about foreground rendering capacity.
            if self.window.has_focus() {
                self.scale = self.effects.step(&self.settings, self.scale, self.ms);
            }
        }
        if !self.settings.adaptive {
            self.effects = Effects::default();
            self.scale = self.settings.scale;
        }
        self.stream();
        self.update(dt);
        let pos = self.target();
        let close = streets::available(&self.city)
            && if self.nav.active {
                self.nav.layer == atlas::Layer::Buildings && self.nav.orbit.distance < 165.
            } else {
                !self.camera.fly
                    || self
                        .city
                        .grid
                        .tile(pos)
                        .and_then(|id| self.tiles.get(&id))
                        .is_some_and(|tile| self.camera.pos.y - tile.height_at(pos) < 42.)
            };
        match self.street_worker.update(close.then_some(pos)) {
            Ok(Some(patch)) => self.renderer.paint(patch),
            Err(e) => self.notice = e.to_string(),
            Ok(None) => {}
        }
        let gpu = &self.renderer;
        let dims = if self.phone.active {
            phone::finder_size(self.size(), self.ctx.pixels_per_point())
        } else {
            [self.config.width, self.config.height].map(|v| ((v as f32 * self.scale) as u32).max(1))
        };
        if dims != self.frame.size {
            self.frame = Frame::new(&gpu.device, dims);
            self.paint.update_egui_texture_from_wgpu_texture(
                &gpu.device,
                &self.frame.display,
                wgpu::FilterMode::Linear,
                self.texture,
            );
        }
        let input = self.ui.take_egui_input(&self.window);
        let output = self.ctx.clone().run(input, |ctx| self.controls(ctx));
        self.ui
            .handle_platform_output(&self.window, output.platform_output);
        let jobs = self.ctx.tessellate(output.shapes, output.pixels_per_point);
        let gpu = &mut self.renderer;
        let (eye, direction, range) = if self.nav.active {
            let o = self.nav.orbit;
            (
                o.eye(),
                o.direction(),
                (o.distance * 2.1).max(self.settings.visibility_km * 1000.),
            )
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
        };
        gpu.map = self.nav.uniforms();
        gpu.travel_fov = self.nav.travel_fov;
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
        gpu.shadows_on = self.settings.shadows && gpu.map[0] < 2. && cost < 2;
        gpu.effects = [
            u8::from(self.settings.reflections && cost < 1) as f32,
            u8::from(self.settings.contact && cost < 2) as f32,
            u8::from(cost == 0) as f32,
            0.,
        ];
        let image = match self.surface.get_current_texture() {
            Ok(v) => v,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                self.surface.configure(&gpu.device, &self.config);
                return Ok(());
            }
            Err(wgpu::SurfaceError::Timeout) => return Ok(()),
            Err(e) => return Err(e.into()),
        };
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
            self.paint
                .update_texture(&gpu.device, &gpu.queue, *id, delta);
        }
        let commands =
            self.paint
                .update_buffers(&gpu.device, &gpu.queue, &mut encoder, &jobs, &screen);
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
        for target in std::iter::once(&view).chain(copy_view.as_ref()) {
            let pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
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
            self.paint
                .render(&mut pass.forget_lifetime(), &jobs, &screen);
        }
        gpu.queue
            .submit(commands.into_iter().chain([encoder.finish()]));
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
            WindowEvent::Focused(focused) => {
                if !focused {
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
                if let Err(e) = g.draw(self.check.as_ref().and_then(map_check::Check::capture)) {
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
                            Key::F3 => g.settings.overlay = !g.settings.overlay,
                            _ if g.menu || g.ctx.wants_keyboard_input() => {}
                            Key::KeyP if g.city.survey.is_some() => g.open_survey(),
                            Key::KeyC if !map && !g.camera.fly => g.open_phone(),
                            Key::KeyF if !map && g.camera.fly => g.camera.look_offset = 0.,
                            Key::KeyM if !map => g.back_to_map(),
                            Key::Tab if !map => g.toggle(),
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
            WindowEvent::ModifiersChanged(m) => g.nav.ctrl = m.state().control_key(),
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
                } else if g.drag && !g.phone.active {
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
    let mut args = std::env::args().skip(1).filter(|a| !a.starts_with("-psn_"));
    let path = match args.next() {
        Some(p) => PathBuf::from(p),
        None => std::env::current_exe()?
            .ancestors()
            .nth(4)
            .context("Pass the extracted city directory")?
            .join("edinburgh"),
    };
    let city = Arc::new(City::open(&path)?);
    println!("Edinmap · {} · {}", city.city, city.revision);
    match args.next().as_deref() {
        Some("--verify") => city.verify(),
        Some("--walk-route") => replay::walk_route(&city, &args.next().context("Pass a route file")?),
        Some("--replay") => replay::compare(&city, &args.next().context("Pass a route file")?),
        Some(mode @ ("--snapshot" | "--profile" | "--snapshots")) => inspect::run(&city, mode, args),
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
            "Expected a pack directory and optionally --verify, --replay FILE, --walk-route FILE, --benchmark, --check-map DIRECTORY or --snapshot OUTPUT.ppm [view] [km], --snapshots DIRECTORY [km] or --profile [view] [km] [low]"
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
        let dir = c.forward();
        drone::advance(&mut c.pos, dir, 0., 10.);
        assert!(c.pos.xz().distance(before * 10.) < 0.0001);
        c.look_offset = 0.;
        assert!(before.dot(c.direction().xz()) > 0.98);
        c.fly = false;
        c.look(1., 0.);
        assert!(before.distance(c.forward()) > 0.5);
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
        let s = Settings::default();
        assert!(Effects { level: 3 }.step(&s, 1., 30.) < 1.);
        assert_eq!(Effects { level: 3 }.step(&s, 0.45, 60.), 0.45);
        assert!(Effects { level: 3 }.step(&s, 0.6, 12.) > 0.6);
        for target in [30, 60] {
            let s = Settings {
                target,
                ..Settings::default()
            };
            let mut scale = 1.;
            for _ in 0..16 {
                scale = Effects { level: 3 }.step(&s, scale, 2000. / target as f32)
            }
            assert_eq!(scale, 0.45);
            for _ in 0..32 {
                scale = Effects { level: 3 }.step(&s, scale, 800. / target as f32)
            }
            assert_eq!(scale, 1.);
            assert_eq!(
                Effects { level: 3 }.step(&s, 0.8, 1080. / target as f32),
                0.8
            );
        }
    }
}
