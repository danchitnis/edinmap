//! Heading-up overlay. Keep city coverage independent of the 3D view frustum.
use super::{hud, Game, UI};
use egui::{epaint::PathStroke, vec2, Align2, Color32, Context, FontId, Mesh, Rect, Shape, Stroke};
use glam::Vec2;
use std::{collections::HashMap, sync::LazyLock};

#[derive(serde::Deserialize)]
struct Streets {
    names: Vec<String>,
    cells: HashMap<String, Vec<Vec<i32>>>,
}
static STREETS: LazyLock<Streets> = LazyLock::new(|| {
    serde_json::from_slice(include_bytes!("../../../../cities/edinburgh/minimap.json"))
        .expect("Edinburgh travel centrelines")
});

struct Scene {
    roads: [Vec<(usize, Vec<Vec2>)>; 5],
    labels: Vec<(usize, Vec2, f32)>,
    street: usize,
}
struct View {
    origin: Vec2,
    right: Vec2,
    scale: f32,
    marker: Vec2,
}
impl View {
    fn new(origin: Vec2, yaw: f32, ahead: f32) -> Self {
        let m = &UI.minimap;
        Self {
            origin,
            right: Vec2::from_angle(yaw),
            scale: m.marker_y / ahead,
            marker: Vec2::new(m.width * 0.5, m.marker_y),
        }
    }
    fn project(&self, p: Vec2) -> Vec2 {
        let v = (p - self.origin) * self.scale;
        self.marker + Vec2::new(v.dot(self.right), v.dot(self.right.perp()))
    }
    fn scene(&self) -> Scene {
        let m = &UI.minimap;
        let mut roads: [Vec<(usize, Vec<Vec2>)>; 5] = Default::default();
        let mut names = HashMap::<usize, (Vec2, f32)>::new();
        let mut street = 0;
        let mut best = f32::INFINITY;
        // Each run is indexed by segment midpoint. The longest segment
        // extends at most 51 m either side, including decimetre rounding.
        let radius = self.marker.length() / self.scale + 51.;
        let cell = |v: f32| (v / m.cell_size).floor() as i32;
        let focus = Vec2::new(self.marker.x, m.height * 0.35);
        for x in cell(self.origin.x - radius)..=cell(self.origin.x + radius) {
            for z in cell(self.origin.y - radius)..=cell(self.origin.y + radius) {
                let Some(runs) = STREETS.cells.get(&format!("{x},{z}")) else {
                    continue;
                };
                let corner = Vec2::new(x as f32, z as f32) * m.cell_size;
                for run in runs {
                    let rank = run[0] as usize;
                    let name = run[1] as usize;
                    let points: Vec<_> = run[2..]
                        .as_chunks::<2>()
                        .0
                        .iter()
                        .map(|p| self.project(corner + Vec2::new(p[0] as f32, p[1] as f32) / 10.))
                        .collect();
                    let margin = 51. * self.scale;
                    if !points.iter().any(|p| {
                        p.x > -margin
                            && p.y > -margin
                            && p.x < m.width + margin
                            && p.y < m.height + margin
                    }) {
                        continue;
                    }
                    if name != 0 {
                        for pair in points.windows(2) {
                            let a = pair[0];
                            let d = pair[1] - a;
                            let length = d.length_squared();
                            if length == 0. {
                                continue;
                            }
                            let nearest = |q: Vec2| a + d * ((q - a).dot(d) / length).clamp(0., 1.);
                            let distance = nearest(self.marker).distance(self.marker) / self.scale;
                            let score = distance + 3. * d.x.abs() / length.sqrt();
                            if distance <= [4., 6., 9., 13., 16.][rank] && score < best {
                                street = name;
                                best = score;
                            }
                            let q = nearest(focus);
                            if rank == 0
                                || q.x < 20.
                                || q.x > m.width - 20.
                                || q.y < 21.
                                || q.y > m.marker_y - 21.
                            {
                                continue;
                            }
                            let priority = q.distance(focus) - rank as f32 * 6.;
                            let entry = names.entry(name).or_insert((q, priority));
                            if priority < entry.1 {
                                *entry = (q, priority);
                            }
                        }
                    }
                    roads[rank].push((name, points));
                }
            }
        }
        let mut labels: Vec<_> = names
            .into_iter()
            .filter(|(id, _)| *id != street)
            .map(|(id, (q, score))| (id, q, score))
            .collect();
        labels.sort_by(|a, b| a.2.total_cmp(&b.2).then(a.0.cmp(&b.0)));
        Scene {
            roads,
            labels,
            street,
        }
    }
}

pub(super) fn draw(g: &Game, ctx: &Context) {
    let m = &UI.minimap;
    let ahead = if g.camera.fly {
        m.drone
    } else if g.driving.is_some() {
        m.drive
    } else if g.bike.riding {
        m.bike
    } else {
        m.walk
    };
    let view = View::new(g.target(), g.camera.yaw, ahead);
    let scene = view.scene();
    let screen = ctx.screen_rect();
    let scale = (screen.height() * 0.34 / m.width)
        .min(screen.width() * 0.34 / m.width)
        .clamp(0.62, 1.);
    let size = vec2(m.width, m.height + 34.) * scale;
    let offset = screen.right_bottom() - vec2(UI.inset + UI.button + 18., 100.) - size;
    let at = |x, y| offset + vec2(x, y) * scale;
    let to_screen = |p: Vec2| at(p.x, p.y);
    let painter = ctx.layer_painter(egui::LayerId::background());
    let ink = Color32::from_rgb(6, 23, 41);
    let cyan = Color32::from_rgb(118, 230, 255);
    let bounds = Rect::from_min_max(offset, at(m.width, m.height));
    let p = painter.with_clip_rect(bounds);
    let centre = bounds.center();
    let radius = bounds.size() * 0.5;
    let fade_start = m.fade_start;
    // A transparent perimeter lets the streets dissolve into the 3D scene.
    // The tint and the road strokes use the same elliptical falloff.
    let mut tint = Mesh::default();
    let faint = Color32::from_rgba_unmultiplied(6, 23, 41, m.tint_alpha);
    tint.colored_vertex(centre, faint);
    for i in 0..=48 {
        let angle = std::f32::consts::TAU * i as f32 / 48.;
        let r = vec2(angle.cos() * radius.x, angle.sin() * radius.y);
        tint.colored_vertex(centre + r * fade_start, faint);
        tint.colored_vertex(centre + r, Color32::TRANSPARENT);
        if i > 0 {
            let k = 2 * i - 1;
            tint.add_triangle(0, k, k + 2);
            tint.add_triangle(k, k + 1, k + 2);
            tint.add_triangle(k + 2, k + 1, k + 3);
        }
    }
    p.add(tint);
    let stroke = |width: f32, colour: Color32| {
        PathStroke::new_uv(width * scale, move |_, point| {
            let d = point - centre;
            let r = (d.x / radius.x).hypot(d.y / radius.y);
            colour.gamma_multiply(((1. - r) / (1. - fade_start)).clamp(0., 1.))
        })
    };
    let colours = [
        Color32::from_rgba_unmultiplied(194, 223, 232, 170),
        Color32::from_rgba_unmultiplied(199, 227, 236, 204),
        Color32::from_rgba_unmultiplied(227, 242, 246, 230),
        Color32::from_rgba_unmultiplied(244, 252, 255, 240),
        Color32::from_rgb(255, 242, 209),
    ];
    let mut highlight = vec![];
    let current = stroke(3., cyan);
    for (rank, roads) in scene.roads.into_iter().enumerate() {
        let width = [1.2, 2.5, 4., 5.5, 7.][rank];
        let edge = stroke(width + 1.8, Color32::from_black_alpha(125));
        let road = stroke(width, colours[rank]);
        for (name, points) in roads {
            // egui interpolates the stroke colour between vertices. Sample
            // long segments so both ends can fade while the middle stays lit.
            let mut path = vec![to_screen(points[0])];
            for pair in points.windows(2) {
                let n = (pair[0].distance(pair[1]) / 8.).ceil() as usize;
                for j in 1..=n {
                    path.push(to_screen(pair[0].lerp(pair[1], j as f32 / n as f32)));
                }
            }
            if !g.bike.riding && name != 0 && name == scene.street {
                highlight.push(Shape::line(path.clone(), current.clone()));
            }
            p.add(Shape::line(path.clone(), edge.clone()));
            p.add(Shape::line(path, road.clone()));
        }
    }
    p.extend(highlight);
    if g.bike.riding {
        let route = stroke(4., cyan);
        let edge = stroke(7., ink);
        let mut path = Vec::new();
        let draw_route = |path: &mut Vec<_>| {
            if path.len() > 1 {
                p.add(Shape::line(path.clone(), edge.clone()));
                p.add(Shape::line(std::mem::take(path), route.clone()));
            } else {
                path.clear();
            }
        };
        let clip = bounds.expand(8.);
        for &point in &g.bike.ride.route.path {
            let q = to_screen(view.project(point));
            if clip.contains(q) {
                path.push(q);
            } else if !path.is_empty() {
                draw_route(&mut path);
            }
        }
        draw_route(&mut path);
    }
    let mut placed = Vec::<f32>::new();
    for (id, q, _) in scene.labels {
        let name = &STREETS.names[id];
        let font = FontId::proportional((12. * scale).max(10.));
        let half = p
            .layout_no_wrap(name.clone(), font.clone(), Color32::WHITE)
            .size()
            .x
            / (2. * scale);
        if half > m.width * 0.36 {
            continue;
        }
        let mut x = q.x.clamp(half + 7., m.width - half - 7.);
        let cx = view.marker.x;
        if q.y > m.marker_y - 44. && (x - cx).abs() < half + 10. {
            if half * 2. > cx - 17. {
                continue;
            }
            x = cx + (if x < cx { -1. } else { 1. }) * (half + 10.);
        }
        if (x + half > m.width - 54. && q.y < 55.) || placed.iter().any(|y| (q.y - *y).abs() < 22.)
        {
            continue;
        }
        hud::text(
            &p,
            at(x, q.y),
            Align2::CENTER_CENTER,
            name,
            font,
            Color32::WHITE,
        );
        placed.push(q.y);
        if placed.len() == 2 {
            break;
        }
    }
    let triangle = |a, b, c, colour| {
        p.add(Shape::convex_polygon(vec![a, b, c], colour, Stroke::NONE));
    };
    let marker = to_screen(view.marker);
    let arrow = |x, y| marker + vec2(x, y) * scale;
    p.circle_filled(
        marker,
        17. * scale,
        Color32::from_rgba_unmultiplied(33, 197, 255, 72),
    );
    triangle(arrow(0., -14.), arrow(-11., 10.), arrow(11., 10.), ink);
    triangle(arrow(0., -11.), arrow(-8., 7.), arrow(8., 7.), cyan);
    triangle(
        arrow(0., -9.),
        arrow(0., 4.),
        arrow(-7., 7.),
        Color32::WHITE,
    );
    let compass = at(m.width - 27., 27.);
    let north = vec2(-view.right.y, -view.right.x) * scale;
    let edge = vec2(-north.y, north.x) * 3.6;
    p.circle_filled(compass, 21. * scale, Color32::from_black_alpha(36));
    p.circle_stroke(
        compass,
        21. * scale,
        Stroke::new(1_f32, Color32::from_white_alpha(170)),
    );
    triangle(
        compass + edge,
        compass - edge,
        compass - north * 13.,
        Color32::WHITE,
    );
    triangle(
        compass + edge,
        compass - edge,
        compass + north * 9.,
        Color32::from_rgb(255, 113, 102),
    );
    hud::text(
        &p,
        compass + north * 14.5,
        Align2::CENTER_CENTER,
        "N",
        FontId::proportional(11. * scale),
        Color32::WHITE,
    );

    let degrees = g.camera.yaw.to_degrees().round().rem_euclid(360.) as usize;
    let heading = format!("{} {degrees:03}°", UI.directions[((degrees + 22) / 45) % 8]);
    let name = if scene.street == 0 {
        "Off street"
    } else {
        &STREETS.names[scene.street]
    };
    let mut font = FontId::proportional((14. * scale).max(11.));
    let width = painter
        .layout_no_wrap(name.to_owned(), font.clone(), Color32::WHITE)
        .size()
        .x;
    font.size *= ((m.width - 91.) * scale / width).min(1.);
    hud::text(
        &painter,
        at(10., m.height + 5.),
        Align2::LEFT_CENTER,
        name,
        font,
        Color32::WHITE,
    );
    hud::text(
        &painter,
        at(m.width - 10., m.height + 5.),
        Align2::RIGHT_CENTER,
        &heading,
        FontId::monospace(12. * scale),
        cyan,
    );
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn street_at_vehicle_and_heading_up() {
        let position = Vec2::new(3280.596, -2125.237);
        for angle in [-0.575, std::f32::consts::PI - 0.575] {
            let view = View::new(position, angle, UI.minimap.drive);
            assert_eq!(STREETS.names[view.scene().street], "Broughton Street");
            let ahead = view.project(position - view.right.perp() * 20.);
            assert!(ahead.y < view.marker.y && (ahead.x - view.marker.x).abs() < 0.01);
        }
    }
}
