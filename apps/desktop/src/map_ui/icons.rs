// Coordinates use the same 24-unit canvas as the web controls.
use super::ACCENT;
use crate::interface::UI;
use egui::{pos2, vec2, Align2, Color32, FontId, Response, Sense, Shape, Stroke, Ui};
pub enum Icon {
    North(f32),
    Glyph(&'static str),
    Text(&'static str),
}
pub fn button(ui: &mut Ui, icon: Icon, label: &str, selected: bool) -> bool {
    let (rect, res) = ui.allocate_exact_size(vec2(UI.button, UI.button), Sense::click());
    let active = selected || res.hovered();
    if !matches!(icon, Icon::Glyph("brand")) {
        let tint = if active {
            Color32::from_rgba_unmultiplied(6, 64, 91, 193)
        } else {
            Color32::from_rgba_unmultiplied(4, 20, 36, 124)
        };
        ui.painter()
            .circle_filled(rect.center(), UI.button / 2., tint);
        if selected {
            ui.painter().circle_stroke(
                rect.center(),
                UI.button / 2. - 1.,
                Stroke::new(1_f32, ACCENT),
            );
        }
    }
    paint(ui, &res, icon, active);
    res.on_hover_text(label).clicked()
}
pub fn action(ui: &mut Ui, icon: Icon, label: &str, selected: bool) -> bool {
    let width = if label.len() > 8 { 142. } else { 108. };
    let (rect, res) = ui.allocate_exact_size(vec2(width, UI.button), Sense::click());
    let active = selected || res.hovered();
    let tint = if active {
        Color32::from_rgba_unmultiplied(6, 64, 91, 195)
    } else {
        Color32::from_rgba_unmultiplied(4, 20, 36, 140)
    };
    ui.painter().rect_filled(rect, 20., tint);
    if selected {
        ui.painter().hline(
            rect.shrink(16.).x_range(),
            rect.bottom() - 1.,
            Stroke::new(2_f32, ACCENT),
        );
    }
    paint(ui, &res, icon, true);
    ui.painter().text(
        rect.center() + vec2(11., 0.),
        Align2::CENTER_CENTER,
        label,
        FontId::proportional(15.),
        if active { ACCENT } else { Color32::WHITE },
    );
    res.clicked()
}
fn paint(ui: &Ui, res: &Response, icon: Icon, active: bool) {
    use Icon::*;
    let p = ui.painter();
    let c = res.rect.left_center() + vec2(UI.button / 2., 0.);
    let color = if active { ACCENT } else { Color32::WHITE };
    let stroke = Stroke::new(1.8_f32, color);
    let at = |x: f32, y: f32| pos2(c.x + x - 12., c.y + y - 12.);
    match icon {
        Glyph(name) => {
            let glyph = &crate::interface::ICONS[name];
            for path in &glyph.lines {
                p.add(Shape::line(
                    path.iter().map(|&[x, y]| at(x, y)).collect(),
                    stroke,
                ));
            }
            for &[x, y, r] in &glyph.circles {
                p.circle_stroke(at(x, y), r, stroke);
            }
        }
        North(yaw) => {
            let v = vec2(-yaw.sin(), -yaw.cos());
            let w = vec2(v.y, -v.x) * 4.5;
            for (s, hue) in [(1., ACCENT), (-1., Color32::from_rgb(144, 168, 186))] {
                p.add(Shape::convex_polygon(
                    vec![c + w, c + v * 13. * s, c - w],
                    hue,
                    Stroke::NONE,
                ));
            }
        }
        Text(s) => {
            p.text(
                c,
                Align2::CENTER_CENTER,
                s,
                FontId::proportional(15.),
                color,
            );
        }
    }
}
