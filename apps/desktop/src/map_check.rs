// Exercise real window rendering and tile transitions without altering
// preferences. Save the composited UI, including controls and map labels.
use super::*;
use anyhow::ensure;
use atlas::Layer;
pub struct Check {
    dir: PathBuf,
    site: Option<String>,
    step: usize,
    settled: u8,
    start: Instant,
    pan: LevelPan,
    links: std::collections::HashMap<String, String>,
}
const VIEWS: [&str; 34] = [
    "opening",
    "clock",
    "clock-closed",
    "share",
    "link-drone",
    "link-walk",
    "link-terrain",
    "pan",
    "overview",
    "slope",
    "elevation",
    "search",
    "drone",
    "free-look",
    "walk",
    "phone",
    "telephoto",
    "review",
    "retake",
    "resume",
    "return",
    "district",
    "block",
    "close",
    "pilot-map",
    "pilot-walk",
    "preferences",
    "survey",
    "survey-site",
    "street-layers",
    "stops",
    "signals",
    "cycle",
    "pylons",
];
// Run the drag over multiple rendered frames so the tile worker can
// replace overview heights with full-resolution data during the gesture.
#[derive(Default)]
struct LevelPan {
    frame: usize,
    altitude: f32,
    min: f32,
    max: f32,
    initial: HashSet<i32>,
}
impl LevelPan {
    fn begin(&mut self, g: &Game) {
        let h = g.ground(g.target());
        self.altitude = g.nav.orbit.eye().y;
        self.min = h;
        self.max = h;
        self.initial = g.tiles.keys().copied().collect();
    }
    fn tick(&mut self, g: &mut Game) -> Result<bool> {
        let h = g.ground(g.target());
        self.min = self.min.min(h);
        self.max = self.max.max(h);
        ensure!(
            g.nav.orbit.eye().y == self.altitude,
            "Map altitude changed during a pan or tile load"
        );
        let size = g.size();
        if self.frame < 96 {
            let step = self.frame % 32;
            if step == 0 {
                g.pointer = size * 0.5 - Vec2::X * size.y * 0.4;
                g.press_map(false);
            }
            let next = g.pointer + Vec2::X * size.y * 0.025;
            g.drag_map(next);
            g.pointer = next;
            if step == 31 {
                g.release_map()
            }
        } else if self.frame == 96 {
            g.keys.insert(Key::ArrowUp);
        } else if self.frame == 108 {
            g.keys.remove(&Key::ArrowUp);
        } else if self.frame > 108 {
            return Ok(true);
        }
        self.frame += 1;
        Ok(false)
    }
}
// Exercise actual button hit areas, including any overlap with other panels.
fn click(g: &mut Game, area: &str, offset_from_bottom: f32) -> Result<()> {
    let rect = g
        .ctx
        .memory(|m| m.area_rect(area.to_owned()))
        .context("Missing control group")?;
    let pos = rect.center_bottom() - egui::vec2(0., offset_from_bottom);
    tap(g, pos);
    Ok(())
}
fn toggle_clock(g: &mut Game) -> Result<()> {
    let rect = g
        .ctx
        .memory(|m| m.area_rect("tools"))
        .context("Missing clock toolbar")?;
    let slot = crate::interface::UI.button + 8.;
    tap(g, rect.right_center() - egui::vec2(26. + 2. * slot, 0.));
    Ok(())
}
fn tap(g: &mut Game, pos: egui::Pos2) {
    let events = &mut g.ui.egui_input_mut().events;
    events.push(egui::Event::PointerMoved(pos));
    for pressed in [true, false] {
        events.push(egui::Event::PointerButton {
            pos,
            button: egui::PointerButton::Primary,
            pressed,
            modifiers: Default::default(),
        });
    }
}
impl Check {
    pub fn new(dir: PathBuf, site: Option<String>) -> Result<Self> {
        std::fs::create_dir(&dir)?;
        Ok(Self {
            dir,
            step: if site.as_deref() == Some("infrastructure") {
                VIEWS.len() - public_layers::FEATURES.len() - 1
            } else {
                0
            },
            site,
            settled: 0,
            start: Instant::now(),
            pan: LevelPan::default(),
            links: serde_json::from_str(include_str!("../../../tests/view-links.json"))?,
        })
    }
    pub fn capture(&self) -> Option<PathBuf> {
        (self.settled == 3).then(|| self.dir.join(format!("{}.ppm", VIEWS[self.step])))
    }
    pub fn tick(&mut self, g: &mut Game) -> Result<bool> {
        ensure!(self.start.elapsed().as_secs() < 120, "Map check timed out");
        ensure!(
            g.failed.is_empty() && g.notice.is_empty(),
            "Map check failed at {} · {}",
            VIEWS[self.step],
            g.notice
        );
        if VIEWS[self.step] == "pan" && !self.pan.tick(g)? {
            return Ok(false);
        }
        if self.settled < 3 {
            if VIEWS[self.step] == "street-layers" {
                g.nav.layers = true;
            }
            if g.pending.is_none() && g.nav.landing.is_none() && !g.street_worker.pending() {
                self.settled += 1;
            }
            return Ok(false);
        }
        println!("Checked {}", VIEWS[self.step]);
        let centre = g.size() * 0.5;
        match VIEWS[self.step] {
            "street-layers" | "stops" | "signals" | "cycle" | "pylons" => {
                ensure!(g.city.library.is_some(), "Missing public data");
                let index = self.step + public_layers::FEATURES.len() + 1 - VIEWS.len();
                if index == 0 {
                    ensure!(
                        !g.nav.public.show_overview,
                        "Street symbols must start hidden"
                    );
                    g.nav.public.show_overview = true;
                } else {
                    ensure!(
                        g.nav.public.has_symbol(&g.city, index - 1),
                        "Missing street symbol"
                    );
                }
                let Some(&(_, label, x, z, _)) = public_layers::FEATURES.get(index) else {
                    return Ok(true);
                };
                g.nav.layers = false;
                g.select(Vec2::new(x, z));
                g.nav.orbit.yaw = 0.;
                g.nav.orbit.tilt = if label == "Pylons" { 0.88 } else { 0.42 };
                g.nav.orbit.distance = if label == "Pylons" { 170. } else { 100. };
                g.settings.adaptive = false;
            }
            "opening" => {
                ensure!(g.nav.active && g.nav.layer == Layer::Buildings && !g.nav.orbit.flat);
                ensure!(!g.clock.open && g.clock.rate == 0);
                toggle_clock(g)?;
            }
            "clock" => {
                ensure!(g.clock.open && g.clock.rate == 0);
                ensure!(g.ctx.memory(|m| m.area_rect("edinburgh time")).is_some());
                toggle_clock(g)?;
            }
            "clock-closed" => {
                ensure!(!g.clock.open && g.clock.rate == 0);
                ensure!(g.clock.utc == crate::daylight::Clock::default().utc);
                let rect = g
                    .ctx
                    .memory(|m| m.area_rect("tools"))
                    .context("Missing share toolbar")?;
                tap(g, rect.left_center() + egui::vec2(26., 0.));
            }
            "share" => {
                ensure!(g.share.open, "Missing share panel");
                if g.city.city == "edinburgh" && !g.city.pilot {
                    ensure!(g.share_link()?.ends_with(&self.links["map"]));
                    // Exercise the paste field and Enter without touching the user's clipboard.
                    g.ctx.memory_mut(|m| m.request_focus("shared-url".into()));
                    let events = &mut g.ui.egui_input_mut().events;
                    events.push(egui::Event::Paste(self.links["drone"].clone()));
                    for pressed in [true, false] {
                        events.push(egui::Event::Key {
                            key: egui::Key::Enter,
                            physical_key: None,
                            pressed,
                            repeat: false,
                            modifiers: Default::default(),
                        });
                    }
                } else {
                    g.share.open = false;
                    self.step += 3;
                    self.pan.begin(g);
                }
            }
            "link-drone" => {
                ensure!(!g.nav.active && g.camera.fly);
                ensure!(
                    (g.camera.yaw - 0.1).abs() < 0.00001
                        && (g.camera.bearing() - 0.575).abs() < 0.00001
                );
                ensure!(
                    (g.camera.pitch + 0.255).abs() < 0.00001
                        && (g.camera.pos.y - 199.517).abs() < 0.01
                );
                ensure!(
                    g.share_link()?.ends_with(&self.links["drone"]),
                    "Changed drone fragment"
                );
                g.open_link(&format!(
                    "https://example.org/{}",
                    self.links["walk"].as_str()
                ))?;
            }
            "link-walk" => {
                ensure!(!g.nav.active && !g.camera.fly && g.nav.shared_eye == Some(1.73));
                ensure!(
                    (g.camera.bearing() - 1.05).abs() < 0.00001
                        && (g.camera.pitch - 0.115).abs() < 0.00001
                );
                ensure!(
                    g.share_link()?.ends_with(&self.links["walk"]),
                    "Changed walk fragment"
                );
                g.open_link(self.links["terrain"].as_str())?;
            }
            "link-terrain" => {
                ensure!(
                    g.nav.active
                        && g.nav.orbit.flat
                        && g.nav.layer == Layer::Slope
                        && g.nav.buildings
                );
                ensure!(!g.nav.names && !g.nav.network && (g.nav.scale - 4.4).abs() < 0.001);
                ensure!(
                    g.share_link()?.ends_with(&self.links["terrain"]),
                    "Changed terrain fragment"
                );
                let focus = g.nav.orbit.focus;
                g.open_link(&self.links["terrain"].replace("slope-view", "satellite"))?;
                ensure!(g.nav.orbit.focus == focus && g.nav.layer == Layer::Buildings);
                ensure!(g.notice.contains("Satellite"));
                g.notice.clear();
                g.nav = navigation::Navigation::new(&g.city);
                self.pan.begin(g);
            }
            "pan" => {
                let loaded = g
                    .tiles
                    .keys()
                    .filter(|id| !self.pan.initial.contains(id))
                    .count();
                ensure!(
                    loaded > 0 && self.pan.max - self.pan.min > 1.,
                    "Need a varied terrain section crossing tile boundaries"
                );
                println!("Level pan · {:.1} m terrain change · {} newly loaded cells · altitude change 0 m",self.pan.max-self.pan.min,loaded);
                click(g, "navigation", 26. + 3. * 41.)?;
            }
            "overview" => {
                ensure!(g.nav.orbit.flat);
                g.nav = navigation::Navigation::new(&g.city);
                g.nav.layer = Layer::Slope;
                g.nav.layers = true;
            }
            "slope" => {
                g.nav.layer = Layer::Elevation;
                g.nav.layers = false;
                g.nav.measuring = true;
                for dx in [-0.12, 0.12] {
                    g.pointer = centre + Vec2::X * centre.x * dx;
                    g.press_map(false);
                    g.release_map();
                }
                ensure!(g.nav.points.len() == 2);
            }
            "elevation" => {
                g.nav.dismiss();
                g.nav.layer = Layer::Buildings;
                g.nav.search = true;
                g.nav.query = "Princes".into();
                g.zoom(centre, 0.5);
            }
            "search" => {
                let v = g
                    .city
                    .views
                    .iter()
                    .find(|v| v.walk)
                    .context("Needs a walking preset")?;
                g.select(Vec2::new(v.pos[0], v.pos[2]));
                g.nav.search = false;
                click(g, "navigation", 26.)?;
            }
            "drone" => {
                ensure!(!g.nav.active && g.camera.fly);
                let start = g.camera.pos;
                let forward = g.camera.forward();
                g.camera.look(1.2, 0.1);
                g.keys.insert(Key::KeyW);
                g.update(0.04);
                g.keys.clear();
                let delta = (g.camera.pos - start).xz();
                ensure!(
                    delta.normalize().dot(forward) > 0.999
                        && g.camera.direction().xz().dot(forward) < 0.5,
                    "Looking around steered the drone"
                );
                g.camera.pos = start;
            }
            "free-look" => {
                g.back_to_map();
                g.travel(false);
            }
            "walk" => {
                ensure!(!g.nav.active && !g.camera.fly);
                click(g, "camera", 26.)?;
            }
            "phone" => {
                ensure!(g.phone.live());
                g.phone_key(Key::KeyG);
                let layout = phone::Layout::new(g.ctx.screen_rect().size());
                tap(g, layout.lens_position(2));
            }
            "telephoto" => {
                ensure!(g.phone.live() && g.renderer.lens == Some(2.));
                let layout = phone::Layout::new(g.ctx.screen_rect().size());
                tap(g, layout.rail.center());
            }
            "review" => {
                let file = g.phone.save_to(&self.dir)?;
                println!("Saved photo · {} bytes", std::fs::metadata(file)?.len());
                let layout = phone::Layout::new(g.ctx.screen_rect().size());
                let axis = if layout.vertical {
                    egui::Vec2::X
                } else {
                    egui::Vec2::Y
                };
                tap(
                    g,
                    layout.rail.center() - axis * layout.rail.size().max_elem() * 0.32,
                );
            }
            "retake" => {
                ensure!(g.phone.live());
                g.phone_key(Key::Escape);
                ensure!(!g.phone.active && !g.nav.active && !g.camera.fly);
            }
            "resume" => click(g, "return", 26.)?,
            "return" => {
                ensure!(g.nav.active && g.target().distance(g.camera.pos.xz()) < 0.01);
                // Exercise a travel cutoff shorter than both map test distances.
                g.settings.detail = 230.;
                g.nav.names = false;
                g.nav.orbit.yaw = g.city.views.iter().find(|v| v.walk).unwrap().yaw;
                g.nav.orbit.distance = 680.;
            }
            "district" => g.zoom(centre, 280. / 680.),
            "block" => {
                ensure!((g.nav.orbit.distance - 280.).abs() < 0.01);
                g.zoom(centre, 100. / 280.);
            }
            "close" => {
                ensure!((g.nav.orbit.distance - 100.).abs() < 0.01);
                if let Some(label) = &self.site {
                    let v = g
                        .city
                        .views
                        .iter()
                        .find(|v| v.walk && v.label == *label)
                        .context("Unknown review view")?;
                    g.nav = navigation::Navigation::new(&g.city);
                    g.nav.orbit.focus = v.pos.into();
                    g.nav.orbit.distance = 325.;
                    g.nav.orbit.yaw = v.yaw;
                    g.settings = Settings {
                        visibility_km: 10.,
                        adaptive: false,
                        ..Default::default()
                    };
                } else {
                    return Ok(true);
                }
            }
            "pilot-map" => {
                ensure!(g.nav.active);
                let v = g
                    .city
                    .views
                    .iter()
                    .find(|v| Some(&v.label) == self.site.as_ref())
                    .unwrap();
                g.nav.active = false;
                g.camera = Camera::at(v);
                g.camera.pitch = -0.09;
            }
            "pilot-walk" => {
                ensure!(!g.nav.active && !g.camera.fly);
                g.settings.adaptive = true;
                g.settings.overlay = true;
                g.menu = true;
            }
            "preferences" => {
                ensure!(g.menu);
                if g.city.survey.is_none() {
                    return Ok(true);
                }
                g.open_survey();
            }
            "survey" => {
                ensure!(g.survey.open);
                g.survey.check_selection(&g.city);
            }
            "survey-site" => {
                ensure!(g.survey.open);
                return Ok(true);
            }
            _ => unreachable!(),
        }
        self.step += 1;
        self.settled = 0;
        Ok(false)
    }
}
