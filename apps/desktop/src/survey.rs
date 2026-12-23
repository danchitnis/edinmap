// A separate north-up survey view. The street mask is already resident for
// navigation. Only allocate its overview texture while the dialog is open.
use crate::{
    city::{unpack, City},
    Game,
};
use anyhow::{ensure, Result};
use egui::{pos2, vec2, Color32 as Color, Pos2, Rect, Sense, Stroke, TextureHandle, Ui, Vec2};
use serde::Deserialize;
const MINT: Color = Color::from_rgb(113, 229, 200);
const GOLD: Color = Color::from_rgb(255, 186, 97);
const BLUE: Color = Color::from_rgb(140, 183, 255);
const CATEGORIES: [&str; 7] = [
    "All",
    "Landmarks",
    "Buildings",
    "Roads",
    "Trees",
    "Lamps",
    "Furniture",
];
#[derive(Deserialize)]
struct Photo {
    title: String,
    author: String,
    page: String,
    license: String,
    camera: Option<[f32; 2]>,
    tags: Vec<String>,
    detail: String,
}
#[derive(Deserialize)]
pub struct Survey {
    photos: Vec<Photo>,
}
fn allowed(page: &str) -> bool {
    (page.starts_with("https://www.geograph.org.uk/photo/")
        || page.starts_with("https://commons.wikimedia.org/wiki/File:"))
        && !page.chars().any(char::is_control)
}
impl Survey {
    pub fn load(city: &City, hash: &str) -> Result<Self> {
        let mut data: Self = serde_json::from_slice(&unpack(&city.root.join("survey.bin"), hash)?)?;
        // Older source records can have a subject but no usable camera fix.
        for item in &mut data.photos {
            item.camera = item.camera.filter(|&p| city.grid.tile(p.into()).is_some());
        }
        let valid = |p: &[f32; 2]| p.iter().all(|n| n.is_finite() && n.abs() < 50000.);
        ensure!(
            !data.photos.is_empty()
                && data
                    .photos
                    .iter()
                    .all(|p| p.camera.as_ref().is_none_or(valid)
                        && allowed(&p.page)
                        && !p.author.is_empty()
                        && !p.tags.is_empty()),
            "Invalid survey index"
        );
        Ok(data)
    }
}
impl Photo {
    fn color(&self) -> Color {
        match self.tags[0].as_str() {
            "Landmarks" => GOLD,
            "Buildings" => BLUE,
            _ => MINT,
        }
    }
    fn open(&self) -> bool {
        if !allowed(&self.page) {
            return false;
        }
        // egui-winit is built without its optional browser integration.
        let command = if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        std::process::Command::new(command)
            .arg(&self.page)
            .status()
            .is_ok_and(|s| s.success())
    }
}
#[derive(Default)]
pub struct Browser {
    pub open: bool,
    pub query: String,
    category: usize,
    selected: Option<usize>,
    centre: Vec2,
    zoom: f32,
    texture: Option<TextureHandle>,
    error: bool,
}
impl Browser {
    fn reset(&mut self, city: &City) {
        let (a, b) = city.bounds();
        self.centre = vec2((a.x + b.x) * 0.5, (a.y + b.y) * 0.5);
        self.zoom = 1.;
    }
    fn focus(&mut self, data: &Survey, i: usize) {
        self.selected = Some(i);
        if let Some(camera) = data.photos[i].camera {
            self.centre = camera.into();
            self.zoom = self.zoom.max(20.);
        }
        self.error = false;
    }
    fn paint(&mut self, ui: &mut Ui, city: &City, data: &Survey, visible: &[usize]) {
        let (r, drag) = ui.allocate_exact_size(ui.available_size(), Sense::click_and_drag());
        let painter = ui.painter_at(r);
        let (lo, hi) = city.bounds();
        let size = vec2(hi.x - lo.x, hi.y - lo.y);
        let base = (r.width() / size.x).min(r.height() / size.y).max(0.001);
        self.centre -= drag.drag_delta() / (base * self.zoom);
        if drag.hovered() {
            let (delta, zoom) = ui.input(|i| (i.smooth_scroll_delta.y, i.zoom_delta()));
            let old = self.zoom;
            self.zoom = (old * zoom * (delta * 0.006).exp()).clamp(1., 200.);
            if let Some(p) = drag.hover_pos() {
                self.centre += (p - r.center()) * ((1. / old - 1. / self.zoom) / base)
            }
        }
        self.centre = self.centre.clamp(vec2(lo.x, lo.y), vec2(hi.x, hi.y));
        let k = base * self.zoom;
        let at = |p: Pos2| r.center() + (p.to_vec2() - self.centre) * k;
        painter.rect_filled(r, 6., Color::from_rgb(8, 20, 30));
        if let Some(map) = &city.atlas {
            let tex = self.texture.get_or_insert_with(|| {
                let [w, h] = city.network_size().map(|x| x as usize);
                let mut image = egui::ColorImage::new([w / 2, h / 2], Color::BLACK);
                for (j, p) in image.pixels.iter_mut().enumerate() {
                    let i = 2 * (j % (w / 2)) + 2 * (j / (w / 2)) * w;
                    let a = [i, i + 1, i + w, i + w + 1]
                        .iter()
                        .map(|&n| map.network[n] & 15)
                        .max()
                        .unwrap_or(0);
                    *p = Color::from_rgb(10 + 4 * a, 24 + 4 * a, 35 + 4 * a)
                }
                ui.ctx()
                    .load_texture("Survey streets", image, egui::TextureOptions::LINEAR)
            });
            painter.image(
                tex.id(),
                Rect::from_min_size(at(pos2(lo.x, lo.y)), size * k),
                Rect::from_min_max(Pos2::ZERO, pos2(1., 1.)),
                Color::WHITE,
            );
        }
        let pointer = drag.hover_pos();
        let mut hits = Vec::new();
        for &i in visible {
            let p = &data.photos[i];
            let Some(camera) = p.camera else { continue };
            let q = at(camera.into());
            if !r.expand(5.).contains(q) {
                continue;
            }
            let selected = self.selected == Some(i);
            if let Some(cursor) = pointer {
                let dist = q.distance(cursor);
                if dist < 10. {
                    hits.push((dist, i))
                }
            }
            painter.circle_filled(q, if selected { 5. } else { 3.5 }, p.color());
        }
        if let Some(c) = self.selected.and_then(|i| data.photos[i].camera) {
            painter.circle_stroke(at(c.into()), 8., Stroke::new(2_f32, Color::WHITE));
        }
        hits.sort_by(|a, b| a.0.total_cmp(&b.0));
        if let Some(&(_, index)) = hits.first() {
            if drag.clicked() {
                let next = hits
                    .iter()
                    .position(|v| Some(v.1) == self.selected)
                    .map_or(0, |n| (n + 1) % hits.len());
                self.focus(data, hits[next].1);
            }
            drag.on_hover_text(&data.photos[index].title);
        }
    }
    fn show(&mut self, ctx: &egui::Context, city: &City) -> Option<[f32; 2]> {
        let data = city.survey.as_ref()?;
        if self.zoom == 0. {
            self.reset(city)
        }
        let mut jump = None;
        let area = ctx.screen_rect().shrink(22.);
        let size = area.size().min(vec2(1150., 740.));
        let rect = Rect::from_center_size(area.center(), size);
        let area = egui::Area::new("survey-map".into())
            .order(egui::Order::Foreground)
            .fixed_pos(rect.min)
            .movable(false);
        area.show(ctx, |ui| {
            let frame = crate::map_ui::panel()
                .inner_margin(15.)
                .fill(Color::from_rgb(13, 28, 42));
            frame.show(ui, |ui| jump = self.contents(ui, size, city, data));
        });
        jump
    }
    fn contents(
        &mut self,
        ui: &mut Ui,
        size: Vec2,
        city: &City,
        data: &Survey,
    ) -> Option<[f32; 2]> {
        let mut jump = None;
        ui.set_width(size.x - 32.);
        ui.horizontal(|ui| {
            ui.heading("Photo survey");
            ui.label(format!("{} sources", data.photos.len()));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("Close").clicked() {
                    self.open = false
                }
            });
        });
        ui.horizontal_wrapped(|ui| {
            for (j, label) in CATEGORIES.iter().enumerate() {
                ui.selectable_value(&mut self.category, j, *label);
            }
            ui.separator();
            ui.label("Camera locations");
        });
        let query = self.query.trim().to_lowercase();
        let mut visible: Vec<_> = data
            .photos
            .iter()
            .enumerate()
            .filter(|(_, p)| {
                (self.category == 0 || p.tags.iter().any(|tag| tag == CATEGORIES[self.category]))
                    && (query.is_empty()
                        || [&p.title, &p.author, &p.detail]
                            .iter()
                            .any(|s| s.to_lowercase().contains(&query)))
            })
            .map(|(i, _)| i)
            .collect();
        visible.sort_by(|&i, &j| data.photos[i].title.cmp(&data.photos[j].title));
        if self.selected.is_some_and(|i| !visible.contains(&i)) {
            self.selected = None
        }
        ui.separator();
        let height = (size.y - 145.).max(170.);
        let side = (ui.available_width() * 0.32).clamp(208., 332.);
        ui.horizontal_top(|ui| {
            let map_size = vec2((ui.available_width() - side - 12.).max(100.), height);
            ui.allocate_ui_with_layout(map_size, egui::Layout::top_down(egui::Align::Min), |ui| {
                ui.horizontal_wrapped(|ui| {
                    if ui.button("−").clicked() {
                        self.zoom = (self.zoom / 1.8).max(1.)
                    }
                    if ui.button("+").clicked() {
                        self.zoom = (self.zoom * 1.8).min(200.)
                    }
                    if ui.button("Fit city").clicked() {
                        self.reset(city)
                    }
                    ui.colored_label(GOLD, "Landmarks");
                    ui.colored_label(BLUE, "Buildings");
                    ui.colored_label(MINT, "Streets");
                });
                self.paint(ui, city, data, &visible);
            });
            ui.vertical(|ui| jump = self.sidebar(ui, data, &visible, side, height));
        });
        ui.separator();
        ui.small("Drag to pan · Scroll or pinch to zoom · Camera locations are approximate · © OpenStreetMap contributors");
        jump
    }
    fn sidebar(
        &mut self,
        ui: &mut Ui,
        data: &Survey,
        visible: &[usize],
        side: f32,
        height: f32,
    ) -> Option<[f32; 2]> {
        let mut jump = None;
        ui.set_width(side);
        ui.add(
            egui::TextEdit::singleline(&mut self.query)
                .desired_width(side - 8.)
                .hint_text("Search places or photographers"),
        );
        ui.label(format!(
            "{} sources · {} cameras",
            visible.len(),
            visible
                .iter()
                .filter(|&&i| data.photos[i].camera.is_some())
                .count()
        ));
        if let Some(i) = self.selected {
            let p = &data.photos[i];
            ui.separator();
            egui::ScrollArea::vertical()
                .id_salt("evidence")
                .max_height(height * 0.45)
                .show(ui, |ui| {
                    ui.strong(&p.title);
                    ui.colored_label(MINT, &p.detail);
                    ui.label(format!("{} · {}", p.author, p.license));
                    if p.camera.is_none() {
                        ui.small("Camera location unavailable");
                    }
                    if ui.link("Open original photo online ↗").clicked() {
                        self.error = !p.open()
                    }
                    if self.error {
                        ui.label(&p.page);
                    }
                    if p.camera.is_some() && ui.button("Explore camera location").clicked() {
                        jump = p.camera
                    }
                });
        } else {
            ui.label(
                "Select a camera or photo title for credits. Photos without a known viewpoint appear only in the list.",
            );
        }
        ui.separator();
        egui::ScrollArea::vertical()
            .id_salt("sources")
            .max_height((height - ui.min_rect().height() - 4.).max(55.))
            .show(ui, |ui| {
                for &i in visible {
                    if ui
                        .selectable_label(self.selected == Some(i), &data.photos[i].title)
                        .clicked()
                    {
                        self.focus(data, i)
                    }
                }
            });
        jump
    }
}
impl Game {
    pub fn open_survey(&mut self) {
        self.keys.clear();
        self.nav.dismiss();
        self.drag = false;
        self.menu = false;
        self.survey.open = true;
    }
    pub fn survey_dialog(&mut self, ctx: &egui::Context) {
        if let Some(camera) = self.survey.show(ctx, &self.city) {
            self.survey.open = false;
            self.nav.active = true;
            self.nav.layer = crate::atlas::Layer::Buildings;
            self.select(camera.into());
            self.nav.orbit.distance = 105.;
            self.nav.orbit.flat = false;
        }
        if !self.survey.open {
            self.survey.texture = None;
        }
    }
}
#[test]
fn only_photo_pages() {
    assert!(allowed("https://www.geograph.org.uk/photo/123"));
    assert!(allowed(
        "https://commons.wikimedia.org/wiki/File:Example.jpg"
    ));
    assert!(!allowed("file:///etc/passwd"));
    assert!(!allowed("https://www.geograph.org.uk.fake/photo/123"));
}
impl Browser {
    pub fn close(&mut self) {
        self.open = false;
        self.texture = None
    }
    pub fn check_selection(&mut self, city: &City) {
        if let Some(data) = city.survey.as_ref() {
            if let Some(i) = data
                .photos
                .iter()
                .position(|p| p.detail.contains("Mercat Cross"))
            {
                self.query = "unicorn".to_string();
                self.focus(data, i);
            }
        }
    }
}
