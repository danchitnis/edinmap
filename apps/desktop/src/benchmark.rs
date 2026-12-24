// Exercise the real event loop, tile worker, graphics settings and mode switch.
use super::*;
#[derive(Default)]
pub struct Run {
    start: Option<Instant>,
    preset: graphics::Preset,
    pub site: Option<String>,
    walking_frames: usize,
    target: u32,
    duration: f32,
    flight_start: f32,
    below_ms: f32,
    draw_ms: f32,
    delayed: usize,
    inactive: usize,
    focused: usize,
    focused_ms: f32,
    at_minimum: usize,
    streaming_slow: usize,
    peak_tiles: usize,
    scale_changes: usize,
    scale: f32,
    lowest: f32,
    first: Option<Instant>,
    frames: Vec<f32>,
    peak: usize,
    loading: usize,
    last: Option<Instant>,
    pub finished: bool,
    walking: Option<Vec3>,
    flight: Option<Vec3>,
}
impl Run {
    pub fn new(target: u32, duration: u32, preset: &str, site: Option<String>) -> Result<Self> {
        anyhow::ensure!(
            (24..=120).contains(&target) && (20..=90).contains(&duration),
            "Benchmark accepts 24–120 FPS and 20–90 seconds"
        );
        let preset =
            graphics::Preset::parse(preset).context("Use performance, ultra or cinematic")?;
        Ok(Self {
            preset,
            site,
            target,
            duration: duration as f32,
            scale: 1.,
            lowest: 1.,
            ..Default::default()
        })
    }
    pub fn prepare(&self, g: &mut Game) -> Result<()> {
        g.settings = Settings {
            target: self.target,
            overlay: std::env::var_os("EDINMAP_NO_STATS").is_none(),
            ..Default::default()
        };
        self.preset.apply(&mut g.settings);
        if let Some(site) = &self.site {
            let view = g
                .city
                .views
                .iter()
                .find(|v| v.walk && &v.label == site)
                .context("Unknown walking view")?;
            g.camera = Camera::at(view);
            g.settings.visibility_km = 10.;
            g.camera.pitch = 0.;
            g.camera.fly = true;
            g.camera.pos.y += 50.;
        }
        g.window.focus_window();
        g.benchmark = true;
        g.scale = g.settings.scale;
        g.nav.active = false;
        g.menu = true;
        println!(
            "Viewport {}x{} · scale {} · shadows {} · view {} km",
            g.config.width,
            g.config.height,
            g.scale,
            g.settings.levels[2],
            g.settings.visibility_km
        );
        Ok(())
    }
    pub fn tick(&mut self, g: &mut Game) -> Result<bool> {
        if self.finished {
            return Ok(true);
        }
        let now = Instant::now();
        anyhow::ensure!(g.failed.is_empty(), "Tile load failure during benchmark");
        if self.start.is_none() {
            let wait = self.first.get_or_insert(now).elapsed();
            anyhow::ensure!(wait.as_secs() < 60, "Initial tile load timed out");
            if g.pending.is_none() && (g.window.fullscreen().is_none() || wait.as_secs_f32() > 2.) {
                let view = g
                    .city
                    .views
                    .iter()
                    .find(|v| v.walk && self.site.as_ref().is_none_or(|s| s == &v.label))
                    .context("Missing walking route")?;
                let mut start = Camera::at(view);
                if self.site.is_some() {
                    start.pitch = -0.09;
                }
                g.camera.pos = start.pos + Vec3::Y * 50.;
                g.keys.insert(Key::KeyW);
                g.toggle();
                anyhow::ensure!(
                    !g.camera.fly && g.keys.is_empty(),
                    "Landing did not clear input"
                );
                g.camera = start;
                println!(
                    "Loaded in {:.2} s, target {} FPS",
                    wait.as_secs_f32(),
                    self.target
                );
                self.walking = Some(g.camera.pos);
                g.menu = false;
                self.scale = g.scale;
                self.lowest = g.scale;
                self.start = Some(now);
                self.last = Some(now);
            }
            return Ok(false);
        }
        let elapsed = now.duration_since(self.start.unwrap()).as_secs_f32();
        let ms = now
            .duration_since(self.last.replace(now).unwrap())
            .as_secs_f32()
            * 1000.;
        if self.frames.is_empty() {
            println!(
                "Drawable {}x{} · fullscreen {} · display {:?} mHz · profile {:?} · UTC {:.0}",
                g.config.width,
                g.config.height,
                g.window.fullscreen().is_some(),
                g.window
                    .current_monitor()
                    .and_then(|m| m.refresh_rate_millihertz()),
                self.preset,
                g.clock.utc
            );
        }
        self.peak = self.peak.max(g.renderer.memory(&g.frame));
        self.loading += usize::from(g.pending.is_some());
        self.peak_tiles = self.peak_tiles.max(g.tiles.len());
        anyhow::ensure!(self.peak_tiles <= 48, "Streaming budget exceeded");
        if self.scale != g.scale {
            self.scale_changes += 1;
            self.scale = g.scale;
            self.lowest = self.lowest.min(g.scale);
        }
        if g.window.has_focus() {
            self.focused += 1;
            self.focused_ms += ms;
        }
        if ms > 1000. / self.target as f32 {
            self.below_ms += ms;
            let draw_ms = g.last.elapsed().as_secs_f32() * 1000.;
            self.draw_ms += draw_ms;
            self.delayed += usize::from(ms - draw_ms > 1000. / self.target as f32);
            self.inactive += usize::from(!g.window.has_focus());
            self.streaming_slow += usize::from(g.pending.is_some());
            self.at_minimum += usize::from(self.scale <= 0.46);
        }
        self.frames.push(ms);
        g.keys.insert(Key::KeyW);
        if elapsed > self.duration * 0.25 && self.flight.is_none() {
            let distance = g.camera.pos.distance(self.walking.unwrap());
            anyhow::ensure!(distance > 2., "Walk stalled after {distance} m");
            g.toggle();
            anyhow::ensure!(g.camera.fly && g.keys.is_empty(), "Mode transition failed");
            self.walking_frames = self.frames.len();
            self.flight = Some(g.camera.pos);
            self.flight_start = elapsed;
            println!("Walked {distance:.1} m");
        }
        if self.flight.is_some() {
            g.keys.insert(Key::ShiftLeft);
            g.keys.insert(Key::KeyE);
            if elapsed > self.flight_start + 2. {
                g.keys.remove(&Key::KeyE);
            }
        }
        if elapsed < self.duration {
            return Ok(false);
        }
        let d = g.camera.pos.distance(self.flight.unwrap());
        anyhow::ensure!(d > 800., "Flight stalled");
        for (label, set) in [
            ("Walk", &self.frames[..self.walking_frames]),
            ("Flight", &self.frames[self.walking_frames..]),
        ] {
            if !set.is_empty() {
                let mut times = set.to_vec();
                times.sort_by(f32::total_cmp);
                println!(
                    "{label} · {} frames · {:.1} FPS · p95 {:.2} ms · worst {:.2} ms",
                    times.len(),
                    1000. * times.len() as f32 / times.iter().sum::<f32>(),
                    times[95 * times.len() / 100],
                    times.last().unwrap()
                );
            }
        }
        self.frames.sort_by(f32::total_cmp);
        let n = self.frames.len();
        let slow = self
            .frames
            .iter()
            .filter(|&&ms| ms > 1000. / g.settings.target as f32)
            .count();
        println!(
            "{} · flew {d:.0} m · {:.1} FPS · p95 {:.1} ms · worst {:.1} ms",
            g.renderer.gpu,
            n as f32 / elapsed,
            self.frames[95 * n / 100],
            self.frames[n - 1]
        );
        println!(
            "Median {:.2} ms · {:.1}% over budget · effects {:?} · GPU timings {:?}",
            self.frames[n / 2],
            100. * slow as f32 / n as f32,
            g.settings.active(g.effects.level),
            g.renderer.timings.ms
        );
        println!("{slow}/{n} frames over budget ({:.2} s), {} while streaming ({} total streaming frames), {} at minimum scale",
          self.below_ms/1000.,self.streaming_slow,self.loading,self.at_minimum);
        if self.focused > 0 {
            println!(
                "Foreground · {} frames in {:.2} s · {:.1} FPS",
                self.focused,
                self.focused_ms / 1000.,
                self.focused as f32 * 1000. / self.focused_ms
            );
        } else {
            println!("No focused frames. Repeat in the foreground for performance sign-off.");
        }
        println!(
            "Over-budget frames · {:.2} s in draw · {} late before drawing · {} unfocused",
            self.draw_ms / 1000.,
            self.delayed,
            self.inactive
        );
        println!("{} scale changes · lowest {:.2} · final {:.2} · peak {} tiles · peak tracked GPU {} MiB",
          self.scale_changes,self.lowest,self.scale,self.peak_tiles,self.peak>>20);
        self.finished = true;
        Ok(true)
    }
}
