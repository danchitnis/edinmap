// Public data is only read from the active map pack. Do not fetch updates at runtime.
use crate::{
    city::{unpack, City},
    daylight,
};
use anyhow::{ensure, Context, Result};
use egui::{Color32, Pos2};
use glam::Vec2;
use serde::{de::DeserializeOwned, Deserialize};
use std::collections::{HashMap, HashSet};

#[derive(Deserialize)]
pub struct Library {
    version: u8,
    layers: Vec<Layer>,
    schedule: bool,
}
#[derive(Deserialize)]
struct Layer {
    file: String,
    name: String,
    source: String,
    licence: String,
    date: String,
    count: usize,
}
#[derive(Deserialize)]
struct Point(
    f32,
    f32,
    String,
    String,
    Vec<Vec<f32>>,
    String,
    Option<u8>,
    #[serde(default)] Option<(f32, f32, Option<f32>)>,
);
impl Point {
    fn pos(&self) -> Vec2 {
        Vec2::new(self.0, self.1)
    }
}
type Schedule = Vec<(usize, String, String, Vec<i64>)>;
#[derive(Deserialize)]
struct Calendar {
    anchors: Vec<i64>,
    services: Vec<Vec<usize>>,
    first: String,
    last: String,
}
impl Calendar {
    fn upcoming(&self, schedule: &Schedule, now: i64) -> String {
        let [y, m, d, ..] = daylight::fields(now as f64);
        let date = format!("{y}-{m:02}-{d:02}");
        if date > self.last {
            return format!("Timetable ended {}", self.last);
        }
        if date < self.first {
            return format!("Timetable starts {}", self.first);
        }
        let mut upcoming = vec![];
        for (service, line, headsign, times) in schedule {
            let Some(days) = self.services.get(*service) else {
                continue;
            };
            for &day in days {
                let Some(&start) = self.anchors.get(day) else {
                    continue;
                };
                if start > now + 86400 || start + times.last().copied().unwrap_or(0) < now {
                    continue;
                }
                for &time in times {
                    let at = start + time;
                    if (now..=now + 86400).contains(&at) {
                        upcoming.push((at, line, headsign))
                    }
                }
            }
        }
        upcoming.sort_unstable();
        upcoming.dedup();
        if upcoming.is_empty() {
            return "No scheduled departures in the next 24 hours".into();
        }
        let mut output = String::from("Scheduled · Edinburgh time");
        for (at, line, headsign) in upcoming.into_iter().take(5) {
            let [_, month, day, h, m] = daylight::fields(at as f64);
            output.push_str(&format!(
                "\n{day:02}/{month:02} {h:02}:{m:02}  {line}  {headsign}"
            ));
        }
        output.push_str(&format!("\nDfT BODS · through {}", self.last));
        output
    }
}
impl City {
    fn read_public<T: DeserializeOwned>(&self, file: &str) -> Result<T> {
        let hash = self
            .public_layers
            .get(file)
            .context("Missing layer checksum")?;
        Ok(serde_json::from_slice(&unpack(
            &self.root.join(file),
            hash,
        )?)?)
    }
    pub fn open_public(&mut self) -> Result<()> {
        if self.public_layers.is_empty() {
            return Ok(());
        }
        let data: Library = self.read_public("layers.dat")?;
        ensure!(
            data.version == 1
                && data.layers.len() <= 999
                && self.public_layers.len()
                    == 1 + data.layers.len() + if data.schedule { 65 } else { 0 },
            "Unsupported public layer catalogue"
        );
        for (i, row) in data.layers.iter().enumerate() {
            ensure!(
                row.file == format!("layer-{i}.dat") && self.public_layers.contains_key(&row.file),
                "Wrong public layer ID"
            );
        }
        if data.schedule {
            ensure!(
                self.public_layers.contains_key("calendar.dat")
                    && (0..64).all(|i| self
                        .public_layers
                        .contains_key(&format!("departures-{i}.dat"))),
                "Incomplete timetable"
            );
        }
        self.library = Some(data);
        Ok(())
    }
    fn public_records(&self, layer: &Layer) -> Result<Vec<Point>> {
        let points: Vec<Point> = self.read_public(&layer.file)?;
        ensure!(
            points.len() == layer.count
                && points.iter().all(|p| p.0.abs() <= 12500.
                    && p.1.abs() <= 7500.
                    && p.4
                        .iter()
                        .all(|s| s.len() % 2 == 0 && s.iter().all(|v| v.abs() <= 12500.))
                    && p.6.is_none_or(|n| n < 64)
                    && p.7.is_none_or(|(x, z, a)| layer.name == "Bus stops"
                        && Vec2::new(x, z).distance(p.pos()) <= 16.01
                        && a.is_none_or(f32::is_finite))),
            "Invalid public records"
        );
        Ok(points)
    }
    pub fn verify_public(&self) -> Result<()> {
        if let Some(data) = &self.library {
            let mut refs = HashMap::<u8, Vec<String>>::new();
            for layer in &data.layers {
                for point in self.public_records(layer)? {
                    if let Some(n) = point.6 {
                        refs.entry(n).or_default().push(point.5)
                    }
                }
            }
            if data.schedule {
                let days: Calendar = self.read_public("calendar.dat")?;
                ensure!(
                    days.services
                        .iter()
                        .flatten()
                        .all(|i| *i < days.anchors.len()),
                    "Invalid calendar day"
                );
                for i in 0..64 {
                    let departures: HashMap<String, Schedule> =
                        self.read_public(&format!("departures-{i}.dat"))?;
                    ensure!(
                        refs.remove(&i)
                            .unwrap_or_default()
                            .iter()
                            .all(|r| departures.contains_key(r))
                            && departures
                                .values()
                                .flatten()
                                .all(|(id, _, _, times)| *id < days.services.len()
                                    && times.is_sorted()
                                    && times.iter().all(|&s| (0..=259200).contains(&s))),
                        "Invalid departures"
                    );
                }
            }
            ensure!(refs.is_empty(), "Missing schedule");
            println!("{} public layers", data.layers.len());
        }
        Ok(())
    }
}
pub const FEATURES: [(&str, &str, f32, f32, f32); 4] = [
    ("Bus stops", "Stops", 3927., -2451., 1100.),
    ("Traffic signals", "Signals", 3674.68, -453.61, 850.),
    ("Cycle lanes and tracks", "Cycle", 3680.61, -421.58, 1600.),
    ("Electricity pylons", "Pylons", 500.31, 4488.46, 5800.),
];
#[derive(Default)]
struct Overview {
    layers: Vec<(usize, usize, Vec<Point>)>,
    hits: std::cell::RefCell<Vec<(Pos2, usize, usize)>>,
}
#[derive(Default)]
pub struct Explorer {
    overview: Overview,
    pub(crate) show_overview: bool,
    layer: Option<usize>,
    selected: Option<usize>,
    query: String,
    points: Vec<Point>,
    radii: Vec<f32>,
    matches: Vec<usize>,
    calendar: Option<Calendar>,
    trips: Option<Schedule>,
    notice: String,
}
impl Explorer {
    pub fn new(city: &City) -> Self {
        let mut explorer = Self::default();
        if let Some(data) = &city.library {
            for (kind, (name, ..)) in FEATURES.iter().enumerate() {
                if let Some((i, layer)) = data
                    .layers
                    .iter()
                    .enumerate()
                    .find(|(_, l)| l.name == *name)
                {
                    match city.public_records(layer) {
                        Ok(rows) => explorer.overview.layers.push((kind, i, rows)),
                        Err(e) => explorer.notice = e.to_string(),
                    }
                }
            }
        }
        explorer
    }
    fn choose(&mut self, city: &City, layer: Option<usize>) {
        let Some(data) = &city.library else { return };
        *self = Self {
            layer,
            overview: std::mem::take(&mut self.overview),
            show_overview: self.show_overview,
            ..Default::default()
        };
        if let Some(i) = self.layer {
            match city.public_records(&data.layers[i]) {
                Ok(mut rows) => {
                    if data.layers[i].name == "Traffic signals" {
                        for row in &mut rows {
                            row.2.push_str(&format!(
                                " · E{} N{}",
                                (322500.0 + f64::from(row.0)).round(),
                                (672500.0 - f64::from(row.1)).round()
                            ));
                            row.3 = row
                                .3
                                .replace('_', " ")
                                .replace("traffic signals:direction ", "Direction along road · ")
                                .replace("traffic signals ", "Type · ");
                        }
                    }
                    self.matches = (0..rows.len()).collect();
                    self.radii = rows
                        .iter()
                        .map(|row| {
                            row.4
                                .iter()
                                .flat_map(|line| line.as_chunks::<2>().0)
                                .map(|q| row.pos().distance(Vec2::from_array(*q)))
                                .fold(0., f32::max)
                        })
                        .collect();
                    self.points = rows
                }
                Err(e) => self.notice = e.to_string(),
            }
        }
    }
    fn draw_overview(
        &self,
        painter: &egui::Painter,
        focus: Vec2,
        range: f32,
        project: impl Fn(Vec2) -> Option<Pos2>,
    ) {
        let mut hits = self.overview.hits.borrow_mut();
        hits.clear();
        if !self.show_overview || self.layer.is_some() {
            return;
        }
        let mut used = HashSet::new();
        for (kind, layer, points) in &self.overview.layers {
            if range > FEATURES[*kind].4 {
                continue;
            }
            for (i, row) in points.iter().enumerate() {
                let (x, z, bearing) = row.7.unwrap_or((row.0, row.1, None));
                let origin = Vec2::new(x, z);
                if origin.distance_squared(focus) > (range * 1.85).powi(2) {
                    continue;
                }
                let Some(p) = project(origin) else {
                    continue;
                };
                if !painter.clip_rect().contains(p) {
                    continue;
                }
                let spacing = if *kind == 2 { 62. } else { 22. };
                if !used.insert((*kind, (p.x / spacing) as i32, (p.y / spacing) as i32)) {
                    continue;
                }
                let ink = Color32::from_rgb(18, 42, 57);
                let blue = Color32::from_rgb(19, 100, 164);
                let white = Color32::WHITE;
                let xy = |x, y| p + egui::vec2(x, y);
                let line = |a, b| {
                    painter.line_segment([a, b], (1.3, white));
                };
                painter.circle(
                    p,
                    10.,
                    [
                        blue,
                        ink,
                        Color32::from_rgb(0, 114, 100),
                        Color32::from_rgb(111, 65, 143),
                    ][*kind],
                    (1.4, white),
                );
                match kind {
                    0 => {
                        if let Some(tip) =
                            bearing.and_then(|a| project(origin + Vec2::from_angle(a) * 2.))
                        {
                            let dir = (tip - p).normalized();
                            let side = dir.rot90() * 5.;
                            painter.add(egui::Shape::convex_polygon(
                                vec![p + dir * 9. - side, p + dir * 18., p + dir * 9. + side],
                                blue,
                                (1.4, white),
                            ));
                        }
                        painter.rect_filled(
                            egui::Rect::from_min_max(xy(-5., -6.), xy(5., 4.)),
                            2.,
                            white,
                        );
                        painter.rect_filled(
                            egui::Rect::from_min_max(xy(-3.7, -4.), xy(3.7, 0.)),
                            1.,
                            blue,
                        );
                        for x in [-3., 3.] {
                            painter.circle_filled(xy(x, 2.), 1., blue);
                            line(xy(x, 4.), xy(x, 6.));
                        }
                    }
                    1 => {
                        for (y, col) in [
                            (-5., [255, 93, 76]),
                            (0., [255, 197, 57]),
                            (5., [38, 213, 136]),
                        ] {
                            painter.circle_filled(
                                xy(0., y),
                                2.1,
                                Color32::from_rgb(col[0], col[1], col[2]),
                            );
                        }
                    }
                    2 => {
                        for x in [-4.5, 4.5] {
                            painter.circle_stroke(xy(x, 2.), 2.8, (1.2, white));
                        }
                        line(xy(-4.5, 2.), xy(-1.8, -2.));
                        line(xy(-1.8, -2.), xy(2.5, -2.));
                        line(xy(2.5, -2.), xy(0., 2.));
                        line(xy(0., 2.), xy(-4.5, 2.));
                        line(xy(-2.5, -3.8), xy(0., 2.));
                        line(xy(4.5, 2.), xy(2., -4.));
                        line(xy(2., -4.), xy(4., -4.));
                    }
                    _ => {
                        for x in [-1., 1.] {
                            line(xy(0., -7.), xy(4. * x, 6.));
                            line(xy(-2. * x, 0.), xy(4. * x, 6.));
                        }
                        line(xy(-4., -3.), xy(4., -3.));
                        line(xy(-6., 0.), xy(6., 0.));
                    }
                }
                hits.push((p, *layer, i));
            }
        }
    }

    fn departures(&mut self, city: &City, i: usize, n: u8) -> Result<()> {
        if self.calendar.is_none() {
            self.calendar = Some(city.read_public("calendar.dat")?)
        }
        let mut journeys: HashMap<String, Schedule> =
            city.read_public(&format!("departures-{n}.dat"))?;
        self.trips = Some(journeys.remove(&self.points[i].5).context("Unknown stop")?);
        Ok(())
    }
    pub fn ui(&mut self, ui: &mut egui::Ui, city: &City, focus: Vec2) -> Option<(Vec2, f32, bool)> {
        let data = city.library.as_ref()?;
        let mut jump = None;
        ui.separator();
        ui.strong("3D street walks");
        ui.horizontal(|ui| {
            for (title, x, z) in [
                ("Princes St", 3077., -1437.),
                ("Leith Walk", 3886., -2389.),
                ("Fleshmarket", 3358., -1255.),
            ] {
                if ui.button(title).clicked() {
                    jump = Some((Vec2::new(x, z), 100., true))
                }
            }
        });
        if !self.overview.layers.is_empty() {
            if ui
                .checkbox(&mut self.show_overview, "Show street symbols")
                .changed()
                && self.show_overview
            {
                self.choose(city, None);
            }
            ui.horizontal(|ui| {
                for (_, label, x, z, _) in FEATURES {
                    if ui.button(label).clicked() {
                        self.choose(city, None);
                        jump = Some((
                            Vec2::new(x, z),
                            if label == "Pylons" { 170. } else { 100. },
                            true,
                        ));
                    }
                }
            });
            ui.small("Red paths show cycle infrastructure. Signal posts are estimated.");
        }
        ui.strong("Public data");
        let old = self.layer;
        egui::ComboBox::from_id_salt("public data")
            .width(247.)
            .selected_text(old.map_or("Off", |i| data.layers[i].name.as_str()))
            .show_ui(ui, |ui| {
                ui.selectable_value(&mut self.layer, None, "Off");
                for (i, l) in data.layers.iter().enumerate() {
                    ui.selectable_value(&mut self.layer, Some(i), &l.name);
                }
            });
        if old != self.layer {
            self.choose(city, self.layer);
        }
        if let Some(i) = self.layer {
            let layer = &data.layers[i];
            ui.small(format!(
                "{} · {}\n{} records · retrieved {}",
                layer.source, layer.licence, layer.count, layer.date
            ));
            if ui
                .add(egui::TextEdit::singleline(&mut self.query).hint_text("Search this layer"))
                .changed()
            {
                let key = self.query.trim().to_lowercase().replace('_', " ");
                self.matches = self
                    .points
                    .iter()
                    .enumerate()
                    .filter_map(|(i, p)| {
                        [&p.2, &p.3, &p.5]
                            .iter()
                            .any(|text| text.to_lowercase().replace('_', " ").contains(&key))
                            .then_some(i)
                    })
                    .collect();
                self.selected = None;
                self.trips = None;
            }
            if !self.notice.is_empty() {
                ui.label(&self.notice);
            }
            let distance = |i: usize| self.points[i].pos().distance_squared(focus);
            let mut nearest = self.matches.clone();
            if nearest.len() > 6 {
                nearest.select_nth_unstable_by(6, |a, b| distance(*a).total_cmp(&distance(*b)));
                nearest.truncate(6);
            }
            nearest.sort_by(|a, b| distance(*a).total_cmp(&distance(*b)));
            egui::ScrollArea::vertical()
                .max_height(125.)
                .show(ui, |ui| {
                    if nearest.is_empty() {
                        ui.label("No matching records");
                    }
                    for j in nearest {
                        let row = &self.points[j];
                        if ui
                            .add(egui::Button::new(format!("{}  {}", row.2, row.3)).truncate())
                            .clicked()
                        {
                            self.selected = Some(j);
                            self.trips = None;
                            self.notice.clear();
                            jump = Some((
                                row.pos(),
                                if row.4.is_empty() { 160. } else { 800. },
                                false,
                            ));
                            if let Some(n) = row.6 {
                                if let Err(e) = self.departures(city, j, n) {
                                    self.notice = e.to_string()
                                }
                            }
                        }
                    }
                });
            if let Some(j) = self.selected {
                let row = &self.points[j];
                ui.strong(&row.2);
                ui.small(format!("{} · {}", row.3, row.5));
                if let (Some(cal), Some(trips)) = (&self.calendar, &self.trips) {
                    ui.label(cal.upcoming(trips, daylight::now() as i64));
                } else if layer.name == "Bus stops" {
                    ui.small("No timetable in this release");
                }
            }
        }
        jump
    }
    pub fn pick(&mut self, city: &City, p: Vec2, radius: f32, cursor: Pos2) -> Option<Vec2> {
        let i = if self.layer.is_none() {
            let (_, layer, index) = self
                .overview
                .hits
                .borrow()
                .iter()
                .rev()
                .find(|(q, _, _)| q.distance(cursor) <= 11.)
                .copied()?;
            self.choose(city, Some(layer));
            self.points.get(index)?;
            index
        } else {
            self.matches
                .iter()
                .copied()
                .filter(|&i| self.points[i].pos().distance(p) < radius)
                .min_by(|&a, &b| {
                    self.points[a]
                        .pos()
                        .distance_squared(p)
                        .total_cmp(&self.points[b].pos().distance_squared(p))
                })?
        };
        self.selected = Some(i);
        self.trips = None;
        self.notice.clear();
        if let Some(n) = self.points[i].6 {
            if let Err(e) = self.departures(city, i, n) {
                self.notice = e.to_string()
            }
        }
        Some(self.points[i].pos())
    }
    pub fn overlaps_symbol(&self, bounds: egui::Rect) -> bool {
        self.overview
            .hits
            .borrow()
            .iter()
            .any(|(p, _, _)| bounds.expand(12.).contains(*p))
    }
    pub fn has_symbol(&self, city: &City, kind: usize) -> bool {
        self.overview.hits.borrow().iter().any(|(_, layer, _)| {
            city.library
                .as_ref()
                .is_some_and(|data| data.layers[*layer].name == FEATURES[kind].0)
        })
    }
    pub fn draw(
        &self,
        painter: &egui::Painter,
        focus: Vec2,
        range: f32,
        measuring: bool,
        project: impl Fn(Vec2) -> Option<Pos2>,
    ) {
        if measuring {
            self.overview.hits.borrow_mut().clear();
        } else {
            self.draw_overview(painter, focus, range, &project);
        }
        let mut bins = HashSet::new();
        for &i in &self.matches {
            let row = &self.points[i];
            let selected = self.selected == Some(i);
            let radius = self.radii[i];
            if !selected && row.pos().distance(focus) > range * 1.8 + radius {
                continue;
            }
            let colour = if selected {
                Color32::from_rgb(255, 213, 118)
            } else {
                Color32::from_rgb(97, 231, 235)
            };
            let lines = selected
                || self.matches.len() < 2000
                || radius * painter.clip_rect().height() > range * 2.5;
            for path in row.4.iter().filter(|_| lines) {
                let mut prev = None;
                for p in path.as_chunks::<2>().0 {
                    let next = project(Vec2::new(p[0], p[1]));
                    if let (Some(a), Some(b)) = (prev, next) {
                        painter.line_segment([a, b], (if selected { 4. } else { 2. }, colour));
                    }
                    prev = next;
                }
            }
            if let Some(p) = project(row.pos()) {
                if painter.clip_rect().contains(p)
                    && (selected || bins.insert(((p.x / 15.) as i32, (p.y / 15.) as i32)))
                {
                    painter.circle(
                        p,
                        if selected { 7. } else { 3.8 },
                        colour,
                        (1.5, Color32::from_rgb(13, 41, 60)),
                    );
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn boarding_anchor_is_optional_and_keeps_the_official_point() {
        let original: Point = serde_json::from_str(r#"[1,2,"Stop","",[],"a",null]"#).unwrap();
        let matched: Point =
            serde_json::from_str(r#"[1,2,"Stop","",[],"a",null,[3,5,1.2]]"#).unwrap();
        assert!(original.7.is_none());
        assert_eq!(original.pos(), matched.pos());
        assert_eq!(matched.7, Some((3., 5., Some(1.2))));
    }
    #[test]
    fn service_time_rolls_over_and_expires() {
        let start = 1_798_070_400;
        let calendar = Calendar {
            anchors: vec![start],
            services: vec![vec![0], vec![]],
            first: "2026-12-24".into(),
            last: "2026-12-25".into(),
        };
        let services = vec![
            (0, "N1".into(), "Night".into(), vec![87_300]),
            (1, "2".into(), "Excepted".into(), vec![87_300]),
        ];
        let rows = calendar.upcoming(&services, start + 86_400);
        assert!(rows.contains("00:15"), "{rows}");
        assert!(!rows.contains("Excepted"));
        assert!(calendar
            .upcoming(&services, start + 3 * 86_400)
            .contains("ended"));
    }
}
