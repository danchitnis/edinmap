// Coordinates use the same 24-unit canvas as the web controls.
use super::ACCENT;
use egui::{pos2, vec2, Align2, Color32, FontId, Response, Sense, Shape, Stroke, Ui};
pub enum Icon {
    North(f32),
    Plus,
    Minus,
    Home,
    Walk,
    Drone,
    Camera,
    Layers,
    Ruler,
    Search,
    Info,
    Screen,
    Settings,
    Brand,
    Text(&'static str),
}
pub fn button(ui: &mut Ui, icon: Icon, label: &str, selected: bool) -> bool {
    let (rect, res) = ui.allocate_exact_size(vec2(38., 38.), Sense::click());
    let active = selected || res.hovered();
    if !matches!(icon, Icon::Brand) {
        let tint = if active {
            Color32::from_rgba_unmultiplied(6, 64, 91, 193)
        } else {
            Color32::from_rgba_unmultiplied(4, 20, 36, 124)
        };
        ui.painter().circle_filled(rect.center(), 19., tint);
        if selected {
            ui.painter()
                .circle_stroke(rect.center(), 18., Stroke::new(1_f32, ACCENT));
        }
    }
    paint(ui, &res, icon, active);
    res.on_hover_text(label).clicked()
}
pub fn action(ui: &mut Ui, icon: Icon, label: &str, selected: bool) -> bool {
    let width = if label.len() > 8 { 142. } else { 108. };
    let (rect, res) = ui.allocate_exact_size(vec2(width, 38.), Sense::click());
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
    let c = res.rect.left_center() + vec2(19., 0.);
    let color = if active { ACCENT } else { Color32::WHITE };
    let stroke = Stroke::new(1.8_f32, color);
    let at = |x: f32, y: f32| pos2(c.x + x - 12., c.y + y - 12.);
    let line = |path: &[[i8; 2]]| {
        p.add(Shape::line(
            path.iter().map(|&[x, y]| at(x as f32, y as f32)).collect(),
            stroke,
        ));
    };
    match icon {
        Walk => {
            p.circle_stroke(at(14., 4.), 1.5, stroke);
            line(&[[6, 13], [7, 9], [12, 7], [15, 12], [19, 13]]);
            line(&[[12, 8], [10, 14], [14, 17], [15, 22]]);
            line(&[[10, 14], [8, 19], [4, 21]]);
        }
        Camera => {
            line(&[
                [3, 7],
                [8, 7],
                [10, 4],
                [14, 4],
                [16, 7],
                [21, 7],
                [21, 20],
                [3, 20],
                [3, 7],
            ]);
            p.circle_stroke(at(12., 13.), 4., stroke);
        }
        Drone => {
            for x in [5., 19.] {
                for y in [5., 19.] {
                    p.circle_stroke(at(x, y), 3.2, stroke);
                    p.line_segment([c, at(x, y)], stroke);
                }
            }
            p.rect_filled(egui::Rect::from_center_size(c, vec2(6., 8.)), 2., color);
        }
        Layers | Brand => {
            line(&[[2, 9], [12, 3], [22, 9], [12, 15], [2, 9]]);
            line(&[[2, 12], [12, 18], [22, 12]]);
            line(&[[2, 15], [12, 21], [22, 15]]);
            if matches!(icon, Icon::Brand) {
                line(&[[8, 9], [12, 11], [16, 9]])
            }
        }
        Plus | Minus => {
            line(&[[5, 12], [19, 12]]);
            if matches!(icon, Plus) {
                line(&[[12, 5], [12, 19]])
            }
        }
        Home => {
            line(&[[2, 11], [12, 3], [22, 11]]);
            line(&[
                [5, 9],
                [5, 21],
                [10, 21],
                [10, 15],
                [14, 15],
                [14, 21],
                [19, 21],
                [19, 9],
            ]);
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
        Search => {
            p.circle_stroke(at(10., 10.), 6.7, stroke);
            line(&[[15, 15], [21, 21]]);
        }
        Info => {
            p.circle_stroke(c, 9., stroke);
            line(&[[11, 11], [12, 11], [12, 17]]);
            p.circle_filled(at(12., 7.5), 1.2, color);
        }
        Screen => {
            for i in [-1., 1.] {
                for j in [-1., 1.] {
                    p.add(Shape::line(
                        vec![
                            c + vec2(i * 4., j * 8.),
                            c + vec2(i * 9., j * 8.),
                            c + vec2(i * 9., j * 3.),
                        ],
                        stroke,
                    ));
                }
            }
        }
        Settings => {
            for (y, x) in [(6., 8.), (12., 16.), (18., 10.)] {
                p.line_segment([at(3., y), at(x - 2., y)], stroke);
                p.circle_stroke(at(x, y), 2., stroke);
                p.line_segment([at(x + 2., y), at(21., y)], stroke);
            }
        }
        Ruler => {
            line(&[[2, 16], [16, 2], [22, 8], [8, 22], [2, 16]]);
            for x in [6, 10, 14] {
                line(&[[x, 18 - x], [x + 2, 20 - x]])
            }
        }
    }
}
