use super::{fov, Game};
use egui::{epaint::RectShape, vec2, Align2, Color32, FontId, Pos2, Rect, Sense, Stroke, Ui, Vec2};
const WHITE: Color32 = Color32::WHITE;
const GOLD: Color32 = Color32::from_rgb(255, 219, 103);
const GLASS: Color32 = Color32::from_rgba_premultiplied(5, 8, 14, 164);
const UV: Rect = Rect {
    min: Pos2::ZERO,
    max: egui::pos2(1., 1.),
};
pub(crate) struct Layout {
    pub finder: Rect,
    body: Rect,
    pub rail: Rect,
    pub vertical: bool,
}
impl Layout {
    fn scale(&self) -> f32 {
        (self.finder.width() / 390.)
            .min(self.finder.height() / 340.)
            .clamp(0.45, 1.)
    }
    pub fn lens_position(&self, index: usize) -> Pos2 {
        self.finder.center_bottom() + vec2((index as f32 - 2.5) * 55., -84.) * self.scale()
    }

    pub fn new(size: Vec2) -> Self {
        let vertical = size.x < size.y;
        let base = if vertical { size.y } else { size.x };
        let edge = size.min_elem() * 0.014;
        let body = Rect::from_center_size(
            (size * 0.5).to_pos2(),
            vec2(size.x.min(size.y * 2.1), size.y.min(size.x * 2.1)) * 0.92,
        );
        let mut finder = body.shrink(edge);
        let mut rail = finder;
        let width = (base * 0.095)
            .clamp(72., 118.)
            .min(finder.size().max_elem() * 0.26);
        if vertical {
            finder.max.y -= width;
            rail.min.y = finder.max.y;
        } else {
            finder.max.x -= width;
            rail.min.x = finder.max.x;
        }
        Self {
            body,
            rail,
            finder,
            vertical,
        }
    }
}
fn text(ui: &Ui, p: Pos2, size: f32, s: &str, col: Color32) {
    ui.painter()
        .text(p, Align2::CENTER_CENTER, s, FontId::proportional(size), col);
}
fn button(ui: &mut Ui, r: Rect, s: &str, on: bool) -> bool {
    let res = ui.allocate_rect(r, Sense::click());
    ui.painter().rect_filled(
        r,
        24.,
        if res.hovered() {
            Color32::from_black_alpha(202)
        } else {
            GLASS
        },
    );
    text(
        ui,
        r.center(),
        if s == "×" { 26. } else { 15. },
        s,
        if on || res.hovered() { GOLD } else { WHITE },
    );
    res.clicked()
}
impl Game {
    pub fn phone_ui(&mut self, ctx: &egui::Context) {
        let screen = ctx.screen_rect();
        let layout = Layout::new(screen.size());
        let Layout {
            body,
            rail,
            finder,
            vertical,
        } = layout;
        let p = ctx.layer_painter(egui::LayerId::background());
        p.image(self.texture, screen, UV, Color32::from_gray(78));
        p.rect_filled(screen, 0., Color32::from_black_alpha(77));
        p.rect_filled(body.expand(3.), 38., Color32::from_gray(114));
        p.rect_filled(body, 36., Color32::from_rgb(10, 12, 16));
        let scale = layout.scale();
        let mid = finder.center();
        let screen_tex = if let Some(last) = self.phone.last.as_ref().filter(|_| self.phone.review)
        {
            let size = last.texture.size_vec2();
            let fit = (finder.size() / size).min_elem();
            (last.texture.id(), Rect::from_center_size(mid, size * fit))
        } else {
            (self.texture, finder)
        };
        p.add(RectShape::filled(screen_tex.1, 24., WHITE).with_texture(screen_tex.0, UV));
        // The shutter rail stays outside the photographed area.
        let along = if vertical { Vec2::X } else { Vec2::Y };
        let offset = along * rail.size().max_elem() * 0.32;
        let rc = rail.center();
        egui::Area::new("handset".into())
            .fixed_pos(Pos2::ZERO)
            .movable(false)
            .show(ctx, |ui| {
                ui.set_min_size(screen.size());
                let control = |p, w, h| Rect::from_center_size(p, vec2(w, h) * scale);
                if self.phone.review {
                    for (i, label) in ["Retake", "Save", "Done"].into_iter().enumerate() {
                        let r =
                            Rect::from_center_size(rc + offset * (i as f32 - 1.), vec2(76., 42.));
                        if button(ui, r, label, i == 1) {
                            match i {
                                0 => {
                                    self.phone.review = false;
                                    self.phone.message.clear();
                                }
                                1 => self.phone.save(),
                                _ => self.close_phone(),
                            }
                        }
                    }
                    if !self.phone.message.is_empty() {
                        let r = control(finder.center_bottom() - vec2(0., 48.), 300., 36.);
                        ui.painter().rect_filled(r, 22., GLASS);
                        text(ui, r.center(), 14., &self.phone.message, GOLD);
                    }
                    return;
                }
                let aim = ui
                    .interact(finder, ui.id().with("aim"), Sense::drag())
                    .on_hover_cursor(egui::CursorIcon::Grab);
                if aim.dragged() && self.phone.live() {
                    let delta = aim.drag_delta()
                        * (2. * (fov(self.phone.zoom) * 0.5).tan() / finder.height());
                    self.camera.look(delta.x, -delta.y);
                }
                if self.phone.grid {
                    for t in [1. / 3., 2. / 3.] {
                        let line = Stroke::new(1_f32, Color32::from_white_alpha(122));
                        ui.painter().vline(
                            finder.left() + finder.width() * t,
                            finder.y_range(),
                            line,
                        );
                        ui.painter().hline(
                            finder.x_range(),
                            finder.top() + finder.height() * t,
                            line,
                        );
                    }
                }
                for x in [-1., 1.] {
                    for y in [-1., 1.] {
                        let corner = mid + vec2(x, y) * 32. * scale;
                        for axis in [vec2(x, 0.), vec2(0., y)] {
                            ui.painter().line_segment(
                                [corner, corner - axis * 10.],
                                Stroke::new(1.5_f32, GOLD),
                            );
                        }
                    }
                }
                let top = finder.top() + 43. * scale;
                let deg = self.camera.bearing().to_degrees().round().rem_euclid(360.) as usize;
                let compass = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][(deg + 22) / 45 % 8];
                let r = control(egui::pos2(mid.x, top), 108., 35.);
                ui.painter().rect_filled(r, 22., GLASS);
                text(
                    ui,
                    r.center(),
                    14.,
                    &format!("{compass}   {deg:03}°"),
                    WHITE,
                );
                if button(
                    ui,
                    control(egui::pos2(finder.left() + 44. * scale, top), 42., 42.),
                    "×",
                    false,
                ) {
                    self.close_phone();
                    return;
                }
                if button(
                    ui,
                    control(egui::pos2(finder.right() - 54. * scale, top), 66., 40.),
                    "Grid",
                    self.phone.grid,
                ) {
                    self.phone.grid = !self.phone.grid
                }
                let base = finder.center_bottom() - vec2(0., 65. * scale);
                ui.painter()
                    .rect_filled(control(base, 350., 94.), 30., GLASS);
                for (i, z) in [0.5, 1., 2., 5., 10., 50.].into_iter().enumerate() {
                    let r = control(layout.lens_position(i), 53., 38.);
                    let res = ui.allocate_rect(r, Sense::click());
                    let selected = (self.phone.zoom - z).abs() < 0.05;
                    if selected || res.hovered() {
                        ui.painter().rect_filled(
                            r,
                            22.,
                            if selected {
                                GOLD
                            } else {
                                Color32::from_white_alpha(35)
                            },
                        );
                    }
                    text(
                        ui,
                        r.center(),
                        14. * scale.max(0.8),
                        &format!("{z}×"),
                        if selected { Color32::BLACK } else { WHITE },
                    );
                    if res.clicked() && self.phone.live() {
                        self.phone.zoom = z;
                    }
                }
                for (x, s, k) in [(-142., "−", 0.8), (142., "+", 1.25)] {
                    let r = control(base + vec2(x, 20.) * scale, 42., 36.);
                    if ui.allocate_rect(r, Sense::click()).clicked() {
                        self.phone.magnify(k)
                    }
                    text(ui, r.center(), 21., s, WHITE);
                }
                let r = control(base + vec2(0., 20.) * scale, 224., 28.);
                let slider = ui.allocate_rect(r, Sense::click_and_drag());
                if self.phone.live() && (slider.dragged() || slider.clicked()) {
                    if let Some(pos) = slider.interact_pointer_pos() {
                        self.phone.zoom =
                            0.5 * 100_f32.powf(((pos.x - r.left()) / r.width()).clamp(0., 1.));
                    }
                }
                let knob = r.left_center() + vec2(r.width() * (2. * self.phone.zoom).log(100.), 0.);
                ui.painter().line_segment(
                    [r.left_center(), r.right_center()],
                    Stroke::new(3_f32, Color32::GRAY),
                );
                ui.painter()
                    .line_segment([r.left_center(), knob], Stroke::new(3_f32, GOLD));
                ui.painter().circle_filled(knob, 7., WHITE);
                let info = rc - offset;
                text(ui, info - vec2(0., 13.), 12., "PHOTO", GOLD);
                text(
                    ui,
                    info + vec2(0., 11.),
                    19.,
                    &format!("{:.1}×", self.phone.zoom),
                    WHITE,
                );
                let radius = (rail.size().min_elem() * 0.34).min(39.);
                let shutter = ui.allocate_rect(
                    Rect::from_center_size(rc, Vec2::splat(radius * 2.)),
                    Sense::click(),
                );
                ui.painter()
                    .circle_stroke(rc, radius, Stroke::new(3_f32, WHITE));
                ui.painter().circle_filled(
                    rc,
                    (radius - 5.).max(1.),
                    if shutter.hovered() { GOLD } else { WHITE },
                );
                if shutter.on_hover_text("Take photo · Space").clicked() {
                    self.phone.shoot()
                }
                let thumb =
                    Rect::from_center_size(rc + offset, Vec2::splat((radius * 1.65).min(58.)));
                if let Some(last) = &self.phone.last {
                    ui.painter()
                        .add(RectShape::filled(thumb, 12., WHITE).with_texture(
                            last.texture.id(),
                            {
                                let size = last.texture.size_vec2();
                                Rect::from_center_size(
                                    egui::pos2(0.5, 0.5),
                                    Vec2::splat(size.min_elem()) / size,
                                )
                            },
                        ));
                    if ui
                        .allocate_rect(thumb, Sense::click())
                        .on_hover_text(format!("Last photo · {:.1}×", last.zoom))
                        .clicked()
                        && self.phone.live()
                    {
                        self.phone.review = true;
                    }
                } else {
                    ui.painter().rect_stroke(
                        thumb,
                        12.,
                        Stroke::new(1_f32, Color32::DARK_GRAY),
                        egui::StrokeKind::Inside,
                    );
                }
                if self.phone.shutter.is_some() || self.pending.is_some() {
                    let r = control(base - vec2(0., 72.) * scale, 164., 30.);
                    ui.painter().rect_filled(r, 18., GLASS);
                    text(
                        ui,
                        r.center(),
                        13.,
                        if self.phone.shutter.is_some() {
                            "Capturing…"
                        } else {
                            "Loading detail…"
                        },
                        WHITE,
                    );
                }
            });
    }
}
