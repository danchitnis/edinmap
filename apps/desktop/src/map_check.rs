// Exercise real window rendering and tile transitions without altering
// preferences. Save the composited UI, including controls and map labels.
use super::*;
use crate::interface::TravelChoice;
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
// The map rail can gain modes. Derive the slot from its public identifier.
fn click_rail(g: &mut Game, id: &str) -> Result<()> {
    let index = UI
        .rail
        .iter()
        .rev()
        .position(|item| item.id == id)
        .context("Missing map control")?;
    let from_bottom = index + UI.travel.len();
    click(
        g,
        "navigation",
        26. + from_bottom as f32 * (UI.button + UI.gap),
    )
}
fn click_travel(g: &mut Game, id: TravelChoice) -> Result<()> {
    let index = UI
        .travel
        .iter()
        .rev()
        .position(|item| item.id == id)
        .context("Missing travel mode")?;
    click(g, "navigation", 26. + index as f32 * (UI.button + UI.gap))
}
fn toggle_minimap(g: &mut Game) -> Result<()> {
    click(
        g,
        "navigation",
        26. + UI.travel.len() as f32 * (UI.button + UI.gap),
    )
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
        use TravelChoice::*;
        ensure!(
            UI.travel
                .iter()
                .map(|item| item.id)
                .eq([Drone, Car, Motorbike, Walk, Bike]),
            "Unexpected travel order"
        );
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
        let label = if self.site.as_deref() == Some("howden") {
            ["opening", "approach", "past-trees"][self.step]
        } else if self.site.as_deref() == Some("gamepad") {
            ["opening", "overhead", "selected", "car"][self.step]
        } else if self.site.as_deref() == Some("motorbike") {
            [
                "opening", "chase", "cockpit", "moving", "turn", "car", "braking", "map",
            ][self.step]
        } else if self.site.as_deref() == Some("cycling") {
            [
                "opening",
                "edit",
                "route",
                "confirmed",
                "gearing",
                "ride",
                "walk",
                "car",
                "drone",
                "motorbike",
                "edit-again",
                "map",
            ][self.step]
        } else {
            VIEWS[self.step]
        };
        (self.settled == 3).then(|| self.dir.join(format!("{label}.ppm")))
    }
    pub fn tick(&mut self, g: &mut Game) -> Result<bool> {
        ensure!(self.start.elapsed().as_secs() < 120, "Map check timed out");
        ensure!(
            g.failed.is_empty() && g.notice.is_empty(),
            "Map check failed at {} · {}",
            VIEWS[self.step],
            g.notice
        );
        if !matches!(
            self.site.as_deref(),
            Some("motorbike" | "cycling" | "gamepad")
        ) && VIEWS[self.step] == "pan"
            && !self.pan.tick(g)?
        {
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
        if self.site.as_deref() == Some("gamepad") {
            // Feed the Mac controller channels through the real map and landing code.
            let goal = Vec2::new(3280.596, -2125.237);
            let yaw = -0.575;
            let mut pad = gamepad::Adapter::default();
            pad.read([0.; 8], 0);
            let mut input =
                |g: &mut Game, axes, buttons| g.update_map(0.02, pad.read(axes, buttons));
            match self.step {
                0 => {
                    g.nav.orbit.distance = 100.;
                    g.nav.orbit.yaw = yaw;
                    g.nav.orbit.flat = true;
                    g.select(goal + g.nav.orbit.right().xz().perp() * 11.);
                }
                1 => {
                    for _ in 0..10 {
                        input(g, [0., 1., 0., 0., 0., 0., 0., 0.], 0);
                    }
                    ensure!(g.target().distance(goal) < 0.01, "Pan missed the road");
                    for _ in 0..10 {
                        input(g, [0., 0., 1., 1., 0., 0., 0., 1.], 0);
                    }
                    let orbit = g.nav.orbit;
                    ensure!(!orbit.flat && (orbit.tilt - 0.2).abs() < 0.001);
                    ensure!((orbit.yaw - yaw - 0.34).abs() < 0.001 && orbit.distance < 70.);
                    for _ in 0..10 {
                        input(g, [0., 0., -1., 0., 1., 0., 0., 0.], 0);
                    }
                    ensure!((g.nav.orbit.distance - 100.).abs() < 0.01);
                }
                2 => input(g, [1., 0., 1., 1., 0., 0., 0., 0.], 32),
                _ => {
                    let car = g
                        .renderer
                        .vehicle_frame
                        .context("X did not start the car")?;
                    ensure!(g.driving.is_some() && g.renderer.model == Model::Car);
                    ensure!(car.body.position.xz().distance(goal) < 0.5);
                    ensure!((car.body.yaw - yaw).abs() < 0.001 && car.speed == 0.);
                    return Ok(true);
                }
            }
            self.step += 1;
            self.settled = 0;
            return Ok(false);
        }
        if self.site.as_deref() == Some("howden") {
            // Drive along the left edge of Howden Hall Drive past tree
            // records 38323 and 38309. Test actual collision data in the pack.
            match self.step {
                0 => {
                    g.select(Vec2::new(4560.5, 3910.12));
                    g.nav.orbit.distance = 140.;
                    g.nav.orbit.yaw = -2.17;
                    g.settings.wind_speed = 0.;
                    click_travel(g, TravelChoice::Car)?;
                }
                1 => {
                    ensure!(g.driving.is_some() && g.renderer.model == Model::Car);
                    for root in [Vec2::new(4551., 3917.), Vec2::new(4547., 3920.)] {
                        ensure!(
                            g.city.floor(&g.tiles, root, None).is_some(),
                            "Blocked tree root {root:?}"
                        );
                    }
                    g.keys.insert(Key::KeyW);
                    for _ in 0..240 {
                        g.update(1. / 60.);
                        let car = g.renderer.vehicle_frame.context("No car")?;
                        ensure!(!car.blocked, "Car blocked at {:?}", car.body.position);
                        if g.camera.pos.x < 4544. {
                            break;
                        }
                    }
                    g.keys.remove(&Key::KeyW);
                    ensure!(g.camera.pos.x < 4544. && g.camera.pos.z > 3920.);
                }
                _ => return Ok(true),
            }
            self.step += 1;
            self.settled = 0;
            return Ok(false);
        }
        if self.site.as_deref() == Some("motorbike") {
            match self.step {
                0 => {
                    g.select(Vec2::new(3280.596, -2125.237));
                    g.nav.orbit.distance = 140.;
                    g.nav.orbit.yaw = -0.575;
                    g.settings.wind_speed = 0.;
                    click_travel(g, TravelChoice::Motorbike)?;
                }
                1 => {
                    ensure!(g.renderer.model == Model::Motorbike && g.driving.is_some());
                    let f = g.renderer.vehicle_frame.context("Missing motorcycle")?;
                    ensure!(f.speed == 0. && f.animation[3] == 0. && f.gear == 1);
                    g.driving.as_mut().unwrap().change_view();
                }
                2 => {
                    ensure!(
                        g.renderer
                            .vehicle_frame
                            .context("Missing cockpit")?
                            .animation[3]
                            == 1.
                    );
                    g.driving.as_mut().unwrap().change_view();
                    g.keys.insert(Key::KeyW);
                    for _ in 0..58 {
                        g.update(1. / 60.);
                    }
                    g.keys.remove(&Key::KeyW);
                }
                3 => {
                    let f = g.renderer.vehicle_frame.context("No ride")?;
                    ensure!(!f.blocked && f.speed > 3. && f.animation[1].abs() > 0.01);
                    g.driving.as_mut().unwrap().change_view();
                    g.keys.insert(Key::ArrowRight);
                    for _ in 0..9 {
                        g.update(1. / 60.);
                    }
                    let turn = g.renderer.vehicle_frame.context("No turn")?;
                    ensure!(turn.suspension[0] > 0.04 && turn.suspension[2] > 0.1);
                    ensure!(turn.body.yaw > f.body.yaw && turn.eye.yaw == turn.body.yaw);
                }
                4 => {
                    g.keys.remove(&Key::ArrowRight);
                    let f = g.renderer.vehicle_frame.context("Missing rider view")?;
                    ensure!(!f.blocked && f.animation[3] == 1. && f.suspension[3] > 0.);
                    g.back_to_map();
                    g.nav.orbit.yaw = -0.575;
                    g.select_travel(TravelChoice::Car);
                }
                5 => {
                    ensure!(g.driving.is_some() && g.renderer.model == Model::Car);
                    g.keys.insert(Key::KeyW);
                    for _ in 0..90 {
                        g.update(1. / 60.);
                    }
                    g.keys.remove(&Key::KeyW);
                    ensure!(g.speed > 3.);
                    g.keys.insert(Key::Space);
                }
                6 => {
                    for _ in 0..120 {
                        g.update(1. / 60.);
                    }
                    let f = g.renderer.vehicle_frame.context("No car")?;
                    ensure!(!f.blocked && f.speed == 0. && (f.body.yaw + 0.575).abs() < 0.001);
                    g.back_to_map();
                }
                _ => {
                    ensure!(
                        g.nav.active && g.driving.is_none() && g.renderer.vehicle_frame.is_none()
                    );
                    return Ok(true);
                }
            }
            self.step += 1;
            self.settled = 0;
            return Ok(false);
        }
        if self.site.as_deref() == Some("cycling") {
            if matches!(self.step, 7 | 9) {
                let rect = g
                    .ctx
                    .memory(|m| m.area_rect("driver"))
                    .context("Missing speed and gear readout")?;
                ensure!(
                    rect.width() > 125. && rect.height() < 100.,
                    "Wrapped driver readout {rect:?}"
                );
            }
            match self.step {
                0 => {
                    g.select(Vec2::new(3280.596, -2125.237));
                    g.nav.orbit.distance = 140.;
                    g.nav.orbit.yaw = -0.575;
                    g.nav.orbit.tilt = 0.02;
                    click_travel(g, TravelChoice::Bike)?;
                }
                1 => {
                    ensure!(g.bike.editing && g.nav.orbit.flat);
                    for dy in [0., 0.1, 0.27] {
                        g.pointer = g.size() * Vec2::new(0.5, 0.5 + dy);
                        g.press_map(false);
                        g.release_map();
                    }
                    let pins: Vec<_> = g.bike.ride.route.pins().collect();
                    ensure!(pins.len() == 3);
                    let orbit = g.nav.orbit;
                    let p = pins[1];
                    let y = orbit.focus.y + (g.ground(p) - orbit.focus.y) * g.nav.exaggeration();
                    g.pointer = orbit
                        .project(Vec3::new(p.x, y, p.y), g.size())
                        .context("Pin projection")?;
                    g.press_map(false);
                    ensure!(g.bike.ride.route.dragged() == Some(1));
                    g.drag_map(g.pointer + Vec2::Y * g.size().y * 0.05);
                    g.release_map();
                    ensure!(
                        g.nav.orbit.focus == orbit.focus
                            && g.bike.ride.route.pins().nth(1) != Some(p)
                    );
                    g.bike.ride.route.undo();
                    ensure!(g.bike.ride.route.pins().eq(pins.into_iter()));
                    // Broughton St spans roughly -7.8 to +4.7 m from the target.
                    // Verify the kerb midpoint and drag to the eastern slab.
                    let lateral = (g.pointer.x - g.size().x * 0.5) / g.size().y;
                    ensure!(
                        (-0.029..-0.010).contains(&lateral),
                        "Unexpected centre {lateral}"
                    );
                    g.press_map(false);
                    g.drag_map(Vec2::new(
                        g.size().x * 0.5 + g.size().y * 0.079,
                        g.pointer.y,
                    ));
                    g.release_map();
                    ensure!(g.bike.ride.route.pins().nth(1).unwrap().distance(p) > 3.);

                    ensure!(
                        g.bike.ride.route.valid(),
                        "Invalid road trace: {:?}",
                        g.bike.ride.route.pins().collect::<Vec<_>>()
                    );
                }
                2 => {
                    ensure!(g.bike.ride.route.colours.iter().any(|&c| c >> 16 == 255));
                    let rect = g
                        .ctx
                        .memory(|m| m.area_rect("bike-edit"))
                        .context("Missing editor")?;
                    tap(g, rect.left_bottom() + egui::vec2(48., -16.));
                }
                3 => {
                    ensure!(g.bike.riding);
                    let gears = &g.bike.ride.gears;
                    ensure!(gears.erg && gears.rings() == [22, 36, 52]);
                    ensure!(
                        gears.cogs().len() == 12 && gears.cogs()[0] == 54 && gears.cogs()[11] == 11
                    );
                    let rect = g
                        .ctx
                        .memory(|m| m.area_rect("bike-hud"))
                        .context("Missing dashboard")?;
                    ensure!(rect.width() < 400., "Closed panel {rect:?}");
                    ensure!(g.show_minimap);
                    toggle_minimap(g)?;
                    g.bike.setup_open = true;
                }
                4 => {
                    let rect = g
                        .ctx
                        .memory(|m| m.area_rect("bike-hud"))
                        .context("Missing gear settings")?;
                    ensure!(
                        rect.width() > 540.
                            && rect.height() > 380.
                            && g.ctx.screen_rect().contains_rect(rect),
                        "Expanded panel {rect:?}"
                    );
                    ensure!(!g.show_minimap);
                    toggle_minimap(g)?;
                    g.bike.setup_open = false;
                    g.bike.ride.gears.shift(1);
                    ensure!(g.bike.ride.gears.target == 35);
                    ensure!(g.bike.ride.resume(false, g.bike.now()));
                    for _ in 0..60 {
                        g.update(1. / 60.);
                    }
                }
                5 => {
                    let rect = g
                        .ctx
                        .memory(|m| m.area_rect("bike-hud"))
                        .context("Missing ride panel")?;
                    ensure!(rect.width() < 400., "Collapsed panel {rect:?}");
                    ensure!(g.show_minimap);
                    ensure!(
                        g.bike.ride.profile[10] == Some(0.) && g.bike.ride.profile[15].is_some()
                    );
                    ensure!(g.bike.ride.distance > 0. && g.bike.ride.gears.rpm == 80.);
                    ensure!(g.bike.ride.gears.watts == Some(35.));
                    g.bike.ride.set_erg(false);
                    for _ in 0..1200 {
                        if g.bike.ride.paused {
                            break;
                        }
                        g.update(1. / 60.);
                    }
                    ensure!(
                        g.bike.ride.finished,
                        "Stopped after {} m",
                        g.bike.ride.distance
                    );
                    click_travel(g, TravelChoice::Walk)?;
                }
                6 => {
                    ensure!(!g.nav.active && !g.bike.riding && !g.camera.fly);
                    ensure!(g.renderer.vehicle_frame.is_none() && g.bike.ride.paused);
                    let end = g
                        .bike
                        .ride
                        .route
                        .pins()
                        .last()
                        .context("Missing last pin")?;
                    ensure!(
                        g.target().distance(end) < 0.1,
                        "Walk moved away from ride end"
                    );
                    click_travel(g, TravelChoice::Car)?;
                }
                7 => {
                    ensure!(g.driving.is_some() && g.renderer.model == Model::Car);
                    ensure!(g.target().distance(g.nav.orbit.focus.xz()) < 0.01);
                    click_travel(g, TravelChoice::Drone)?;
                }
                8 => {
                    ensure!(g.camera.fly && !g.nav.active && g.driving.is_none());
                    ensure!(g.target().distance(g.nav.orbit.focus.xz()) < 0.01);
                    click_travel(g, TravelChoice::Motorbike)?;
                }
                9 => {
                    ensure!(g.driving.is_some() && g.renderer.model == Model::Motorbike);
                    ensure!(g.target().distance(g.nav.orbit.focus.xz()) < 0.01);
                    click_travel(g, TravelChoice::Bike)?;
                }
                10 => {
                    ensure!(g.nav.active && g.bike.editing && g.nav.orbit.flat);
                    ensure!(g.target() == g.camera.pos.xz() && g.nav.orbit.yaw == g.camera.yaw);
                    ensure!(g.bike.ride.route.pins().count() == 3 && g.driving.is_none());
                    click_travel(g, TravelChoice::Bike)?;
                }
                _ => {
                    ensure!(g.nav.active && !g.bike.editing && g.renderer.vehicle_frame.is_none());
                    return Ok(true);
                }
            }
            self.step += 1;
            self.settled = 0;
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
                click_rail(g, "perspective")?;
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
                click_travel(g, TravelChoice::Drone)?;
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
                g.select_travel(TravelChoice::Walk);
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
