// The fragment is an allowlist. Never request the supplied site, open a
// path from the link or deserialize another user's device preferences.
use crate::{
    atlas::{Layer, Orbit},
    map_ui,
    navigation::{Landing, Navigation},
    Camera, Game,
};
use anyhow::{ensure, Context, Result};
use glam::{Vec2, Vec3, Vec3Swizzles};
use serde::{Deserialize, Serialize};
use std::sync::LazyLock;

#[derive(Deserialize)]
struct Spec {
    prefix: String,
    modes: Vec<String>,
    layers: Vec<String>,
    fields: Vec<(String, f64, f64, f64)>,
}
static SPEC: LazyLock<Spec> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../shared/view-link.json")).expect("view link schema")
});
const DEFAULT_PUBLIC_URL: &str = "https://edinmap.eelab.dev/";
const INVALID: &str = "Invalid or unsupported view link.";
const LIMIT: usize = 2048;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct View {
    mode: String,
    layer: String,
    x: f32,
    y: f32,
    z: f32,
    bearing: f32,
    pitch: f32,
    heading: f32,
    distance: f32,
    tilt: f32,
    flat: bool,
    scale: f32,
    names: bool,
    buildings: bool,
    network: bool,
    eye: f32,
    fov: f32,
}
fn angle(r: f32) -> f32 {
    r.sin().atan2(r.cos())
}
fn public_url() -> &'static str {
    option_env!("EDINMAP_PUBLIC_URL")
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_PUBLIC_URL)
}
impl View {
    fn encode(&self, city: &str) -> Result<String> {
        let base = public_url();
        ensure!(
            (base.starts_with("https://") || base.starts_with("http://"))
                && !base.contains(['#', '?', '@'])
                && !base.contains(char::is_whitespace),
            "Invalid EDINMAP_PUBLIC_URL"
        );
        let mut url = format!(
            "{}/{}{},{},{}",
            base.trim_end_matches('/'),
            SPEC.prefix,
            city,
            self.mode,
            self.layer
        );
        let values = serde_json::to_value(self)?;
        for (key, factor, _, _) in &SPEC.fields {
            let v = &values[key];
            let n = if let Some(b) = v.as_bool() {
                f64::from(b)
            } else {
                v.as_f64().context(INVALID)?
            };
            url.push(',');
            url.push_str(&((n * factor).round() as i64).to_string());
        }
        Self::decode(&url, city)?;
        Ok(url)
    }
    fn decode(text: &str, city: &str) -> Result<Self> {
        let text = text.trim();
        ensure!(text.len() <= LIMIT, INVALID);
        let fragment = text.split_once('#').map_or(text, |(_, tail)| tail);
        let payload = fragment.strip_prefix(&SPEC.prefix[1..]).context(INVALID)?;
        ensure!(payload.len() <= 320, INVALID);
        let mut parts = payload.split(',');
        ensure!(
            parts.next() == Some(city),
            "This view is for a different city."
        );
        let mode = parts.next().context(INVALID)?;
        let layer = parts.next().context(INVALID)?;
        ensure!(
            SPEC.modes.iter().any(|s| s == mode) && SPEC.layers.iter().any(|s| s == layer),
            INVALID
        );
        let mut values = serde_json::json!({"mode":mode,"layer":layer});
        for (key, factor, min, max) in &SPEC.fields {
            let raw = parts.next().context(INVALID)?;
            let digits = raw.strip_prefix('-').unwrap_or(raw);
            ensure!(
                !digits.is_empty()
                    && digits.len() <= 10
                    && digits.bytes().all(|b| b.is_ascii_digit()),
                INVALID
            );
            let number = raw.parse::<i64>().context(INVALID)? as f64 / factor;
            ensure!(number >= *min && number <= *max, INVALID);
            values[key] = if *factor == 1. {
                (number != 0.).into()
            } else {
                number.into()
            };
        }
        ensure!(parts.next().is_none(), INVALID);
        let view: Self = serde_json::from_value(values)?;
        ensure!(mode != "drone" || view.y >= 1., INVALID);
        Ok(view)
    }
}
#[derive(Default)]
pub struct Panel {
    pub open: bool,
    link: String,
    input: String,
    status: String,
}
impl Game {
    pub fn share_link(&self) -> Result<String> {
        let nav = &self.nav;
        let o = nav.orbit;
        let c = &self.camera;
        let (mode, p, bearing, pitch, heading) = if nav.active {
            ("map", o.focus, o.yaw, 0., o.yaw)
        } else {
            (
                if c.fly { "drone" } else { "walk" },
                c.pos,
                c.bearing(),
                c.pitch,
                c.yaw,
            )
        };
        View {
            mode: mode.into(),
            layer: match nav.layer {
                Layer::Buildings => "city-view",
                Layer::Slope => "slope-view",
                Layer::Elevation => "elevation",
            }
            .into(),
            x: p.x,
            y: p.y,
            z: p.z,
            bearing: angle(bearing),
            pitch,
            heading: angle(heading),
            distance: o.distance,
            tilt: o.tilt,
            flat: o.flat,
            scale: nav.scale,
            names: nav.names,
            buildings: nav.layer == Layer::Buildings || nav.buildings,
            network: nav.network,
            eye: if mode == "walk" {
                nav.shared_eye.unwrap_or(self.settings.eye_height)
            } else {
                1.68
            },
            fov: if nav.active {
                71_f32.to_radians()
            } else {
                nav.travel_fov
            },
        }
        .encode(&self.city.city)
    }
    pub fn open_link(&mut self, text: &str) -> Result<()> {
        let v = View::decode(text, &self.city.city)?;
        let p = Vec3::new(v.x, v.y, v.z);
        let (min, max) = self.city.bounds();
        ensure!(
            p.xz().cmpge(min).all() && p.xz().cmplt(max).all(),
            "This view is outside the city."
        );
        let mut nav = Navigation::new(&self.city);
        nav.layer = match v.layer.as_str() {
            "slope-view" => Layer::Slope,
            "elevation" => Layer::Elevation,
            "satellite" if !v.buildings => Layer::Elevation,
            _ => Layer::Buildings,
        };
        nav.buildings = v.buildings && nav.layer != Layer::Buildings;
        nav.orbit = Orbit {
            focus: p,
            distance: v.distance,
            tilt: v.tilt,
            yaw: v.bearing,
            flat: v.flat,
        };
        nav.names = v.names;
        nav.network = v.network;
        nav.scale = v.scale;
        self.notice.clear();
        if v.mode != "map" {
            nav.landing = Some(Landing::Link(v));
        } else if v.layer == "satellite" {
            self.notice = "Satellite imagery is unavailable offline. Showing the local map.".into();
        }
        self.nav = nav;
        self.keys.clear();
        self.drag = false;
        self.menu = false;
        self.share.open = false;
        Ok(())
    }
    // Only restore a travel camera once its neighbouring collision tiles
    // are ready. Never run the normal search for a different street.
    pub fn land_shared(&mut self, v: View) {
        let fly = v.mode == "drone";
        let mut pos = Vec3::new(v.x, v.y, v.z);
        if fly {
            pos.y = pos.y.max(self.ground(pos.xz()) + 1.);
        } else {
            let Some(y) = self
                .city
                .floor(&self.tiles, pos.xz(), Some(pos.y))
                .filter(|h| (h - pos.y).abs() <= 2.)
            else {
                self.notice = "Shared walking surface unavailable. Showing the map.".into();
                return;
            };
            // Retain the shared millimetres despite sample rounding.
            if (pos.y - y).abs() >= 0.01 {
                pos.y = y;
            }
            self.nav.shared_eye = Some(v.eye);
        }
        self.camera = Camera {
            pos,
            fly,
            yaw: if fly { v.heading } else { v.bearing },
            look_offset: if fly { v.bearing - v.heading } else { 0. },
            pitch: v.pitch,
        };
        self.nav.travel_fov = v.fov;
        self.nav.orbit.focus.y = self.ground(pos.xz());
        self.nav.active = false;
    }
    pub fn show_share(&mut self) {
        if self.nav.landing.is_some() {
            return;
        }
        self.keys.clear();
        self.stick = Vec2::ZERO;
        self.drag = false;
        self.menu = false;
        self.nav.dismiss();
        self.share = Panel {
            open: true,
            ..Default::default()
        };
        match self.share_link() {
            Ok(link) => self.share.link = link,
            Err(e) => self.share.status = e.to_string(),
        }
    }
    pub fn share_panel(&mut self, ctx: &egui::Context) {
        let mut open = self.share.open;
        let mut jump = false;
        let panel = &mut self.share;
        egui::Window::new("Share view")
            .open(&mut open)
            .frame(
                map_ui::panel()
                    .inner_margin(16.)
                    .fill(egui::Color32::from_rgba_unmultiplied(8, 24, 39, 230)),
            )
            .resizable(false)
            .collapsible(false)
            .anchor(egui::Align2::CENTER_CENTER, [0., 0.])
            .show(ctx, |ui| {
                ui.set_width((ctx.screen_rect().width() - 64.).clamp(210., 390.));
                ui.spacing_mut().item_spacing.y = 8.;
                ui.spacing_mut().interact_size.y = 30.;
                ui.spacing_mut().button_padding = egui::vec2(12., 6.);
                let action = |text: &str| {
                    egui::Button::new(
                        egui::RichText::new(text)
                            .strong()
                            .color(egui::Color32::from_rgb(134, 229, 255)),
                    )
                    .fill(egui::Color32::from_rgb(6, 61, 83))
                    .corner_radius(8.)
                };
                ui.label("Open this view on the web or in Edinmap.");
                ui.add(
                    egui::TextEdit::singleline(&mut panel.link.as_str())
                        .margin(egui::vec2(8., 7.))
                        .desired_width(f32::INFINITY),
                );
                if ui
                    .add_enabled(
                        !panel.link.is_empty(),
                        action("Copy link").min_size(egui::vec2(ui.available_width(), 33.)),
                    )
                    .clicked()
                {
                    panel.status = if copy(&panel.link).is_ok() {
                        "Link copied"
                    } else {
                        "Clipboard unavailable"
                    }
                    .into();
                }
                ui.add_space(8.);
                ui.separator();
                ui.strong("Open a shared view");
                let edit = ui.add(
                    egui::TextEdit::singleline(&mut panel.input)
                        .id("shared-url".into())
                        .hint_text("Paste a link or #view=…")
                        .char_limit(LIMIT + 1)
                        .margin(egui::vec2(8., 7.))
                        .desired_width(f32::INFINITY),
                );
                jump = edit.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                ui.horizontal(|ui| {
                    if ui.button("Paste").clicked() {
                        panel.paste();
                    }
                    jump |= ui
                        .add_enabled(!panel.input.is_empty(), action("Open view"))
                        .clicked();
                });
                if !panel.status.is_empty() {
                    ui.label(&panel.status);
                }
            });
        self.share.open = open;
        if open && jump {
            let text = self.share.input.clone();
            if let Err(e) = self.open_link(&text) {
                self.share.status = e.to_string();
            }
        }
    }
}
// egui-winit is built without its native clipboard feature. Access the
// system clipboard only on an explicit Paste or Copy action.
#[cfg(target_os = "macos")]
fn copy(text: &str) -> Result<()> {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let mut child = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped())
        .spawn()?;
    let result = child
        .stdin
        .take()
        .context("clipboard")?
        .write_all(text.as_bytes());
    let status = child.wait()?;
    result?;
    ensure!(status.success(), "clipboard");
    Ok(())
}
#[cfg(not(target_os = "macos"))]
fn copy(_: &str) -> Result<()> {
    anyhow::bail!("clipboard")
}
#[cfg(target_os = "macos")]
fn paste_text() -> Result<String> {
    use std::{
        io::Read,
        process::{Command, Stdio},
    };
    let mut child = Command::new("/usr/bin/pbpaste")
        .stdout(Stdio::piped())
        .spawn()?;
    let mut text = String::new();
    let result = child
        .stdout
        .take()
        .context("clipboard")?
        .take(LIMIT as u64 + 1)
        .read_to_string(&mut text);
    let status = child.wait()?;
    result?;
    ensure!(
        status.success() && text.len() <= LIMIT && !text.trim().is_empty(),
        INVALID
    );
    Ok(text.trim().into())
}
impl Panel {
    pub fn paste(&mut self) {
        #[cfg(target_os = "macos")]
        if let Ok(text) = paste_text() {
            self.input = text;
            self.status.clear();
            return;
        }
        self.status = "Paste a valid view link.".into();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn web_fragments_round_trip_without_using_the_host() {
        let views: std::collections::HashMap<String, String> =
            serde_json::from_str(include_str!("../../../tests/view-links.json")).unwrap();
        for fragment in views.values() {
            let from_old_host = format!("https://example.org/old?q=ignore{fragment}");
            let v = View::decode(&from_old_host, "edinburgh").unwrap();
            let base = option_env!("EDINMAP_PUBLIC_URL")
                .filter(|s| !s.is_empty())
                .unwrap_or(DEFAULT_PUBLIC_URL)
                .trim_end_matches('/');
            assert_eq!(v.encode("edinburgh").unwrap(), format!("{base}/{fragment}"));
            assert!(View::decode(fragment, "other").is_err());
            assert!(View::decode(&fragment.replace("#view=1,", "#view=2,"), "edinburgh").is_err());
            assert!(View::decode(&(fragment.clone() + ",0"), "edinburgh").is_err());
            assert!(View::decode(&fragment.replace("1239184", "NaN"), "edinburgh").is_err());
            assert!(View::decode(&fragment.replace("1239184", "90000000"), "edinburgh").is_err());
        }
    }
}
