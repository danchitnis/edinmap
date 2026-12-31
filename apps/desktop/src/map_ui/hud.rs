use super::{area, Game, ACCENT, UI};
use egui::{
    pos2, vec2, Align2, Color32, Context, FontId, Frame, Mesh, Painter, Pos2, Sense, Stroke, Ui,
};

pub(super) fn controls() -> Frame {
    Frame::new().inner_margin(7.)
}
pub(super) fn readout() -> Frame {
    Frame::new()
        .fill(Color32::from_black_alpha(44))
        .inner_margin(12.)
        .corner_radius(18.)
        .shadow(egui::epaint::Shadow {
            offset: [0, 0],
            blur: 40,
            spread: 12,
            color: Color32::from_black_alpha(104),
        })
}
// Fade only the screen edges, leaving the central scene and photos unchanged.
pub(super) fn edges(ctx: &Context) {
    let p = ctx.layer_painter(egui::LayerId::background());
    let r = ctx.screen_rect();
    let mut mesh = Mesh::default();
    for (edge, inner, alpha) in [
        (r.top(), r.top() + (r.height() * 0.17).min(160.), 145),
        (r.bottom(), r.bottom() - (r.height() * 0.24).min(185.), 168),
    ] {
        let i = mesh.vertices.len() as u32;
        for (y, a) in [(edge, alpha), (inner, 0)] {
            for x in [r.left(), r.right()] {
                mesh.colored_vertex(pos2(x, y), Color32::from_rgba_unmultiplied(3, 15, 29, a));
            }
        }
        mesh.add_triangle(i, i + 1, i + 2);
        mesh.add_triangle(i + 2, i + 1, i + 3);
    }
    p.add(mesh);
}
pub(super) fn text(p: &Painter, at: Pos2, align: Align2, s: &str, font: FontId, color: Color32) {
    let g = p.layout_no_wrap(s.into(), font, color);
    let origin = align.anchor_size(at, g.size()).min;
    for d in [vec2(0., 1.5), vec2(-1., 0.), vec2(1., 0.), vec2(0., -1.)] {
        p.galley_with_override_text_color(origin + d, g.clone(), Color32::from_black_alpha(134));
    }
    p.galley(origin, g, color);
}
pub(super) fn label(ui: &mut Ui, s: &str, size: f32, col: Color32) {
    let font = FontId::proportional(size);
    let g = ui.painter().layout_no_wrap(s.into(), font.clone(), col);
    let (rect, _) = ui.allocate_exact_size(g.size(), Sense::hover());
    text(ui.painter(), rect.min, Align2::LEFT_TOP, s, font, col);
}
impl Game {
    pub fn performance_hud(&mut self, ctx: &Context) {
        let gpu = self.renderer.timings.ms;
        let mut rows = vec![("CPU update", self.cpu[0], 1), ("CPU draw", self.cpu[1], 0)];
        if let Some([shadow, scene, bounce, ui]) = gpu {
            rows.extend([
                ("GPU scene", scene, 2),
                ("GPU shadows", shadow, 4),
                ("GPU effects", bounce, 8),
                ("GPU display", ui, 0),
            ]);
        }
        rows.sort_by(|a, b| b.1.total_cmp(&a.1));
        area("performance", Align2::RIGHT_TOP, -16., 78.).show(ctx, |ui| {
            crate::graphics::overlay().show(ui, |ui| {
                ui.set_width(177.);
                ui.spacing_mut().item_spacing.y = 1.;
                ui.spacing_mut().slider_width = 62.;
                if ui
                    .button(
                        egui::RichText::new(format!(
                            "{:.0} FPS  {:.1} ms  {:.0}%",
                            1000. / self.ms,
                            self.ms,
                            self.scale * 100.
                        ))
                        .color(ACCENT)
                        .monospace(),
                    )
                    .on_hover_text(format!(
                        "{} Hz · display wait {:.2} ms · {} MiB",
                        self.settings.target,
                        self.display_wait,
                        self.renderer.memory(&self.frame) >> 20
                    ))
                    .clicked()
                {
                    self.collapsed = !self.collapsed;
                    self.selected = None;
                }
                if self.collapsed {
                    return;
                }
                let hdr = crate::display::status(
                    self.frame.hdr,
                    self.frame.extended,
                    self.renderer.headroom,
                );
                ui.label(egui::RichText::new(hdr).size(11.).color(Color32::WHITE))
                    .on_hover_text(
                        "Display output · EDR shows available brightness relative to SDR white",
                    );
                if gpu.is_none() {
                    ui.small("GPU timing unavailable");
                }
                for (name, ms, index) in rows {
                    let fraction = ms * self.settings.target as f32 / 1000.;
                    let color = if fraction > 0.53 {
                        Color32::from_rgb(255, 106, 92)
                    } else if fraction > 0.21 {
                        Color32::from_rgb(255, 184, 77)
                    } else {
                        Color32::from_rgb(112, 231, 177)
                    };
                    let (rect, response) = ui.allocate_exact_size(vec2(177., 17.), Sense::click());
                    let p = ui.painter();
                    if response.hovered() {
                        p.rect_filled(rect, 3., Color32::from_white_alpha(22));
                    }
                    p.text(
                        rect.left_center(),
                        Align2::LEFT_CENTER,
                        name,
                        FontId::proportional(11.),
                        Color32::WHITE,
                    );
                    p.rect_filled(
                        egui::Rect::from_center_size(rect.center() + vec2(8., 0.), vec2(35., 3.)),
                        1.,
                        Color32::from_white_alpha(35),
                    );
                    p.rect_filled(
                        egui::Rect::from_min_size(
                            rect.center() - vec2(9.5, 1.5),
                            vec2(35. * fraction.clamp(0.04, 1.), 3.),
                        ),
                        1.,
                        color,
                    );
                    p.text(
                        rect.right_center(),
                        Align2::RIGHT_CENTER,
                        format!("{ms:.2} ms"),
                        FontId::monospace(11.),
                        color,
                    );
                    if response.clicked() {
                        self.selected = if self.selected == Some(index) {
                            None
                        } else {
                            Some(index)
                        };
                    }
                    if index == 8 {
                        response.on_hover_text("Reflections, indirect light and bloom");
                    } else if index == 4 {
                        response.on_hover_text(format!(
                            "Last update {:.2} ms",
                            self.renderer.timings.last_shadow
                        ));
                    }
                }
                if let Some(i) = self.selected {
                    ui.push_id("pinned", |ui| self.slider(ui, i));
                }
            });
        });
    }
}
fn metric(p: &Painter, at: Pos2, name: &str, value: &str) {
    text(
        p,
        at,
        Align2::LEFT_TOP,
        name,
        FontId::monospace(11.),
        ACCENT,
    );
    text(
        p,
        at + vec2(0., 15.),
        Align2::LEFT_TOP,
        value,
        FontId::proportional(23.),
        Color32::WHITE,
    );
}
fn degrees(rad: f32) -> String {
    format!("{:03}°", rad.to_degrees().round().rem_euclid(360.) as u16)
}
pub(super) fn travel(g: &Game, ctx: &Context) {
    let p = ctx.layer_painter(egui::LayerId::background());
    let origin = pos2(26., 83.);
    let c = &g.camera;
    let hint = if c.fly {
        metric(
            &p,
            origin,
            "ALTITUDE",
            &format!("{:.0} m", c.pos.y - g.ground(g.target())),
        );
        metric(&p, origin + vec2(122., 0.), "HEADING", &degrees(c.yaw));
        metric(&p, origin + vec2(226., 0.), "VIEW", &degrees(c.bearing()));
        if ctx.screen_rect().width() > 860. {
            let centre = ctx.screen_rect().center_top() + vec2(0., 44.);
            let heading = c.bearing().to_degrees();
            for i in -11..=11 {
                let tick = (heading / 5.).round() as i32 + i;
                let dx = (tick as f32 * 5. - heading) * 3.;
                if dx.abs() > 150. {
                    continue;
                }
                let mark = centre + vec2(dx, 0.);
                let cardinal = tick.rem_euclid(9) == 0;
                p.line_segment(
                    [mark, mark - vec2(0., if cardinal { 9. } else { 4. })],
                    Stroke::new(1.4_f32, Color32::from_white_alpha(204)),
                );
                if cardinal {
                    let name = &UI.directions[tick.rem_euclid(72) as usize / 9];
                    text(
                        &p,
                        mark - vec2(0., 12.),
                        Align2::CENTER_BOTTOM,
                        name,
                        FontId::monospace(12.),
                        Color32::WHITE,
                    );
                }
            }
            p.add(egui::Shape::convex_polygon(
                vec![
                    centre + vec2(0., 1.),
                    centre + vec2(-5., 9.),
                    centre + vec2(5., 9.),
                ],
                ACCENT,
                Stroke::NONE,
            ));
        }
        if g.gamepad.connected {
            "Sticks fly / look · RT/LT altitude · LB boost · Y forward · B map"
        } else {
            UI.flight_hint.as_str()
        }
    } else {
        let profile = crate::walking::profile(c.pos, c.forward(), |q, y| {
            g.city.floor(&g.tiles, q, Some(y))
        });
        let grade = profile
            .grade
            .map_or("—".into(), |v| format!("{:+.1}%", 100. * v));
        metric(&p, origin, "GRADIENT", &grade);
        metric(
            &p,
            origin + vec2(150., 0.),
            "SPEED",
            &format!("{:.1} m/s", g.speed),
        );
        plot(
            &p,
            origin + vec2(110., 69.),
            &profile.heights.map(|y| y.map(|v| v as f32 - c.pos.y)),
        );
        if g.gamepad.connected {
            "Sticks move / look · LB run · B map"
        } else {
            UI.walk_hint.as_str()
        }
    };
    if ctx.screen_rect().width() > 850. {
        area("movement-hint", Align2::LEFT_BOTTOM, 24., -52.)
            .interactable(false)
            .show(ctx, |ui| label(ui, hint, 13., Color32::WHITE));
    }
}

pub(super) fn bike_profile(ui: &mut Ui, rise: &[Option<f32>; 21]) {
    let (r, _) = ui.allocate_exact_size(vec2(220., 64.), Sense::hover());
    plot(ui.painter(), r.center_top() + vec2(0., 23.), rise);
}

fn plot(p: &Painter, mid: Pos2, rise: &[Option<f32>; 21]) {
    let extent = rise.iter().flatten().map(|y| y.abs()).fold(0.5, f32::max);

    let line: Vec<_> = rise
        .iter()
        .enumerate()
        .filter_map(|(i, h)| h.map(|y| mid + vec2((i as f32 - 10.) * 11., -19. * y / extent)))
        .collect();
    if line.len() > 1 {
        let mut slope = Mesh::default();
        for (i, &q) in line.iter().enumerate() {
            slope.colored_vertex(q, Color32::from_rgba_unmultiplied(100, 224, 255, 120));
            slope.colored_vertex(pos2(q.x, mid.y + 22.), Color32::TRANSPARENT);
            let j = 2 * i as u32;
            if i > 0 {
                slope.add_triangle(j - 2, j - 1, j);
                slope.add_triangle(j - 1, j, j + 1);
            }
        }
        p.add(slope);
        p.add(egui::Shape::line(
            line.clone(),
            Stroke::new(4_f32, Color32::from_black_alpha(105)),
        ));
        p.add(egui::Shape::line(line, Stroke::new(1.8_f32, ACCENT)));
    }
    p.circle_filled(mid, 5., Color32::from_black_alpha(155));
    p.circle_filled(mid, 3., Color32::WHITE);
    for (x, label) in [(-98., "−5 m"), (0., "0"), (98., "+5 m")] {
        text(
            p,
            mid + vec2(x, 26.),
            Align2::CENTER_TOP,
            label,
            FontId::monospace(11.),
            Color32::WHITE,
        );
    }
}
