//! Edinburgh civil clock and low-order geocentric ephemeris.
//! Time is UTC seconds since 1970. Keep in step with shared/daylight.ts.
use glam::{DVec3, Vec3};
use std::time::{SystemTime, UNIX_EPOCH};

const DAY: f64 = 86400.;
fn year_start(y: i32) -> i64 {
    let n = (y - 1) as i64;
    365 * (n - 1969) + n / 4 - n / 100 + n / 400 - 477
}
fn days(y: i32, m: i32) -> i32 {
    match m {
        2 => 28 + (year_start(y + 1) - year_start(y) - 365) as i32,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}
fn start(y: i32, m: i32) -> i64 {
    year_start(y) + (1..m).map(|i| i64::from(days(y, i))).sum::<i64>()
}
fn year(t: f64) -> i32 {
    let mut y = 1970 + (t / DAY / 365.2425).floor() as i32;
    if t < (year_start(y) as f64) * DAY {
        y -= 1;
    }
    if t >= (year_start(y + 1) as f64) * DAY {
        y += 1;
    }
    y
}
fn bst(t: f64) -> bool {
    let y = year(t);
    let change = |m| {
        let last = start(y, m + 1) - 1;
        (last - (last + 4).rem_euclid(7)) as f64 * DAY + 3600.
    };
    t >= change(3) && t < change(10)
}
fn local(t: f64) -> f64 {
    if bst(t) {
        t + 3600.
    } else {
        t
    }
}
pub(crate) fn fields(utc: f64) -> [i32; 5] {
    let t = local(utc);
    let y = year(t);
    let d = (t / DAY).floor() as i64;
    let m = (1..=12).rev().find(|&m| d >= start(y, m)).unwrap();
    [
        y,
        m,
        (d - start(y, m)) as i32 + 1,
        (t / 3600.).floor() as i32 % 24,
        (t / 60.).floor() as i32 % 60,
    ]
}
// Pick the first occurrence of a repeated hour and roll gaps forward.
fn manual([y, m, d, h, min]: [i32; 5]) -> f64 {
    let t = (start(y, m) + i64::from(d.clamp(1, days(y, m)) - 1)) as f64 * DAY
        + f64::from(h * 3600 + min * 60);
    if bst(t - 3600.) {
        t - 3600.
    } else {
        t
    }
}
pub(crate) fn now() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs_f64()
}

pub struct Clock {
    pub utc: f64,
    pub rate: i32,
    pub speed: i32,
    pub open: bool,
}
impl Default for Clock {
    fn default() -> Self {
        let fixed = std::env::var("EDINMAP_TIME")
            .ok()
            .and_then(|s| s.parse::<f64>().ok())
            .filter(|t| (946684800.0..4102444800.).contains(t));
        Self {
            utc: fixed.unwrap_or(crate::interface::UI.opening_time_utc),
            rate: 0,
            speed: 600,
            open: false,
        }
    }
}
impl Clock {
    pub fn tick(&mut self, elapsed: f64) {
        if self.rate == 1 {
            self.utc = now()
        } else {
            self.utc += elapsed * f64::from(self.rate);
        }
        if self.utc >= 4102444800. {
            self.utc = 4102444799.;
            self.rate = 0;
        }
    }
    pub fn ui(&mut self, ctx: &egui::Context, stats: bool) {
        if !self.open {
            return;
        }
        let inset = crate::interface::UI.inset;
        let right = if stats { inset + 202. } else { inset };
        egui::Area::new("edinburgh time".into())
            .anchor(egui::Align2::RIGHT_TOP, [-right, 78.])
            .movable(false)
            .show(ctx, |ui| {
                super::graphics::overlay().show(ui, |ui| {
                    ui.spacing_mut().item_spacing.x = 4.;
                    let mut date = fields(self.utc);
                    let previous = date;
                    let fields_row = ui.horizontal(|ui| {
                        for (i, span, label, separator) in [
                            (2, 1..=31, "Day", "/"),
                            (1, 1..=12, "Month", "/"),
                            (0, 2000..=2099, "Year", ""),
                            (3, 0..=23, "Hour", ":"),
                            (4, 0..=59, "Minute", ""),
                        ] {
                            ui.add(
                                egui::DragValue::new(&mut date[i])
                                    .range(span)
                                    .custom_formatter(|n, _| format!("{:02}", n as i32)),
                            )
                            .on_hover_text(label);
                            if separator.is_empty() {
                                ui.add_space(3.);
                            } else {
                                ui.label(separator);
                            }
                        }
                        ui.label(if bst(self.utc) { "BST" } else { "GMT" });
                    });
                    ui.horizontal(|ui| {
                        if ui.selectable_label(self.rate == 1, "Live").clicked() {
                            self.rate = 1;
                            self.utc = now();
                        }
                        if ui.button(if self.rate != 0 { "Ⅱ" } else { "▶" }).clicked() {
                            self.rate = if self.rate != 0 { 0 } else { self.speed };
                        }
                        if ui.button(format!("{}×", self.speed)).clicked() {
                            self.speed = match self.speed {
                                60 => 600,
                                600 => 3600,
                                _ => 60,
                            };
                            if self.rate > 1 {
                                self.rate = self.speed;
                            }
                        }
                        ui.spacing_mut().slider_width =
                            fields_row.response.rect.right() - ui.cursor().left();
                        let mut minute = date[3] * 60 + date[4];
                        if ui
                            .add(egui::Slider::new(&mut minute, 0..=1439).show_value(false))
                            .changed()
                        {
                            date[3] = minute / 60;
                            date[4] = minute % 60;
                        }
                    });
                    if date != previous {
                        self.utc = manual(date);
                        self.rate = 0;
                    }
                });
            });
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Sky {
    pub sun: Vec3,
    pub moon: Vec3,
    pub phase: f32,
    pub lamps: f32,
    pub homes: f32,
    pub sidereal: f32,
    pub evening: f32,
}
fn smooth(a: f64, b: f64, x: f64) -> f64 {
    let q = ((x - a) / (b - a)).clamp(0., 1.);
    q * q * (3. - 2. * q)
}
impl Sky {
    pub fn at(utc: f64) -> Self {
        let rad = std::f64::consts::PI / 180.;
        let t = utc / DAY - 10957.5;
        let d = t + 69. / DAY;
        let lat = 55.93927864 * rad;
        let theta = (280.46061837 + 360.98564736629 * t - 3.24225895).rem_euclid(360.) * rad;
        let eps = (23.43929 - 0.000000356 * d) * rad;
        let m = (357.52911 + 0.98560028 * d) * rad;
        let sun = (280.46646 + 0.98564736 * d + 1.9146 * m.sin() + 0.020 * (2. * m).sin()) * rad;
        let a = (134.9634 + 13.06499295 * d) * rad;
        let f = (93.2721 + 13.22935024 * d) * rad;
        let e = (297.8502 + 12.19074912 * d) * 2. * rad;
        let lon = (218.31645
            + 13.17639648 * d
            + 6.289 * a.sin()
            + 1.274 * (e - a).sin()
            + 0.658 * e.sin()
            + 0.214 * (2. * a).sin()
            - 0.186 * m.sin()
            - 0.114 * (2. * f).sin()
            + 0.059 * (e - 2. * a).sin()
            + 0.057 * (e - m - a).sin()
            + 0.053 * (e + a).sin()
            + 0.046 * (e - m).sin()
            + 0.041 * (a - m).sin()
            - 0.035 * (e * 0.5).sin()
            - 0.031 * (a + m).sin()
            - 0.015 * (2. * f - e).sin()
            + 0.011 * (a - 4. * e * 0.5).sin())
            * rad;
        let b = (5.128 * f.sin()
            + 0.281 * (a + f).sin()
            + 0.278 * (a - f).sin()
            + 0.173 * (e - f).sin()
            + 0.055 * (e + f - a).sin()
            + 0.046 * (e - f - a).sin()
            + 0.033 * (e + f).sin()
            + 0.017 * (2. * a + f).sin())
            * rad;
        let km = 385001.
            - 20905. * a.cos()
            - 3699. * (e - a).cos()
            - 2956. * e.cos()
            - 570. * (2. * a).cos();
        let horizontal = |l: f64, b: f64| {
            let x = b.cos() * l.cos();
            let y = b.cos() * l.sin() * eps.cos() - b.sin() * eps.sin();
            let z = b.cos() * l.sin() * eps.sin() + b.sin() * eps.cos();
            let r = x * theta.cos() + y * theta.sin();
            let east = y * theta.cos() - x * theta.sin();
            let north = z * lat.cos() - r * lat.sin();
            let g = 1.029193 * rad;
            DVec3::new(
                east * g.cos() + north * g.sin(),
                z * lat.sin() + r * lat.cos(),
                east * g.sin() - north * g.cos(),
            )
        };
        let geo = horizontal(lon, b);
        let solar = horizontal(sun, 0.);
        let phase = (1. - geo.dot((solar - geo * (km / 149597870.)).normalize())) * 0.5;
        let apparent = |p: DVec3| {
            let h = p.y.asin() / rad;
            let angle = (h + smooth(-1.5, -0.5, h) * 1.02
                / 60.
                / ((h.max(-1.) + 10.3 / (h.max(-1.) + 5.11)) * rad).tan())
                * rad;
            (DVec3::new(p.x, 0., p.z).normalize() * angle.cos() + DVec3::Y * angle.sin()).as_vec3()
        };
        let lamps = 1. - smooth(-5., 1., solar.y.asin() / rad);
        let h = local(utc).rem_euclid(DAY) / 3600.;
        let evening = if h < 3. { h + 24. } else { h };
        let occupancy = 0.055
            + 0.62 * (smooth(15., 19., evening) - smooth(21., 25., evening))
            + 0.23 * (smooth(5., 7., h) - smooth(8., 11., h));
        Self {
            sun: apparent(solar),
            moon: apparent((geo - DVec3::Y * (6371. / km)).normalize()),
            phase: phase as f32,
            lamps: lamps as f32,
            homes: (occupancy * lamps) as f32,
            sidereal: theta as f32,
            // YYMMDD is exactly representable in the shader. A dated colour
            // starts at dusk and never repeats on a subsequent anniversary.
            evening: if h >= 12. {
                let [y, m, d, _, _] = fields(utc);
                ((y - 2000) * 10000 + m * 100 + d) as f32
            } else {
                -1.
            },
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn opening_clock_is_paused_at_solstice_noon() {
        let noon = crate::interface::UI.opening_time_utc;
        assert_eq!(fields(noon), [2026, 6, 21, 13, 15]);
        for offset in [-60., 60.] {
            assert!(Sky::at(noon).sun.y > Sky::at(noon + offset).sun.y);
        }
        let mut clock = Clock::default();
        assert!(!clock.open);
        assert_eq!(clock.rate, 0);
        clock.tick(DAY);
        if std::env::var_os("EDINMAP_TIME").is_none() {
            assert_eq!(clock.utc, noon);
        }
    }
    #[test]
    fn event_dates_follow_the_local_evening() {
        let evening = |t| Sky::at(manual(t)).evening;
        assert_eq!(evening([2020, 11, 30, 2, 15]), -1.);
        assert_eq!(evening([2020, 11, 30, 20, 0]), 201130.);
        assert_eq!(evening([2020, 12, 1, 0, 0]), -1.);
        assert_eq!(evening([2026, 11, 30, 20, 0]), 261130.);
        assert_eq!(evening([2025, 3, 21, 20, 0]), 250321.);
        assert_eq!(evening([2026, 6, 21, 12, 0]), 260621.);
    }
    #[test]
    fn civil() {
        assert_eq!(fields(946684800.), [2000, 1, 1, 0, 0]);
        for date in [
            [2024, 2, 29, 12, 0],
            [2026, 6, 21, 0, 0],
            [2026, 12, 31, 23, 59],
        ] {
            assert_eq!(fields(manual(date)), date);
        }
        assert_eq!(fields(manual([2026, 3, 29, 1, 30])), [2026, 3, 29, 2, 30]);
        assert_eq!(
            fields(manual([2026, 10, 25, 1, 30]) + 3600.),
            [2026, 10, 25, 1, 30]
        );
        assert!(
            Sky::at(manual([2026, 12, 20, 20, 0])).homes
                > Sky::at(manual([2026, 12, 21, 3, 0])).homes
        );
    }

    // Same USNO apparent centre and noon phase fixtures as tests/daylight.test.ts.
    #[test]
    fn reference_sky() {
        let rows: Vec<serde_json::Value> =
            serde_json::from_str(include_str!("../../../tests/sky.json")).unwrap();
        for row in rows {
            let utc = row["utc"].as_f64().unwrap();
            let s = Sky::at(utc);
            for (p, altitude, azimuth) in [(s.sun, "alt", "az"), (s.moon, "ma", "mz")] {
                if let Some(h) = row[altitude].as_f64() {
                    let az = (p.x.atan2(-p.z).to_degrees() - 1.029193).rem_euclid(360.);
                    assert!((p.y.asin().to_degrees() - h as f32).abs() < 0.5);
                    assert!((az - row[azimuth].as_f64().unwrap() as f32).abs() < 0.5);
                }
            }
            let noon = Sky::at((utc / DAY).floor() * DAY + 43200.);
            assert!((noon.phase * 100. - row["phase"].as_f64().unwrap() as f32).abs() < 1.);
        }
    }
    #[test]
    fn equal_elapsed_time() {
        for fps in [30, 60, 120] {
            let mut c = Clock {
                rate: 600,
                utc: 1782043200.,
                ..Default::default()
            };
            for _ in 0..fps {
                c.tick(1. / f64::from(fps));
            }
            assert!((c.utc - 1782043800.).abs() < 0.001);
        }
    }
}
