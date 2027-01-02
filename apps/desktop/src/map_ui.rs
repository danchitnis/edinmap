mod hud;
use crate::interface::UI;
mod icons;
mod minimap;
use crate::{atlas::Layer, Game};
use egui::{
    pos2, vec2, Align2, Area, Color32, Context, FontId, Frame, Pos2, Rect, RichText, Stroke,
};
use glam::{Vec2, Vec3};
use icons::{action, button, Icon::*};
use winit::window::Fullscreen;
const ACCENT: Color32 = Color32::from_rgb(134, 229, 255);
pub fn panel() -> Frame {
    Frame::new()
        .fill(Color32::from_rgba_unmultiplied(8, 24, 39, 181))
        .stroke(Stroke::new(1_f32, Color32::from_white_alpha(32)))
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
        hud::edges(ctx);
        let map = self.nav.active;
        let current = self.travel_choice();
        // Draw one mode per frame. Creating the next dashboard before its
        // first simulation tick would cache the width of an empty area.
        let mut requested = None;
        let inset = UI.inset;
        if !self.bike.riding && self.bike.ride.trainer.warning {
            area("bike-warning", Align2::CENTER_BOTTOM, 0., 76.).show(ctx, |ui| {
                if ui
                    .button("Load unconfirmed · Check trainer · Dismiss")
                    .clicked()
                {
                    self.bike.ride.trainer.warning = false;
                }
            });
        }
        if self.bike.editing && map {
            self.bike
                .ride
                .route
                .shade(|p, last| self.city.floor(&self.tiles, p, last));
            let confirm = area("bike-edit", Align2::LEFT_TOP, 16., 82.)
                .show(ctx, |ui| {
                    panel()
                        .show(ui, |ui| {
                            self.visibility_control(ui);
                            self.bike.editor(ui)
                        })
                        .inner
                })
                .inner;
            if confirm {
                self.nav.dismiss();
                self.bike.editing = false;
                let start = self.bike.ride.route.pins().next().unwrap();
                self.select(start);
                self.nav.landing = Some(crate::navigation::Landing::Cycling);
            }
        }
        if !map && self.show_minimap {
            minimap::draw(self, ctx);
        }
        if self.bike.riding {
            let grade = self.renderer.vehicle_frame.map_or(0., |f| f.grade);
            area("bike-hud", Align2::LEFT_TOP, 16., 82.).show(ctx, |ui| {
                panel().inner_margin(12.).show(ui, |ui| {
                    let screen = ctx.screen_rect();
                    let side = self.bike.setup_open && screen.width() >= 680.;
                    let height = (screen.height() - 180.).max(200.);
                    // Reset both bounds each frame so the panel can grow and shrink.
                    ui.set_width(if side { 568. } else { 254. });
                    ui.set_max_height(height);
                    ui.horizontal_top(|ui| {
                        ui.vertical(|ui| {
                            ui.set_width(254.);
                            self.visibility_control(ui);
                            self.bike.drivetrain(ui);
                            egui::ScrollArea::vertical()
                                .id_salt("ride-controls")
                                .max_height(height - 90.)
                                .show(ui, |ui| {
                                    self.bike.dashboard(ui, grade, hud::bike_profile);
                                    if !side && self.bike.setup_open {
                                        self.bike.settings(ui);
                                    }
                                });
                        });
                        if side {
                            ui.vertical(|ui| {
                                ui.set_width(294.);
                                egui::ScrollArea::vertical()
                                    .id_salt("gear-config")
                                    .max_height(height)
                                    .show(ui, |ui| self.bike.settings(ui));
                            });
                        }
                    });
                })
            });
        }
        if map && self.gamepad.connected && ctx.screen_rect().width() > 850. {
            let above_dock = UI.dock_bottom + UI.button + 12.;
            area("map-gamepad", Align2::CENTER_BOTTOM, 0., -above_dock)
                .interactable(false)
                .show(ctx, |ui| {
                    hud::label(
                        ui,
                        "Left stick pan · Right stick orbit/tilt · RT/LT zoom · A walk · X drive · Y fly · RB motorbike",
                        13.,
                        Color32::WHITE,
                    )
                });
        }
        if map {
            self.annotate(ctx)
        }
        area("brand", Align2::LEFT_TOP, inset, inset).show(ctx, |ui| {
            hud::controls().show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.spacing_mut().item_spacing.x = 2.;
                    if button(ui, Glyph("brand"), "Opening map", true) {
                        self.back_to_map();
                        self.nav = crate::navigation::Navigation::new(&self.city)
                    }
                    hud::label(ui, &format!("{} Map", self.city.name), 23., Color32::WHITE);
                    ui.add_space(10.);
                    if map {
                        if button(ui, Glyph("search"), &UI.search.placeholder, self.nav.search) {
                            self.nav.search = !self.nav.search;
                            self.keys.clear();
                            if self.nav.search {
                                ctx.memory_mut(|mem| mem.request_focus("find".into()))
                            }
                        }
                    } else if let Some(mode) =
                        UI.travel.iter().find(|item| Some(item.id) == current)
                    {
                        ui.label(RichText::new(&mode.name).strong().color(ACCENT));
                        ui.add_space(8.);
                    }
                });
            });
        });
        area("tools", Align2::RIGHT_TOP, -inset, inset).show(ctx, |ui| {
            hud::controls().show(ui, |ui| {
                ui.horizontal(|ui| {
                    for item in &UI.tools {
                        let (icon, selected) = match item.id.as_str() {
                            "survey-tool" if self.city.survey.is_some() => {
                                (Text("P"), self.survey.open)
                            }
                            "clock-toggle" => (Glyph(&item.icon), self.clock.open),
                            "share" if self.driving.is_none() && !self.bike.riding => {
                                (Glyph(&item.icon), self.share.open)
                            }
                            "about" => (Glyph(&item.icon), self.nav.info),
                            "fullscreen" => (Glyph(&item.icon), self.window.fullscreen().is_some()),
                            "settings" => (Glyph(&item.icon), self.menu),
                            _ => continue,
                        };
                        if button(ui, icon, &item.label, selected) {
                            self.clock.open = item.id == "clock-toggle" && !selected;
                            match item.id.as_str() {
                                "clock-toggle" => {
                                    self.menu = false;
                                    self.nav.search = false;
                                    self.nav.info = false;
                                    self.keys.clear();
                                    self.drag = false;
                                }
                                "survey-tool" => self.open_survey(),
                                "share" => self.show_share(),
                                "about" => self.nav.info = !self.nav.info,
                                "fullscreen" => self.window.set_fullscreen(
                                    (!selected).then_some(Fullscreen::Borderless(None)),
                                ),
                                "settings" => {
                                    self.menu = !self.menu;
                                    self.keys.clear();
                                    self.drag = false;
                                    self.nav.dismiss();
                                }
                                _ => unreachable!(),
                            }
                        }
                    }
                })
            });
        });
        area("navigation", Align2::RIGHT_CENTER, -inset, 0.).show(ctx, |ui| {
            hud::controls().show(ui, |ui| {
                ui.spacing_mut().item_spacing.y = UI.gap;
                for item in &UI.rail {
                    let icon = match item.id.as_str() {
                        "compass" if self.driving.is_none() && !self.bike.riding => North(if map {
                            self.nav.orbit.yaw
                        } else {
                            self.camera.bearing()
                        }),
                        "in" | "out" | "home" if map => Glyph(&item.icon),
                        "perspective" if map => Text(if self.nav.orbit.flat { "3D" } else { "2D" }),
                        _ => continue,
                    };
                    if button(ui, icon, &item.label, false) {
                        match item.id.as_str() {
                            "compass" if map => self.nav.orbit.yaw = 0.,
                            "compass" if self.camera.fly => {
                                self.camera.look_offset = -self.camera.yaw
                            }
                            "compass" => self.camera.yaw = 0.,
                            "in" => self.zoom(self.size() * 0.5, UI.zoom),
                            "out" => self.zoom(self.size() * 0.5, 1. / UI.zoom),
                            "home" => self.home(),
                            "perspective" => self.nav.orbit.flat = !self.nav.orbit.flat,
                            _ => unreachable!(),
                        }
                    }
                }
                if !map {
                    let title = if self.show_minimap {
                        "Hide travel map"
                    } else {
                        "Show travel map"
                    };
                    if button(ui, Glyph("minimap"), title, self.show_minimap) {
                        self.show_minimap = !self.show_minimap;
                    }
                }
                for item in &UI.travel {
                    let selected = current == Some(item.id);
                    let label = if selected {
                        "Return to map"
                    } else {
                        &item.label
                    };
                    if button(ui, Glyph(&item.icon), label, selected) {
                        requested = Some(item.id);
                    }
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
                hud::controls().show(ui, |ui| {
                    if action(ui, Glyph("layers"), "Back to map", false) {
                        self.back_to_map()
                    }
                });
            });
            if let Some(ride) = self.driving.as_mut() {
                let moto = self.renderer.model == crate::Model::Motorbike;
                area("driver", Align2::LEFT_TOP, 16., 82.).show(ctx, |ui| {
                    hud::controls().show(ui, |ui| {
                        ui.style_mut().wrap_mode = Some(egui::TextWrapMode::Extend);
                        if let Some(f) = self.renderer.vehicle_frame {
                            ui.strong(format!(
                                "{:.0} mph · {} · {:+.1}%{}",
                                f.speed.abs() * 2.23694,
                                if f.gear < 0 {
                                    "R".to_string()
                                } else {
                                    format!("{}{}", if moto { "G" } else { "D" }, f.gear)
                                },
                                f.grade * 100.,
                                if f.animation[2] > 0. { " · Brake" } else { "" }
                            ));
                            if f.blocked {
                                ui.label("Blocked · Reverse to clear");
                            }
                            if ui
                                .button(if f.animation[3] > 0. {
                                    "Chase · V"
                                } else if moto {
                                    "Cockpit · V"
                                } else {
                                    "Driver · V"
                                })
                                .clicked()
                            {
                                ride.change_view();
                            }
                        }
                    });
                });
            } else if !self.camera.fly && !self.bike.riding {
                let (x, y) = if ctx.screen_rect().width() < 440. {
                    (-16., -90.)
                } else {
                    (-172., -36.)
                };
                area("camera", Align2::RIGHT_BOTTOM, x, y).show(ctx, |ui| {
                    hud::controls().show(ui, |ui| {
                        if action(ui, Glyph("camera"), "Camera", false) {
                            self.open_phone()
                        }
                    });
                });
            }
            if !self.bike.riding {
                self.travel_hud(ctx);
            }
        }
        if self.nav.info {
            let mut browse = false;
            egui::Window::new("Map information and controls").frame(panel().inner_margin(16.)).open(&mut self.nav.info).collapsible(false).resizable(false).default_width(350.).show(ctx,|ui|{
                ui.label("Drag to pan. Right-drag or Control-drag to rotate and tilt. Pinch or scroll to zoom. Use the arrow keys to pan and + or − to zoom.");
                ui.label("Click to centre a location, double-click to zoom, or search by name. Select Walk or Drone to explore from the centre. Select Bike to trace a route. Drag a point to move it, or Shift-click to remove it. Turn off snapping for free placement. Press M or Escape to return.");
                ui.label("Walk with WASD or arrows. C opens the camera. Drag to aim, pinch or scroll to zoom and press Space to take a photo.");
                ui.label("Drone · WASD travels, Q/E changes altitude. Left/right arrows steer, drag to look around and F faces forward.");
                ui.label("Home fits the full map. R restores the opening view. F3 shows performance.");
                ui.separator();
                if self.city.survey.is_some() {
                    browse = ui.button("Photo survey and image credits · P").clicked();
                }
                ui.label("Offline city pack · Open Settings for data credits and graphics options.");
            });
            if browse {
                self.open_survey();
            }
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
        area("credits", Align2::RIGHT_BOTTOM, -8., -4.).show(ctx, |ui| {
            Frame::new().inner_margin(3.).show(ui, |ui| {
                hud::label(
                    ui,
                    "© OpenStreetMap contributors · ODbL 1.0    Scottish Government LiDAR · OGL",
                    11.,
                    Color32::WHITE,
                );
            });
        });
        if let Some(mode) = requested {
            self.select_travel(mode);
        }
    }
    fn search_ui(&mut self, ctx: &Context) {
        area("search", Align2::LEFT_TOP, 16., 76.).show(ctx, |ui| {
            panel().inner_margin(12.).show(ui, |ui| {
                ui.set_width(275.);
                let edit = ui.add(
                    egui::TextEdit::singleline(&mut self.nav.query)
                        .id("find".into())
                        .desired_width(275.)
                        .hint_text(&UI.search.placeholder),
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
                for (_, rank, name, p) in matches.into_iter().take(UI.search.limit) {
                    if ui.selectable_label(false, name).clicked() || enter {
                        self.select(p);
                        self.nav.orbit.distance = if (2..=3).contains(&rank) {
                            UI.search.far
                        } else {
                            UI.search.near
                        };
                        self.nav.search = false;
                        break;
                    }
                }
            });
        });
    }
    fn map_tools(&mut self, ctx: &Context) {
        area("dock", Align2::CENTER_BOTTOM, 0., -UI.dock_bottom).show(ctx, |ui| {
            hud::controls().show(ui, |ui| {
                ui.horizontal(|ui| {
                    for item in &UI.dock {
                        match item.id.as_str() {
                            "layers"
                                if action(ui, Glyph(&item.icon), &item.label, self.nav.layers) =>
                            {
                                self.nav.layers = !self.nav.layers
                            }
                            "measure-tool"
                                if action(
                                    ui,
                                    Glyph(&item.icon),
                                    &item.label,
                                    self.nav.measuring,
                                ) =>
                            {
                                self.nav.measuring = !self.nav.measuring;
                                self.nav.layers = false;
                            }
                            _ => (),
                        }
                    }
                })
            });
        });
        if self.nav.layers {
            let side = self.city.library.is_some() && ctx.screen_rect().width() > 800.;
            area(
                "layers",
                if side {
                    Align2::LEFT_BOTTOM
                } else {
                    Align2::CENTER_BOTTOM
                },
                if side { 16. } else { 0. },
                -UI.dock_bottom - UI.button - 20.,
            )
            .show(ctx, |ui| {
                panel().inner_margin(14.).show(ui, |ui| {
                    ui.set_width(254.);
                    ui.strong("Layers");
                    ui.horizontal(|ui| {
                        for item in &UI.layers {
                            let layer = match item.id.as_str() {
                                "slope-view" => Layer::Slope,
                                "elevation" => Layer::Elevation,
                                "city-view" => Layer::Buildings,
                                _ => continue,
                            };
                            ui.selectable_value(&mut self.nav.layer, layer, item.label.as_str());
                        }
                    });
                    ui.separator();
                    ui.checkbox(&mut self.nav.names, "Place and street names");
                    if self.nav.layer != Layer::Buildings {
                        ui.checkbox(&mut self.nav.network, "Streets and railways");
                        ui.checkbox(&mut self.nav.buildings, "Buildings and trees");
                        ui.add(
                            egui::Slider::new(&mut self.nav.scale, 1.0..=10.)
                                .step_by(0.1)
                                .suffix("×")
                                .text("Terrain scale"),
                        );
                    }
                    let focus = self.target();
                    let jump = egui::ScrollArea::vertical()
                        .id_salt("public scroll")
                        .max_height((ctx.screen_rect().height() - 302.).max(110.))
                        .show(ui, |ui| self.nav.public.ui(ui, &self.city, focus))
                        .inner;
                    if let Some((place, distance, street)) = jump {
                        self.select(place);
                        self.nav.orbit.distance = distance;
                        if street {
                            self.nav.layer = Layer::Buildings;
                            self.nav.layers = false;
                        }
                    }
                });
            });
        }
        if self.nav.measuring {
            area("measure", Align2::LEFT_BOTTOM, 16., -32.).show(ctx, |ui| {
                hud::readout().show(ui, |ui| {
                    ui.horizontal(|ui| {
                        ui.selectable_value(&mut self.nav.street_measure, false, "Terrain");
                        ui.selectable_value(&mut self.nav.street_measure, true, "Street surface");
                    });
                    if self.nav.street_measure {
                        ui.checkbox(&mut self.nav.lower_street, "Lower street at crossings");
                    }
                    if let [a, b] = self.nav.points[..] {
                        let run = a.distance(b);
                        let street = self.nav.street_measure;
                        let samples = if street {
                            (run * 4.).ceil().clamp(64., 768.) as usize
                        } else {
                            64
                        };
                        let heights: Vec<_> = (0..=samples)
                            .map(|i| {
                                let p = a.lerp(b, i as f32 / samples as f32);
                                if street {
                                    self.city
                                        .street_height(&self.tiles, p, self.nav.lower_street)
                                } else {
                                    Some(self.ground(p))
                                }
                            })
                            .collect();
                        if run <= 0.1 {
                            ui.label("Select two different points.");
                        } else if let (Some(start), Some(end)) = (heights[0], heights[samples]) {
                            let rise = end - start;
                            let broken = street
                                && heights.windows(2).any(|pair| match (pair[0], pair[1]) {
                                    (Some(h), Some(k)) => {
                                        (h - k).abs() > 0.5 + run / samples as f32
                                    }
                                    _ => true,
                                });
                            if broken {
                                ui.label("Street levels disconnected or unavailable.");
                            } else {
                                ui.label(format!(
                                    "{run:.1} m   {rise:+.2} m   {:+.1}%",
                                    100. * rise / run
                                ));
                            }
                            let (rect, _) =
                                ui.allocate_exact_size(vec2(188., 48.), egui::Sense::hover());
                            let low = heights
                                .iter()
                                .flatten()
                                .copied()
                                .fold(f32::INFINITY, f32::min);
                            let high = heights
                                .iter()
                                .flatten()
                                .copied()
                                .fold(f32::NEG_INFINITY, f32::max);
                            let pos = |i: usize, h: f32| {
                                pos2(
                                    rect.left() + rect.width() * i as f32 / samples as f32,
                                    rect.bottom()
                                        - rect.height() * (h - low) / (high - low).max(0.1),
                                )
                            };
                            for (i, pair) in heights.windows(2).enumerate() {
                                let (Some(u), Some(v)) = (pair[0], pair[1]) else {
                                    continue;
                                };
                                if !street || (u - v).abs() <= 0.5 + run / samples as f32 {
                                    ui.painter().line_segment(
                                        [pos(i, u), pos(i + 1, v)],
                                        Stroke::new(2_f32, ACCENT),
                                    );
                                }
                            }
                            ui.small(if street {
                                "Modelled · includes estimates"
                            } else {
                                "Approximate · unscaled terrain"
                            });
                        } else {
                            ui.label("Street surface unavailable here.");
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
                hud::readout().show(ui, |ui| {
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
        if !self.camera.fly && !self.gamepad.connected {
            let pad = if self.driving.is_some() || ctx.screen_rect().width() < 720. {
                area("walk-pad", Align2::LEFT_BOTTOM, 14., -34.)
            } else {
                area("walk-pad", Align2::CENTER_BOTTOM, 0., -UI.dock_bottom)
            };
            pad.show(ctx, |ui| {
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
                    .circle_filled(r.center(), 43., Color32::from_black_alpha(65));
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
                response.on_hover_text(if self.driving.is_some() {
                    "Drag to drive"
                } else {
                    "Drag to walk"
                });
            });
        }

        if self.driving.is_some() {
            if ctx.screen_rect().width() > 850. {
                area(
                    "drive-hint",
                    Align2::LEFT_BOTTOM,
                    if self.gamepad.connected { 24. } else { 124. },
                    -52.,
                )
                .show(ctx, |ui| {
                    hud::label(
                        ui,
                        if self.gamepad.connected {
                            "RT/LT drive · Stick steer · A brake · LB/RB shift · Y view · B map"
                        } else {
                            "W/S drive · A/D steer · Space brake · [ ] shift · V view"
                        },
                        13.,
                        Color32::WHITE,
                    )
                });
            }
        } else {
            hud::travel(self, ctx);
        }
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
        if self.bike.editing {
            self.bike.annotate(&painter, screen);
            return;
        }
        self.nav.public.draw(
            &painter,
            self.target(),
            o.distance,
            self.nav.measuring,
            screen,
        );
        let centre = rect.center();
        if !self.nav.measuring
            && !self
                .nav
                .public
                .overlaps_symbol(Rect::from_center_size(centre, vec2(10., 10.)))
        {
            painter.circle_stroke(
                centre,
                5.,
                Stroke::new(4_f32, Color32::from_black_alpha(160)),
            );
            painter.circle_stroke(centre, 5., Stroke::new(2_f32, Color32::WHITE));
            painter.circle_filled(centre, 1.6, ACCENT);
        } else if self.nav.measuring {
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
        let rank_limit = UI
            .label_ranks
            .iter()
            .find(|(max, _)| o.distance <= *max)
            .map_or(2, |&(_, rank)| rank);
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
            if !rect.shrink(10.).contains_rect(bounds)
                || boxes.iter().any(|b| b.intersects(bounds))
                || self.nav.public.overlaps_symbol(bounds)
            {
                continue;
            }
            seen.insert(name);
            boxes.push(bounds.expand2(vec2(46., 33.)));

            let shadow = Color32::from_black_alpha(235);
            for d in [vec2(-1., 0.), vec2(1., 0.), vec2(0., -1.), vec2(0., 1.)] {
                painter.galley_with_override_text_color(bounds.min + d, text.clone(), shadow);
            }
            painter.galley(bounds.min, text, Color32::WHITE);
        }
    }
}
