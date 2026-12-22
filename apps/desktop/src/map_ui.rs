mod icons;
use crate::{atlas::Layer, Game};
use egui::{
    pos2, vec2, Align2, Area, Color32, Context, FontId, Frame, Pos2, Rect, RichText, Stroke,
};
use glam::{Vec2, Vec3};
use icons::{action, button, Icon::*};
use winit::window::Fullscreen;
const ACCENT: Color32 = Color32::from_rgb(125, 211, 252);
pub fn panel() -> Frame {
    Frame::new()
        .fill(Color32::from_rgba_unmultiplied(13, 24, 38, 236))
        .stroke(Stroke::new(1_f32, Color32::from_white_alpha(45)))
        .inner_margin(6.)
        .corner_radius(12.)
}
fn area(id: &str, anchor: Align2, x: f32, y: f32) -> Area {
    Area::new(id.to_owned().into())
        .anchor(anchor, [x, y])
        .movable(false)
}
impl Game {
    pub fn map_ui(&mut self, ctx: &Context) {
        self.stick = Vec2::ZERO;
        let map = self.nav.active;
        if map {
            self.annotate(ctx)
        }
        area("brand", Align2::LEFT_TOP, 16., 16.).show(ctx, |ui| {
            panel().show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 2.;
                    if button(ui, Brand, "Opening map", true) {
                        self.back_to_map();
                        self.nav.orbit = crate::atlas::Orbit::new(&self.city)
                    }
                    ui.label(
                        RichText::new(format!("{} Map", self.city.name))
                            .size(19.)
                            .strong()
                            .color(Color32::WHITE),
                    );
                    ui.add_space(10.);
                    if map {
                        if button(ui, Search, "Find a street or place", self.nav.search) {
                            self.nav.search = !self.nav.search;
                            self.keys.clear();
                            if self.nav.search {
                                ctx.memory_mut(|mem| mem.request_focus("find".into()))
                            }
                        }
                    } else {
                        ui.label(
                            RichText::new(if self.camera.fly { "Drone" } else { "Walking" })
                                .strong()
                                .color(ACCENT),
                        );
                        ui.add_space(8.);
                    }
                });
            });
        });
        area("tools", Align2::RIGHT_TOP, -16., 16.).show(ctx, |ui| {
            panel().show(ui, |ui| {
                ui.horizontal(|ui| {
                    if button(ui, Info, "Map information and controls", self.nav.info) {
                        self.nav.info = !self.nav.info
                    }
                    if button(
                        ui,
                        Screen,
                        "Full screen",
                        self.window.fullscreen().is_some(),
                    ) {
                        self.window
                            .set_fullscreen(if self.window.fullscreen().is_some() {
                                None
                            } else {
                                Some(Fullscreen::Borderless(None))
                            });
                    }
                    if button(ui, Settings, "Settings", self.menu) {
                        self.menu = !self.menu;
                        self.keys.clear();
                        self.drag = false;
                        self.nav.dismiss();
                    }
                })
            });
        });
        area("navigation", Align2::RIGHT_CENTER, -16., 0.).show(ctx, |ui| {
            panel().show(ui, |ui| {
                ui.spacing_mut().item_spacing.y = 3.;
                if map {
                    if button(ui, North(self.nav.orbit.yaw), "Face north", false) {
                        self.nav.orbit.yaw = 0.;
                    }
                    if button(ui, Plus, "Zoom in", false) {
                        self.zoom(self.size() * 0.5, 0.55)
                    }
                    if button(ui, Minus, "Zoom out", false) {
                        self.zoom(self.size() * 0.5, 1. / 0.55)
                    }
                    if button(ui, Home, "Home · Show the full map", false) {
                        self.home()
                    }
                    let flat = self.nav.orbit.flat;
                    if button(
                        ui,
                        Text(if flat { "3D" } else { "2D" }),
                        "Switch perspective",
                        false,
                    ) {
                        self.nav.orbit.flat = !flat
                    }
                }
                if button(ui, Walk, "Walk at street level", !map && !self.camera.fly) {
                    self.travel(false)
                }
                if button(ui, Drone, "Explore by drone", !map && self.camera.fly) {
                    self.travel(true)
                }
            });
        });
        if map {
            self.map_tools(ctx);
            if self.nav.search {
                self.search_ui(ctx)
            }
        } else {
            area("return", Align2::RIGHT_BOTTOM, -16., -36.).show(ctx, |ui| {
                panel().show(ui, |ui| {
                    if action(ui, Layers, "Back to map", false) {
                        self.back_to_map()
                    }
                });
            });
            self.travel_hud(ctx);
        }
        if self.nav.info {
            egui::Window::new("Map information and controls").open(&mut self.nav.info).collapsible(false).resizable(false).default_width(350.).show(ctx,|ui|{
                ui.label("Drag to pan. Right-drag or Control-drag to rotate and tilt. Pinch or scroll to zoom. Use the arrow keys to pan and + or − to zoom.");
                ui.label("Click to centre a location, double-click to zoom, or search by name. Select Walk or Drone to explore from the centre. Press M or Escape to return.");
                ui.label("Home fits the full map. R restores the opening view. F3 shows performance.");
                ui.separator();
                ui.label("Offline city pack · Open Settings for data credits and graphics options.");
            });
        }
        if self.nav.landing.is_some() || !self.notice.is_empty() {
            area("notice", Align2::CENTER_TOP, 0., 82.).show(ctx, |ui| {
                panel().show(ui, |ui| {
                    ui.label(if self.nav.landing.is_some() {
                        "Loading street…"
                    } else {
                        &self.notice
                    });
                });
            });
        }
        area("credits",Align2::RIGHT_BOTTOM,-8.,-4.).show(ctx,|ui|{
            Frame::new().fill(Color32::from_black_alpha(155)).inner_margin(3.).show(ui,|ui|{
                ui.label(RichText::new("© OpenStreetMap contributors · ODbL 1.0    Scottish Government LiDAR · OGL").small().color(Color32::WHITE));
            });
        });
    }
    fn search_ui(&mut self, ctx: &Context) {
        area("search", Align2::LEFT_TOP, 16., 76.).show(ctx, |ui| {
            panel().inner_margin(12.).show(ui, |ui| {
                ui.set_width(275.);
                let edit = ui.add(
                    egui::TextEdit::singleline(&mut self.nav.query)
                        .id("find".into())
                        .desired_width(275.)
                        .hint_text("Find a street or place"),
                );
                let enter = edit.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                let query = self.nav.query.trim().to_lowercase();
                let mut matches = vec![];
                let mut seen = std::collections::HashSet::new();
                let mut add = |name: &str, x, z, rank: u8| {
                    if let Some(index) = name.to_lowercase().find(&query) {
                        if seen.insert(name.to_owned()) {
                            matches.push((index, rank, name.to_owned(), Vec2::new(x, z)));
                        }
                    }
                };
                for v in &self.city.views {
                    add(&v.label, v.pos[0], v.pos[2], 0);
                    if !query.is_empty() {
                        for alias in &v.aliases {
                            add(alias, v.pos[0], v.pos[2], 0);
                        }
                    }
                }
                if !query.is_empty() {
                    if let Some(atlas) = &self.city.atlas {
                        for (rank, name, x, z) in &atlas.labels {
                            add(name, *x, *z, *rank)
                        }
                    }
                }
                matches.sort_by_key(|m| (m.0, m.2.len(), m.1));
                if matches.is_empty() {
                    ui.label("No matching places");
                }
                for (_, rank, name, p) in matches.into_iter().take(7) {
                    if ui.selectable_label(false, name).clicked() || enter {
                        self.select(p);
                        self.nav.orbit.distance =
                            if (2..=3).contains(&rank) { 1600. } else { 480. };
                        self.nav.search = false;
                        break;
                    }
                }
            });
        });
    }
    fn map_tools(&mut self, ctx: &Context) {
        area("dock", Align2::CENTER_BOTTOM, 0., -32.).show(ctx, |ui| {
            panel().show(ui, |ui| {
                ui.horizontal(|ui| {
                    if action(ui, Layers, "Layers", self.nav.layers) {
                        self.nav.layers = !self.nav.layers;
                    }
                    if action(ui, Ruler, "Measure", self.nav.measuring) {
                        self.nav.measuring = !self.nav.measuring;
                        self.nav.layers = false;
                    }
                })
            });
        });
        if self.nav.layers {
            area("layers", Align2::CENTER_BOTTOM, 0., -90.).show(ctx, |ui| {
                panel().inner_margin(14.).show(ui, |ui| {
                    ui.set_width(254.);
                    ui.strong("Layers");
                    ui.horizontal(|ui| {
                        ui.selectable_value(&mut self.nav.layer, Layer::Slope, "Slope");
                        ui.selectable_value(&mut self.nav.layer, Layer::Elevation, "Elevation");
                        ui.selectable_value(&mut self.nav.layer, Layer::Buildings, "3D buildings");
                    });
                    ui.separator();
                    ui.checkbox(&mut self.nav.names, "Place and street names");
                    if self.nav.layer != Layer::Buildings {
                        ui.checkbox(&mut self.nav.network, "Streets and railways");
                        ui.add(
                            egui::Slider::new(&mut self.nav.scale, 1.0..=10.)
                                .suffix("×")
                                .text("Terrain scale"),
                        );
                    }
                });
            });
        }
        if self.nav.measuring {
            area("measure", Align2::LEFT_BOTTOM, 16., -32.).show(ctx, |ui| {
                panel().inner_margin(12.).show(ui, |ui| {
                    ui.strong("Ground slope");
                    if let [a, b] = self.nav.points[..] {
                        let run = a.distance(b);
                        let rise = self.ground(b) - self.ground(a);
                        if run > 0.1 {
                            ui.label(format!(
                                "{run:.1} m   {rise:+.1} m   {:+.1}%",
                                100. * rise / run
                            ));
                            let (rect, _) =
                                ui.allocate_exact_size(vec2(188., 48.), egui::Sense::hover());
                            let heights: Vec<_> = (0..=64)
                                .map(|i| self.ground(a.lerp(b, i as f32 / 64.)))
                                .collect();
                            let low = heights.iter().copied().fold(f32::INFINITY, f32::min);
                            let high = heights.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                            let line = heights
                                .iter()
                                .enumerate()
                                .map(|(i, h)| {
                                    pos2(
                                        rect.left() + rect.width() * i as f32 / 64.,
                                        rect.bottom()
                                            - rect.height() * (h - low) / (high - low).max(0.1),
                                    )
                                })
                                .collect();
                            ui.painter()
                                .add(egui::Shape::line(line, Stroke::new(2_f32, ACCENT)));
                            ui.small("Approximate · unscaled terrain");
                        } else {
                            ui.label("Select two different points.");
                        }
                    } else if self.nav.points.is_empty() {
                        ui.label("Click a start point.");
                    } else {
                        ui.label("Click an end point.");
                    }
                    ui.horizontal(|ui| {
                        if self.nav.points.len() == 2 && ui.button("Reverse").clicked() {
                            self.nav.points.reverse()
                        }
                        if ui.button("Clear").clicked() {
                            self.nav.points.clear()
                        }
                    });
                });
            });
        } else if self.nav.layer != Layer::Buildings {
            area("legend", Align2::LEFT_BOTTOM, 16., -32.).show(ctx, |ui| {
                panel().inner_margin(12.).show(ui, |ui| {
                    let slope = self.nav.layer == Layer::Slope;
                    ui.strong(if slope { "Slope (%)" } else { "Elevation (m)" });
                    let colors = if slope {
                        [0x147585, 0x29c79c, 0xebdb63, 0xff8738, 0xeb3d40, 0x802b5c]
                    } else {
                        [0x174694, 0x0bb0d0, 0x24d6a3, 0xcce664, 0xffaa3a, 0xff5037]
                    };
                    let (r, _) = ui.allocate_exact_size(vec2(192., 9.), egui::Sense::hover());
                    for (i, c) in colors.into_iter().enumerate() {
                        ui.painter().rect_filled(
                            Rect::from_min_size(r.min + vec2(i as f32 * 32., 0.), vec2(32., 9.)),
                            0.,
                            Color32::from_rgb((c >> 16) as u8, (c >> 8) as u8, c as u8),
                        );
                    }
                    ui.small(if slope {
                        "  0          3          6          9         12       16+"
                    } else {
                        "  0         40        80       130      185     245+"
                    });
                });
            });
        }
    }
    fn travel_hud(&mut self, ctx: &Context) {
        if !self.camera.fly {
            area("walk-pad", Align2::CENTER_BOTTOM, 0., -32.).show(ctx, |ui| {
                let (r, response) = ui.allocate_exact_size(vec2(90., 90.), egui::Sense::drag());
                if !self.menu && response.dragged() {
                    if let Some(p) = response.interact_pointer_pos() {
                        let d = (p - r.center()) / 30.;
                        self.stick = Vec2::new(d.x, d.y).clamp_length_max(1.);
                        if self.stick.length() < 0.10 {
                            self.stick = Vec2::ZERO;
                        }
                    }
                }
                ui.painter()
                    .circle_filled(r.center(), 43., Color32::from_black_alpha(132));
                ui.painter().circle_stroke(
                    r.center(),
                    42.,
                    Stroke::new(1_f32, Color32::from_white_alpha(155)),
                );
                ui.painter().circle_filled(
                    r.center() + vec2(self.stick.x, self.stick.y) * 28.,
                    14.,
                    ACCENT,
                );
                response.on_hover_text("Drag to walk");
            });
        }

        area("movement", Align2::LEFT_BOTTOM, 16., -36.).show(ctx, |ui| {
            panel().inner_margin(12.).show(ui, |ui| {
                let pos = self.target();
                if self.camera.fly {
                    ui.strong(format!(
                        "{:.0} m above ground",
                        self.camera.pos.y - self.ground(pos)
                    ));
                    ui.label("WASD  Move    Q / E  Down / up    Shift  Fast    Drag  Look");
                } else {
                    let f = Vec2::new(self.camera.yaw.sin(), -self.camera.yaw.cos());
                    let profile = crate::walking::profile(self.camera.pos, f, |p, y| {
                        self.city.floor(&self.tiles, p, Some(y))
                    });
                    let grade = profile
                        .grade
                        .map_or("—".into(), |g| format!("{:+.1}%", g * 100.));
                    ui.strong(format!(
                        "Gradient  {grade}       Speed  {:.1} m/s",
                        self.speed
                    ));
                    let extent = profile
                        .heights
                        .iter()
                        .flatten()
                        .map(|h| (*h - self.camera.pos.y).abs())
                        .fold(0.5, f32::max);
                    let (r, _) = ui.allocate_exact_size(vec2(220., 44.), egui::Sense::hover());
                    let line: Vec<_> = profile
                        .heights
                        .iter()
                        .enumerate()
                        .filter_map(|(i, h)| {
                            h.map(|y| {
                                pos2(
                                    r.left() + i as f32 * 11.,
                                    r.center().y - 18. * (y - self.camera.pos.y) / extent,
                                )
                            })
                        })
                        .collect();
                    if line.len() > 1 {
                        ui.painter()
                            .add(egui::Shape::line(line, Stroke::new(2_f32, ACCENT)));
                    }
                    ui.painter().circle_filled(r.center(), 4., Color32::WHITE);
                    ui.label("WASD  Walk    Shift  Run    Drag  Look");
                }
            });
        });
    }
    fn annotate(&self, ctx: &Context) {
        let painter = ctx.layer_painter(egui::LayerId::background());
        let rect = ctx.screen_rect();
        let size = Vec2::new(rect.width(), rect.height());
        let o = self.nav.orbit;
        let screen = |p: Vec2| -> Option<Pos2> {
            let y = o.focus.y + (self.ground(p) - o.focus.y) * self.nav.exaggeration();
            let q = o.project(Vec3::new(p.x, y, p.y), size)?;
            Some(pos2(q.x, q.y))
        };
        let centre = rect.center();
        if !self.nav.measuring {
            painter.circle_stroke(
                centre,
                5.,
                Stroke::new(4_f32, Color32::from_black_alpha(160)),
            );
            painter.circle_stroke(centre, 5., Stroke::new(2_f32, Color32::WHITE));
            painter.circle_filled(centre, 1.6, ACCENT);
        } else {
            let mut prev = None;
            for (&q, label) in self.nav.points.iter().zip(["A", "B"]) {
                if let Some(p) = screen(q) {
                    if let Some(start) = prev {
                        painter.line_segment([start, p], Stroke::new(3_f32, ACCENT));
                    }
                    painter.circle_filled(p, 11., Color32::from_rgb(13, 24, 38));
                    painter.text(
                        p,
                        Align2::CENTER_CENTER,
                        label,
                        FontId::proportional(15.),
                        ACCENT,
                    );
                    prev = Some(p);
                }
            }
        }
        let Some(atlas) = &self.city.atlas else {
            return;
        };
        if !self.nav.names {
            return;
        }
        let mut boxes = vec![
            Rect::from_center_size(centre, vec2(32., 32.)),
            Rect::from_min_size(rect.min, vec2(265., 78.)),
            Rect::from_min_size(rect.right_top() - vec2(178., 0.), vec2(178., 78.)),
            Rect::from_center_size(rect.right_center(), vec2(160., 336.)),
            Rect::from_center_size(rect.center_bottom(), vec2(260., 192.)),
        ];
        if self.nav.measuring {
            for p in self.nav.points.iter().filter_map(|q| screen(*q)) {
                boxes.push(Rect::from_center_size(p, vec2(40., 40.)));
            }
        }
        let mut seen = std::collections::HashSet::new();
        let rank_limit = match o.distance as i32 {
            0..=650 => 11,
            651..=1350 => 9,
            1351..=3000 => 8,
            3001..=6500 => 4,
            6501..=16000 => 3,
            _ => 2,
        };
        for (rank, name, x, z) in &atlas.labels {
            if *rank > rank_limit || boxes.len() >= 34 {
                break;
            }
            if (*rank == 4 && o.distance > 950.)
                || (*rank == 0 && o.distance < 4500.)
                || (*rank < 4 && o.distance < 600. && *rank != 1)
            {
                continue;
            }
            let q = Vec2::new(*x, *z);
            if q.distance_squared(self.target()) > 4. * o.distance * o.distance
                || seen.contains(name)
            {
                continue;
            }
            let Some(p) = screen(q) else { continue };
            if !rect.contains(p) {
                continue;
            }
            let font = FontId::proportional(if *rank <= 2 { 15. } else { 12.5 });
            let text = painter.layout_no_wrap(name.clone(), font, Color32::WHITE);
            let bounds = Rect::from_center_size(p, text.size());
            if !rect.shrink(10.).contains_rect(bounds) || boxes.iter().any(|b| b.intersects(bounds))
            {
                continue;
            }
            seen.insert(name);
            boxes.push(bounds.expand2(vec2(46., 33.)));
            if *rank <= 3 {
                painter.rect_filled(
                    bounds.expand2(vec2(5., 2.)),
                    5.,
                    Color32::from_black_alpha(118),
                );
            }
            let shadow = Color32::from_black_alpha(235);
            for d in [vec2(-1., 0.), vec2(1., 0.), vec2(0., -1.), vec2(0., 1.)] {
                painter.galley_with_override_text_color(bounds.min + d, text.clone(), shadow);
            }
            painter.galley(bounds.min, text, Color32::WHITE);
        }
    }
}
