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
        let size = [1280., 800.].map(|n| (n * s.scale) as u32);
        if size != self.frame.size {
            self.frame = Frame::new(&self.gpu.device, size);
        }
        self.gpu.configure(s.active(0));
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
    let gpu = pollster::block_on(Renderer::new(&adapter, city))?;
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
        scene.gpu.paint(streets::raster(city, cam.pos.xz())?);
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
    println!("All graphics round trips matched byte for byte");
    Ok(())
}
