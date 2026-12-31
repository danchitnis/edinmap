//! Exercise the production GPU passes without a window or user preferences.
//! Compare RGB bytes across settings changes, never across different GPUs.
use super::*;
use anyhow::ensure;
use graphics::{Preset, LABELS};

const NOON: f64 = 1797854400.;
const NIGHT: f64 = 1797883200.;
struct Scene<'a> {
    city: &'a City,
    gpu: Renderer,
    frame: Frame,
    tiles: HashMap<i32, Tile>,
    eye: Vec3,
    direction: Vec3,
}
impl Scene<'_> {
    fn load(&mut self, settings: &Settings) -> Result<()> {
        let near = nearby(self.city, self.eye.xz(), settings.range, &HashSet::new());
        self.tiles
            .retain(|id, _| near.iter().any(|(wanted, _)| wanted == id));
        self.gpu.retain(&self.tiles);
        for (id, _) in near {
            if let std::collections::hash_map::Entry::Vacant(entry) = self.tiles.entry(id) {
                self.gpu
                    .add(self.city, id, entry.insert(self.city.load(id)?));
            }
        }
        Ok(())
    }
    fn draw(&mut self, s: &Settings) -> Result<Vec<u8>> {
        self.gpu.configure(s.levels);
        self.render(s)
    }
    fn render(&mut self, s: &Settings) -> Result<Vec<u8>> {
        let size = [1280., 800.].map(|n| (n * s.scale) as u32);
        if size != self.frame.size || self.frame.hdr != s.profile.hdr() {
            self.frame = Frame::with_output(&self.gpu.device, size, s.profile.hdr(), false);
        }
        self.gpu.atmosphere = s.atmosphere;
        let mut encoder = self.gpu.device.create_command_encoder(&Default::default());
        self.gpu.draw(
            &self.frame,
            self.eye,
            self.direction,
            s.visibility_km * 1000.,
            s.detail,
            &mut encoder,
        );
        self.gpu.queue.submit([encoder.finish()]);
        self.gpu.read_rgb(&self.frame)
    }
}
fn differences(a: &[u8], b: &[u8]) -> usize {
    a.as_chunks::<3>()
        .0
        .iter()
        .zip(b.as_chunks::<3>().0)
        .filter(|(a, b)| a != b)
        .count()
}
fn check_same(label: &str, a: &[u8], b: &[u8]) -> Result<()> {
    ensure!(
        a == b,
        "{label} changed after restoration · {} differing pixels",
        differences(a, b)
    );
    Ok(())
}
pub fn run(city: &City) -> Result<()> {
    let adapter = adapter(&wgpu::Instance::default(), None)?;
    let mut gpu = pollster::block_on(Renderer::new(&adapter, city))?;
    gpu.check_output()?;
    gpu.check_bloom()?;
    ensure!(
        gpu.has_city_lighting(),
        "Use the Edinburgh light field for this check"
    );
    let cam = Camera::at(
        city.views
            .iter()
            .find(|v| v.label == "Marchmont")
            .context("Missing Marchmont")?,
    );
    let mut scene = Scene {
        city,
        frame: Frame::new(&gpu.device, [1280, 800]),
        gpu,
        tiles: HashMap::new(),
        eye: cam.eye(),
        direction: cam.direction(),
    };
    println!("{} · Marchmont · 21 Dec 2026", scene.gpu.gpu);
    if streets::available(city) {
        scene.gpu.paint(streets::raster_at(
            &scene.gpu.device,
            city,
            cam.pos.xz(),
            streets::SPAN,
        )?);
    }
    let mut s = Settings::default();
    Preset::Cinematic.apply(&mut s);
    scene.gpu.sky = daylight::Sky::at(NIGHT);
    scene.load(&s)?;
    let original = scene.draw(&s)?;
    // A previous view may have cached a nearly identical moon direction
    // and a different exposure. Neither may leak into a paused comparison.
    scene.gpu.static_view = false;
    scene.gpu.adapt_seconds = Some(0.016);
    scene.eye.x += 28.;
    scene.gpu.sky = daylight::Sky::at(NIGHT + 2.);
    scene.draw(&s)?;
    scene.eye = cam.eye();
    scene.gpu.static_view = true;
    scene.gpu.adapt_seconds = None;
    scene.gpu.sky = daylight::Sky::at(NIGHT);
    check_same("Settled camera", &original, &scene.draw(&s)?)?;
    let ids: HashSet<_> = scene.tiles.keys().copied().collect();
    s.range = 2000.;
    s.identify_profile();
    scene.load(&s)?;
    ensure!(!s.adaptive && s.levels == [3; 7] && s.detail == 900. && s.scale == 1.);
    ensure!(scene.tiles.len() > ids.len() && ids.iter().all(|id| scene.tiles.contains_key(id)));
    let wide = scene.draw(&s)?;
    println!(
        "Detail 1900 → 2000 m · {} → {} tiles · {} changed street pixels",
        ids.len(),
        scene.tiles.len(),
        differences(&original, &wide)
    );
    // Look towards a newly added outer tile. The radius should affect
    // that view even if the near street completely hides the added detail.
    let outer = *scene
        .tiles
        .keys()
        .filter(|id| !ids.contains(id))
        .min()
        .unwrap();
    let centre = city.grid.origin(outer) + Vec2::splat(city.grid.span as f32 * 0.5);
    scene.eye.y += 750.;
    scene.direction = (Vec3::new(centre.x, 80., centre.y) - scene.eye).normalize();
    let high = scene.draw(&s)?;
    let mut narrow = s.clone();
    narrow.visibility_km = 2.;
    let clipped = scene.draw(&narrow)?;
    ensure!(clipped != high, "View distance did not affect the horizon");
    check_same("View distance", &high, &scene.draw(&s)?)?;
    s.range = 1900.;
    s.identify_profile();
    scene.load(&s)?;
    ensure!(s.profile == Preset::Cinematic && scene.tiles.len() == ids.len());
    let low = scene.draw(&s)?;
    ensure!(low != high, "Detail radius did not affect the new tiles");
    println!(
        "Drone · {} pixels changed in the wider view",
        differences(&low, &high)
    );
    scene.eye = cam.eye();
    scene.direction = cam.direction();
    check_same("Detail", &original, &scene.draw(&s)?)?;
    // Evict near meshes and reinstall them to catch unstable depth ties.
    s.range = 400.;
    scene.load(&s)?;
    scene.draw(&s)?;
    s.range = 1900.;
    scene.load(&s)?;
    check_same("Tile reload", &original, &scene.draw(&s)?)?;
    for preset in Preset::ALL {
        preset.apply(&mut s);
        scene.load(&s)?;
        let baseline = scene.draw(&s)?;
        let reflections = s.levels[1];
        s.levels[1] = 0;
        s.identify_profile();
        let off = scene.draw(&s)?;
        ensure!(off != baseline, "{preset:?} reflections have no effect");
        s.levels[1] = reflections;
        s.identify_profile();
        let mut restored: Settings = serde_json::from_slice(&serde_json::to_vec(&s)?)?;
        restored.migrate();
        ensure!(restored == s && restored.profile == preset);
        check_same("Reflections", &baseline, &scene.draw(&restored)?)?;
        println!("{preset:?} · reflections {reflections} → 0 → {reflections} after reload · {} pixels responded · exact return",differences(&baseline,&off));
    }
    // Cinematic defaults to Haze 2. Exercise the entire range explicitly.
    s.atmosphere = [3; 2];
    s.identify_profile();
    for (label, utc) in [("noon", NOON), ("night", NIGHT)] {
        scene.gpu.sky = daylight::Sky::at(utc);
        let baseline = scene.draw(&s)?;
        for i in 0..9 {
            let mut prev = baseline.clone();
            let mut deltas = [0; 3];
            for q in (0..3).rev() {
                let mut changed = s.clone();
                if i < 7 {
                    changed.levels[i] = q;
                } else {
                    changed.atmosphere[i - 7] = q;
                }
                changed.identify_profile();
                let img = scene.draw(&changed)?;
                deltas[q as usize] = differences(&prev, &img);
                prev = img;
            }
            let name = LABELS[if i < 7 { i + 2 } else { i + 3 }];
            check_same(name, &baseline, &scene.draw(&s)?)?;
            println!("{label} · {name} · adjacent level pixel changes {deltas:?} · exact return");
            if utc == NOON && matches!(i, 4 | 5 | 8) {
                ensure!(deltas == [0; 3], "{name} should be inactive at noon");
            } else {
                ensure!(
                    !deltas.contains(&0),
                    "{name} has an inactive tier at {label}"
                );
            }
        }
        let mut other = s.clone();
        other.scale = 0.75;
        ensure!(scene.draw(&other)?.len() == 960 * 600 * 3);
        check_same("Scale", &baseline, &scene.draw(&s)?)?;
        other = s.clone();
        other.detail = 60.;
        ensure!(
            scene.draw(&other)? != baseline,
            "Façade cutoff did not change the street view"
        );
        check_same("Façades", &baseline, &scene.draw(&s)?)?;
    }
    if city.city == "edinburgh" {
        check_landmarks(&mut scene)?;
        check_glass(&mut scene)?;
        if std::env::var_os("EDINMAP_CHECK_VIEWS").is_some() {
            check_view_reflections(&mut scene)?;
        }
    }
    println!("All graphics round trips matched byte for byte");
    Ok(())
}

// Change only the dated colour to separate the floodlights from moonlight,
// exposure and street lighting. Repeat with no detailed cells in memory.
fn check_landmarks(scene: &mut Scene<'_>) -> Result<()> {
    let mut s = Settings::default();
    Preset::Ultra.apply(&mut s);
    scene.gpu.sky = daylight::Sky::at(NIGHT);
    for cold in [false, true] {
        if cold {
            scene.tiles.clear();
            scene.gpu.retain(&scene.tiles);
            scene.eye = Vec3::new(2670., 1340., -87.);
            scene.direction = (Vec3::new(2610., 120., -987.) - scene.eye).normalize();
        } else {
            scene.eye = Vec3::new(2815., 114.68, -993.);
            scene.direction = Vec3::new(-1., 0.09, 0.135).normalize();
            scene.load(&s)?;
        }
        let ordinary = scene.draw(&s)?;
        scene.gpu.sky.evening = daylight::Sky::at(1606766400.).evening;
        let event = scene.draw(&s)?;
        let changed = ordinary
            .as_chunks::<3>()
            .0
            .iter()
            .zip(event.as_chunks::<3>().0.iter())
            .filter(|(a, b)| a[0] > a[2] && b[2] > b[0].saturating_add(20))
            .count();
        let view = if cold {
            "Castle skyline"
        } else {
            "Castle gate"
        };
        println!("{view} · {changed} warm to blue pixels");
        ensure!(
            changed > if cold { 10 } else { 1000 },
            "{view} lighting missing"
        );
        let mut off = s.clone();
        off.levels[5] = 0;
        let dark = scene.draw(&off)?;
        scene.gpu.sky = daylight::Sky::at(NIGHT);
        check_same("Lamps off", &dark, &scene.draw(&off)?)?;
        check_same(view, &ordinary, &scene.draw(&s)?)?;
    }
    if scene.gpu.has_flood_atlas {
        scene.eye = Vec3::new(-9538., 28.68, -6830.);
        scene.direction = Vec3::new(1.16_f32.sin(), -0.028, -1.16_f32.cos()).normalize();
        let reflection = scene.draw(&s)?;
        let mut off = s.clone();
        off.levels[1] = 0;
        let dark = scene.draw(&off)?;
        let water = reflection.len() / 5 * 3;
        let changed = differences(&reflection[water..], &dark[water..]);
        println!("Forth Bridge · {changed} water pixels responded");
        ensure!(changed > 1000, "Missing Forth Bridge reflection");
        check_same("Forth reflection", &reflection, &scene.draw(&s)?)?;
    }
    Ok(())
}

// Track the interior of a real pane on High Street. Neither a frame
// difference nor overall brightness can distinguish glass from its wall.
fn check_glass(scene: &mut Scene<'_>) -> Result<()> {
    let mut s = Settings::default();
    Preset::Ultra.apply(&mut s);
    let start = Vec3::new(3320., 85.58, -1126.);
    if scene.city.pilot {
        return Ok(());
    }
    scene.gpu.sky = daylight::Sky::at(crate::interface::UI.opening_time_utc);
    scene.eye = start;
    scene.load(&s)?;
    let glass = Vec3::new(3328.14, 91.94, -1111.46);
    let wall = Vec3::new(3331.4, 91.94, -1112.15);
    let mut off = s.clone();
    off.levels[1] = 0;
    let blue = |rgb: &[u8], size: [u32; 2]| -> i32 {
        let pixels = rgb.as_chunks::<3>().0;
        let [width, height] = size.map(|v| v as usize);
        let centre = (height / 2) * width + width / 2;
        let mut total = 0;
        for row in 0..5 {
            let first = centre + row * width - 2 * width - 2;
            for pixel in &pixels[first..first + 5] {
                total += i32::from(pixel[2]);
            }
        }
        total / 25
    };
    scene.direction = (wall - start).normalize();
    let masonry = blue(&scene.draw(&s)?, scene.frame.size);
    let unlit = blue(&scene.draw(&off)?, scene.frame.size);
    ensure!(
        (masonry - unlit).abs() < 8,
        "A second pane is showing between windows ({masonry} vs {unlit})"
    );
    scene.direction = (glass - start).normalize();
    let disabled = blue(&scene.draw(&off)?, scene.frame.size);
    let baseline = scene.draw(&s)?;
    let mut previous = blue(&baseline, scene.frame.size);
    let mut jump = 0;
    let mut lowest = previous;
    scene.gpu.static_view = false;
    for step in 0..48 {
        // Force each adaptive load tier on the same walk, including recovery.
        let cost = [0, 1, 2, 3, 1, 0][step / 8];
        scene.eye.x += 0.04;
        scene.direction = (glass - scene.eye).normalize();
        scene.gpu.configure_motion(&s, cost, 1. / 60., 0.);
        s.scale = 1. - 0.085 * f32::from(cost);
        let level = blue(&scene.render(&s)?, scene.frame.size);
        lowest = lowest.min(level);
        jump = jump.max((level - previous).abs());
        previous = level;
    }
    println!("Royal Mile · Ultra · 48 frames · blue channel minimum {lowest}, off {disabled}, largest step {jump}/255");
    ensure!(
        lowest > disabled + 18 && jump < 12,
        "Glass lost its reflection during travel"
    );
    scene.gpu.static_view = true;
    scene.eye = start;
    scene.direction = (glass - start).normalize();
    s.scale = 1.;
    check_same("Ultra glass after motion", &baseline, &scene.draw(&s)?)
}

// At peak adaptive load the visible image must match an explicit selection
// of sky reflections, including in districts with no bespoke façades.
fn check_view_reflections(scene: &mut Scene<'_>) -> Result<()> {
    let mut s = Settings::default();
    Preset::Ultra.apply(&mut s);
    scene.gpu.sky = daylight::Sky::at(crate::interface::UI.opening_time_utc);
    scene.gpu.static_view = true;
    s.scale = 0.75;
    s.detail *= 0.6;
    let mut analytic = s.clone();
    analytic.levels = s.active(3);
    analytic.levels[1] = 1;
    let mut off = analytic.clone();
    off.levels[1] = 0;
    let mut responsive = 0;
    for view in &scene.city.views {
        let camera = Camera::at(view);
        scene.eye = camera.eye();
        scene.direction = camera.direction();
        scene.load(&s)?;
        scene.gpu.configure(s.levels);
        scene.gpu.configure_motion(&s, 3, 0.2, 0.);
        let stressed = scene.render(&s)?;
        check_same(&view.label, &stressed, &scene.draw(&analytic)?)?;
        let changed = differences(&stressed, &scene.draw(&off)?);
        println!("{} · {changed} pixels respond to reflections", view.label);
        responsive += usize::from(changed > 0);
    }
    println!(
        "Ultra under load · all {} views matched · {responsive} with visible reflections",
        scene.city.views.len()
    );
    Ok(())
}
