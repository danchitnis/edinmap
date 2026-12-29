use edinmap_travel::{
    cycling::{slope, Ride},
    Vec2,
};
fn rgb(value: u32) -> Color32 {
    let [_, r, g, b] = value.to_be_bytes();
    Color32::from_rgb(r, g, b)
}
use egui::{Color32, Pos2, Stroke, Ui};
use std::time::Instant;

#[cfg(target_os = "macos")]
extern "C" {
    fn bike_scan();
    fn bike_choose(index: u32);
    fn bike_disconnect();
    fn bike_write(data: *const u8, len: u32);
    fn bike_event(bytes: *mut u8, len: *mut u32) -> i32;
}
pub struct Panel {
    pub ride: Ride,
    pub riding: bool,
    pub editing: bool,
    pub blocked: bool,
    pub shift: bool,
    pub removing: bool,
    pub setup_open: bool,
    pub pin_offset: Vec2,
    pub cells: std::collections::HashSet<i32>,
    rings: String,
    cassette: String,
    invalid: bool,
    start: Instant,
    message: String,
    devices: Vec<String>,
    connecting: bool,
    closing: bool,
}
impl Default for Panel {
    fn default() -> Self {
        Self {
            ride: Ride::default(),
            riding: false,
            editing: false,
            blocked: false,
            shift: false,
            removing: false,
            setup_open: false,
            pin_offset: Vec2::ZERO,
            rings: String::new(),
            cassette: String::new(),
            invalid: false,
            cells: Default::default(),
            start: Instant::now(),
            message: String::new(),
            devices: vec![],
            connecting: false,
            closing: false,
        }
    }
}
impl Panel {
    pub fn now(&self) -> f64 {
        self.start.elapsed().as_secs_f64()
    }
    pub fn pause(&mut self) {
        self.ride.pause();
        self.service()
    }
    pub fn close(&mut self) {
        self.riding = false;
        self.editing = false;
        self.disconnect()
    }
    fn disconnect(&mut self) {
        self.ride.pause();
        self.closing = self.connecting;
        self.service();
    }
    pub fn service(&mut self) {
        #[cfg(target_os = "macos")]
        // All buffers are borrowed synchronously. Core Bluetooth retains
        // its own copy of outgoing commands on the serial dispatch queue.
        unsafe {
            if !self.connecting {
                return;
            }
            let now = self.now();
            let mut bytes = [0u8; 128];
            let mut len = 0;
            for _ in 0..128 {
                let kind = bike_event(bytes.as_mut_ptr(), &mut len);
                let packet = &bytes[..len as usize];
                match kind {
                    0 => break,
                    1 => self.message = String::from_utf8_lossy(packet).into_owned(),
                    2 => {
                        self.ride.trainer.lost();
                        if self.ride.live {
                            self.ride.pause()
                        }
                        self.connecting = false;
                        self.closing = false;
                        self.devices.clear();
                    }
                    3 => self
                        .devices
                        .push(String::from_utf8_lossy(packet).into_owned()),
                    4 => {
                        self.ride.pause();
                        self.ride.trainer.warning = true;
                        self.closing = true
                    }
                    _ => self.ride.trainer.packet(kind as u16, packet, now),
                }
            }
            let t = &mut self.ride.trainer;
            if let Some(cmd) = t.poll(now) {
                bike_write(cmd.as_ptr(), cmd.len() as u32);
            }
            if (self.closing || t.warning) && !t.stopping && self.connecting {
                bike_disconnect();
                self.connecting = false;
                self.closing = false;
                self.devices.clear();
                t.lost();
                self.message.clear();
            }
        }
    }
    pub fn annotate(&self, painter: &egui::Painter, screen: impl Fn(Vec2) -> Option<Pos2>) {
        let r = &self.ride.route;
        let accent = Color32::from_rgb(103, 226, 255);
        for (i, pair) in r.path.windows(2).enumerate() {
            if let (Some(a), Some(b)) = (screen(pair[0]), screen(pair[1])) {
                painter.line_segment(
                    [a, b],
                    Stroke::new(
                        4_f32,
                        rgb(r
                            .colours
                            .get(i + 1)
                            .copied()
                            .unwrap_or_else(|| slope::colour(None))),
                    ),
                );
            }
        }
        for (i, p) in r.pins().enumerate() {
            if let Some(pos) = screen(p) {
                painter.circle(
                    pos,
                    11.,
                    if r.dragged() == Some(i) {
                        Color32::from_rgb(6, 120, 149)
                    } else {
                        Color32::from_rgb(9, 40, 60)
                    },
                    Stroke::new(2_f32, accent),
                );
                painter.text(
                    pos,
                    egui::Align2::CENTER_CENTER,
                    (i + 1).to_string(),
                    egui::FontId::proportional(12.),
                    Color32::WHITE,
                );
            }
        }
    }
    pub fn editor(&mut self, ui: &mut Ui) -> bool {
        ui.strong("Bike route");
        ui.label("Click to add a point. Drag to move it. Shift-click to remove.");
        let r = &mut self.ride.route;
        let mut snap = !r.freehand;
        if ui.checkbox(&mut snap, "Snap to roads and paths").changed() {
            r.freehand = !snap;
        }
        ui.small(if snap {
            "Includes cycle lanes, pavements and off-road paths."
        } else {
            "Place points freely, including across gaps."
        });
        ui.horizontal(|ui| {
            for (grade, label) in [
                (-0.06, "Downhill"),
                (0., "Flat"),
                (0.05, "Uphill"),
                (0.10, "Steep"),
            ] {
                let (swatch, _) =
                    ui.allocate_exact_size(egui::vec2(10., 12.), egui::Sense::hover());
                ui.painter()
                    .circle_filled(swatch.center(), 4., rgb(slope::colour(Some(grade))));
                ui.small(label);
            }
        });
        if r.pins().len() > 1 && !r.valid() {
            ui.colored_label(
                Color32::LIGHT_RED,
                "Move a point to avoid doubling back or overlapping",
            );
        } else {
            ui.label(format!(
                "{} points · {:.2} km",
                r.pins().len(),
                r.length() / 1000.
            ));
        }
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    r.valid() && r.dragged().is_none(),
                    egui::Button::new("Confirm route"),
                )
                .clicked()
            {
                return true;
            }
            if ui
                .add_enabled(r.can_undo(), egui::Button::new("Undo"))
                .clicked()
            {
                r.undo();
            }
            if ui.button("Cancel").clicked() {
                self.editing = false;
                r.clear();
            }
            false
        })
        .inner
    }
    pub fn drivetrain(&self, ui: &mut Ui) {
        let b = &self.ride;
        let (front, back) = b.gears.pair;
        let ratio = f32::from(front) / f32::from(back);
        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.colored_label(Color32::LIGHT_BLUE, "Gear ratio");
                ui.strong(format!("{ratio:.2}"));
            });
            let (rect, _) = ui.allocate_exact_size(egui::vec2(172., 58.), egui::Sense::hover());
            let painter = ui.painter();
            let hub = rect.center() + egui::vec2(53., 0.);
            let rear = rect.center() - egui::vec2(53., 0.);
            let ring = f32::from(front) * 0.42;
            let cog = f32::from(back) * 0.42;
            let metal = Stroke::new(2.7_f32, Color32::LIGHT_BLUE);
            painter.circle_stroke(hub, ring, metal);
            painter.circle_stroke(rear, cog, metal);
            for angle in [b.rear_angle, b.rear_angle + std::f32::consts::FRAC_PI_2] {
                let v = egui::Vec2::angled(angle) * cog;
                painter.line_segment(
                    [rear - v, rear + v],
                    Stroke::new(1.2_f32, Color32::LIGHT_BLUE),
                );
            }
            painter.circle_filled(rear, 2., Color32::LIGHT_BLUE);
            let pedal = egui::vec2(b.crank.sin(), -b.crank.cos()) * 21.;
            painter.line_segment([hub - pedal, hub + pedal], metal);
            let dx = (cog - ring) / 106.;
            for side in [-1., 1.] {
                let foot = hub + pedal * side;
                let bar = egui::vec2(b.crank.cos(), b.crank.sin()) * 5.;
                painter.line_segment([foot - bar, foot + bar], metal);
                let n = egui::vec2(dx, side * (1. - dx * dx).sqrt());
                let a = rear + n * cog;
                let z = hub + n * ring;
                painter.line_segment([a, z], Stroke::new(0.7_f32, Color32::WHITE));
                let phase = (-side * b.chain_phase).rem_euclid(1.);
                for i in 0..20 {
                    painter.circle_filled(
                        a.lerp(z, (i as f32 + phase) / 20.),
                        1.25,
                        Color32::WHITE,
                    );
                }
            }
        });
    }
    pub fn settings(&mut self, ui: &mut Ui) {
        let b = &mut self.ride;
        let fresh = b
            .trainer
            .sample(self.start.elapsed().as_secs_f64())
            .is_some();
        let g = &mut b.gears;
        ui.horizontal(|ui| {
            ui.strong("Gearing and ride settings");
            if ui.small_button("Close").clicked() {
                self.setup_open = false;
            }
        });
        let unlocked = b.paused && !b.trainer.stopping;
        if g.erg {
            ui.label(format!(
                "Automatic gear · {} W target · 5 W steps",
                g.target
            ));
        } else {
            let floor = g.floor().map_or("—".into(), |w| format!("{w:.0} W"));
            ui.label(format!("{} usable pairs", g.usable));
            ui.label(format!(
                "{:.0} W required · Floor {} · {:.1} N·m requested",
                g.required,
                floor,
                g.torque()
            ));
            if self.connecting {
                if let Some(kg) = b.trainer.profile_kg {
                    ui.label(format!("Trainer profile {kg:.1} kg"));
                } else {
                    ui.label("Trainer profile unavailable · using system mass");
                }
                if let Some(w) = g.watts.filter(|_| g.rpm > 0. && b.live && fresh) {
                    ui.label(format!(
                        "{:.1} N·m measured",
                        w * 60. / (std::f32::consts::TAU * g.rpm)
                    ));
                }
            }
            let mut auto = g.automatic;
            let label = if auto {
                "Easiest gear always selected"
            } else {
                "Always select easiest gear"
            };
            if ui.toggle_value(&mut auto, label).changed() {
                g.set_automatic(auto);
            }
        }
        ui.add_enabled_ui(unlocked, |ui| {
            ui.horizontal(|ui| {
                for i in 0..3 {
                    if ui
                        .selectable_label(i == g.preset, format!("{}×", i + 1))
                        .clicked()
                    {
                        g.select(i, g.pair.0, g.pair.1);
                        self.rings.clear();
                    }
                }
            })
        });
        let rings = g.rings().to_vec();
        let cogs = g.cogs().to_vec();
        ui.add_enabled_ui(!g.erg && !g.automatic, |ui| {
            let mut pair = g.pair;
            ui.horizontal(|ui| {
                ui.label("Chainring");
                for &f in &rings {
                    ui.add_enabled_ui(g.can_select(f, pair.1), |ui| {
                        ui.selectable_value(&mut pair.0, f, f.to_string());
                    });
                }
            });
            for row in cogs.chunks(6) {
                ui.horizontal(|ui| {
                    for &r in row {
                        ui.add_enabled_ui(g.can_select(pair.0, r), |ui| {
                            ui.selectable_value(&mut pair.1, r, r.to_string());
                        });
                    }
                });
            }
            if pair != g.pair {
                g.select(g.preset, pair.0, pair.1);
            }
        });
        ui.separator();
        ui.strong(if unlocked {
            "Bike setup"
        } else {
            "Pause to edit setup"
        });
        {
            ui.add_enabled_ui(unlocked, |ui| {
                if self.rings.is_empty() && !ui.ctx().wants_keyboard_input() {
                    let list =
                        |a: &[u8]| a.iter().map(u8::to_string).collect::<Vec<_>>().join(", ");
                    self.rings = list(&rings);
                    self.cassette = list(&cogs);
                }
                ui.label("Front and rear teeth · 9–12 cogs");
                ui.text_edit_singleline(&mut self.rings);
                ui.text_edit_singleline(&mut self.cassette);
                if ui.button("Update gearing").clicked() {
                    let parse = |s: &str| {
                        s.split([',', ' '])
                            .filter(|v| !v.is_empty())
                            .map(|s| s.parse::<u8>().unwrap_or_default())
                            .collect::<Vec<_>>()
                    };
                    self.invalid = !g.customize(parse(&self.rings), parse(&self.cassette));
                    if !self.invalid {
                        self.rings.clear();
                    }
                }
                if self.invalid {
                    ui.label("Distinct counts from 9 to 60 · 9–12 cogs");
                }
                ui.add(egui::Slider::new(&mut g.environment.wind, -30. ..=30.).text("Wind m/s"));
                ui.add(
                    egui::Slider::new(&mut g.environment.rolling, 0. ..=0.0255)
                        .fixed_decimals(4)
                        .text("Rolling"),
                );
                ui.add(egui::Slider::new(&mut g.environment.drag, 0. ..=2.55).text("Drag kg/m"));
                ui.add(egui::Slider::new(&mut g.mass, 35. ..=200.).text("Total kg"));
                ui.add(
                    egui::Slider::new(&mut g.wheel, 1. ..=3.)
                        .fixed_decimals(3)
                        .text("Wheel m"),
                );
                ui.checkbox(&mut g.inertia, "Simulate inertia");
            });
        }
        ui.label(format!("{} confirmed commands", b.trainer.confirmed));
        if let Some(r) = b.trainer.resistance {
            ui.label(format!("Resistance {r}"));
        }
    }
    pub fn dashboard(
        &mut self,
        ui: &mut Ui,
        grade: f32,
        profile: impl FnOnce(&mut Ui, &[Option<f32>; 21]),
    ) {
        let now = self.now();
        let b = &mut self.ride;
        let unsupported = self.connecting && b.trainer.ready() && !b.trainer.erg_ready();
        ui.horizontal(|ui| {
            if ui
                .selectable_label(!b.gears.erg, "Virtual shifting")
                .clicked()
            {
                b.set_erg(false);
            }
            if ui
                .add_enabled(!unsupported, egui::Button::new("ERG").selected(b.gears.erg))
                .on_hover_text("Constant target power with automatic shifting")
                .clicked()
            {
                b.set_erg(true);
            }
        });
        let g = &mut b.gears;
        let fresh = b.trainer.sample(now).is_some();
        let rpm = if b.paused || b.live && !fresh {
            "—".into()
        } else {
            format!("{:.0}", g.rpm)
        };
        let power = g.watts.map_or("—".into(), |w| format!("{w:.0}"));
        ui.horizontal(|ui| {
            for (name, value) in [
                (
                    if b.live { "Power" } else { "Est. power" },
                    format!("{power} W"),
                ),
                ("Speed", format!("{:.1} km/h", 3.6 * g.speed)),
                ("Cadence", format!("{rpm} rpm")),
            ] {
                ui.vertical(|ui| {
                    ui.colored_label(Color32::LIGHT_BLUE, name);
                    ui.strong(value);
                });
            }
        });
        if !self.blocked {
            profile(ui, &b.profile);
        }
        let state = if b.finished {
            "Finished"
        } else if b.paused {
            "Paused"
        } else if g.blocked {
            "Trainer limit"
        } else if g.coasting {
            "Coasting"
        } else if b.live {
            "Live"
        } else {
            "Demo"
        };
        ui.label(format!(
            "{:.2} / {:.2} km    {:+.1}%    {state}",
            b.distance / 1000.,
            b.route.length() / 1000.,
            grade * 100.
        ));
        if !b.paused && g.at_minimum && !g.coasting {
            ui.label(format!(
                "Minimum load · {:.0} W at {:.0} rpm",
                g.floor().unwrap_or_default(),
                g.rpm
            ));
        }
        ui.horizontal(|ui| {
            if ui
                .add_enabled(
                    if g.erg {
                        g.target > 30
                    } else {
                        !g.automatic && g.can_downshift()
                    },
                    egui::Button::new("−"),
                )
                .clicked()
            {
                g.shift(-1)
            }
            if g.erg {
                ui.strong(format!("{} W", g.target));
            }
            ui.strong(format!(
                "{} {} / {}",
                if g.erg || g.automatic { "Auto" } else { "Gear" },
                g.pair.0,
                g.pair.1
            ));
            if ui
                .add_enabled(
                    if g.erg { g.target < 100 } else { !g.automatic },
                    egui::Button::new("+"),
                )
                .clicked()
            {
                g.shift(1)
            }
        });
        ui.toggle_value(&mut self.setup_open, "Gearing and ride settings");
        if !self.connecting {
            ui.add(egui::Slider::new(&mut b.demo_rpm, 0. ..=130.).text("Demo rpm"));
        }
        if self.blocked {
            ui.label("Road blocked or loading");
        }
        if b.trainer.warning {
            ui.colored_label(Color32::LIGHT_RED, "Load unconfirmed · Check trainer");
        } else if b.trainer.stopping {
            ui.label("Releasing resistance…");
        } else if unsupported && g.erg {
            ui.label("ERG unavailable · Choose Virtual shifting");
        } else if self.connecting && b.trainer.ready() && !fresh {
            ui.label("Waiting for speed and cadence");
        } else if self.connecting && b.trainer.ready() && b.paused {
            ui.label(if g.erg {
                "ERG engages at 40 rpm"
            } else {
                "Starts flat · Load engages at 40 rpm"
            });
        } else if !self.message.is_empty() {
            ui.label(&self.message);
        }
        #[cfg(target_os = "macos")]
        for (i, label) in self.devices.iter().enumerate() {
            if ui.button(label).clicked() {
                unsafe { bike_choose(i as u32) };
                self.devices.clear();
                break;
            }
        }
        ui.horizontal(|ui| {
            if b.paused {
                let ready = !self.blocked
                    && !(b.gears.erg && unsupported)
                    && !b.finished
                    && !b.trainer.stopping
                    && (!self.connecting || b.trainer.ready() && fresh);
                if ui
                    .add_enabled(
                        ready,
                        egui::Button::new(if self.connecting {
                            "Start live"
                        } else {
                            "Ride demo"
                        }),
                    )
                    .clicked()
                {
                    b.resume(self.connecting, now);
                }
            } else if ui.button("Pause").clicked() {
                b.pause();
            }
            #[cfg(target_os = "macos")]
            if ui
                .button(if self.connecting {
                    "Disconnect"
                } else {
                    "Connect KICKR"
                })
                .clicked()
            {
                b.pause();
                if self.connecting {
                    self.closing = true
                } else {
                    self.connecting = true;
                    b.trainer = Default::default();
                    self.message = "Searching…".into();
                    unsafe { bike_scan() }
                }
            }
        });
        self.service();
    }
}
