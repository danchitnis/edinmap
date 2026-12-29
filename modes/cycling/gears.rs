//! Port of kickrcore's gears, motion and equivalentGrade (LICENSE-kickrcore).
//! Velocities are m/s and slopes are signed rise/run until FTMS encoding.
use crate::trainer::Sample;
const RINGS: [&[u8]; 3] = [&[40], &[34, 50], &[22, 36, 52]];
// The 1x9 endpoints are known. Intermediate sprockets are editable estimates.
const COGS: [&[u8]; 3] = [
    &[38, 32, 28, 24, 21, 18, 16, 13, 11],
    &[34, 30, 27, 25, 23, 21, 19, 17, 15, 13, 12, 11],
    &[54, 46, 40, 34, 29, 25, 21, 18, 16, 14, 12, 11],
];
fn ratio((f, r): (u8, u8)) -> f32 {
    f as f32 / r as f32
}
fn distance(a: f32, b: f32) -> f32 {
    (a / b).ln().abs()
}
#[derive(Clone, Copy)]
pub struct Environment {
    pub wind: f32,
    pub rolling: f32,
    pub drag: f32,
}
impl Default for Environment {
    fn default() -> Self {
        Self {
            wind: 0.,
            rolling: 0.004,
            drag: 0.51,
        }
    }
}
impl Environment {
    fn force(self, m: f32, v: f32, g: f32) -> f32 {
        let air = v + self.wind;
        m * 9.80665 * (g + self.rolling) / (1. + g * g).sqrt() + self.drag * 0.5 * air * air.abs()
    }
}
fn equivalent(watts: f32, speed: f32, mass: f32) -> Option<i16> {
    let load = |g| Environment::default().force(mass, speed, g) * speed;
    // KICKR CORE 2 simulation range in rise/run.
    let (mut a, mut b) = (-0.10, 0.16);
    if speed <= 0. || watts <= 0. || watts < load(a) || watts > load(b) {
        return None;
    }
    for _ in 0..20 {
        let mid = (a + b) * 0.5;
        if load(mid) < watts {
            a = mid
        } else {
            b = mid
        }
    }
    Some(((a + b) * 5000.).round() as i16)
}
pub struct Gears {
    pub preset: usize,
    pub pair: (u8, u8),
    pub mass: f32,
    pub trainer_kg: Option<f32>,
    pub wheel: f32,
    pub speed: f32,
    pub watts: Option<f32>,
    pub rpm: f32,
    pub coasting: bool,
    pub blocked: bool,
    pub environment: Environment,
    pub required: f32,
    pub usable: usize,
    custom: Option<(Vec<u8>, Vec<u8>)>,
    pub at_minimum: bool,
    selection_grade: f32,
    selection_rpm: f32,
    filtered_speed: f32,
    pub minimum_ratio: f32,
    pub inertia: bool,
    brake: f32,
    shift: i8,
    pub automatic: bool,
    pub erg: bool,
    pub target: u16,
    virtual_pair: (u8, u8),
    preselected: bool,
    settled: bool,
    change_time: f32,
    candidate: Option<(u8, u8)>,
    started: bool,
}
impl Default for Gears {
    fn default() -> Self {
        Self {
            environment: Environment::default(),
            custom: None,
            at_minimum: false,
            selection_grade: 0.,
            selection_rpm: 0.,
            filtered_speed: 0.,
            minimum_ratio: 0.,
            required: 0.,
            usable: 0,
            preset: 2,
            pair: (36, 14),
            mass: 70.,
            trainer_kg: None,
            wheel: 1.515,
            speed: 0.,
            watts: None,
            rpm: 0.,
            coasting: false,
            blocked: false,
            inertia: true,
            brake: 0.,
            shift: 0,
            automatic: false,
            erg: true,
            target: 30,
            virtual_pair: (36, 14),
            preselected: false,
            settled: false,
            change_time: 0.,
            candidate: None,
            started: false,
        }
    }
}
impl Gears {
    pub fn rings(&self) -> &[u8] {
        self.custom.as_ref().map_or(RINGS[self.preset], |d| &d.0)
    }
    pub fn cogs(&self) -> &[u8] {
        self.custom.as_ref().map_or(COGS[self.preset], |d| &d.1)
    }
    pub fn customize(&mut self, mut rings: Vec<u8>, mut cogs: Vec<u8>) -> bool {
        let valid =
            |a: &[u8]| a.iter().all(|v| (9..=60).contains(v)) && a.windows(2).all(|p| p[0] != p[1]);
        rings.sort_unstable();
        cogs.sort_unstable_by(|a, b| b.cmp(a));
        if !(9..=12).contains(&cogs.len())
            || rings.len() != self.preset + 1
            || !valid(&rings)
            || !valid(&cogs)
        {
            return false;
        }
        self.custom = Some((rings, cogs));
        self.minimum_ratio = 0.;
        self.select(self.preset, self.pair.0, self.pair.1);
        true
    }
    fn floor_at(rpm: f32) -> Option<f32> {
        // Crank-equivalent torque at minimum resistance on this setup.
        // This bounds the total load. It is not additional road drag.
        const MIN_TORQUE_NM: f32 = 5.;
        (rpm >= 40.).then_some(MIN_TORQUE_NM * std::f32::consts::TAU * rpm / 60.)
    }
    pub fn floor(&self) -> Option<f32> {
        Self::floor_at(self.rpm)
    }
    pub fn torque(&self) -> f32 {
        if self.rpm > 0. {
            self.required * 60. / (std::f32::consts::TAU * self.rpm)
        } else {
            0.
        }
    }
    pub fn select(&mut self, preset: usize, f: u8, r: u8) {
        if preset == self.preset
            && self.rings().contains(&f)
            && self.cogs().contains(&r)
            && !self.can_select(f, r)
        {
            return;
        }
        if preset != self.preset {
            self.custom = None;
            self.minimum_ratio = 0.;
        }
        self.preselected = self.coasting;
        self.change_time = 0.;
        self.preset = preset.min(2);
        self.pair = (
            if self.rings().contains(&f) {
                f
            } else {
                self.rings()[0]
            },
            if self.cogs().contains(&r) {
                r
            } else {
                self.cogs()[self.cogs().len() / 2]
            },
        );
        self.virtual_pair = self.pair;
    }
    pub fn can_select(&self, f: u8, r: u8) -> bool {
        ratio((f, r)) >= self.minimum_ratio || ratio((f, r)) >= ratio(self.pair)
    }
    pub fn can_downshift(&self) -> bool {
        self.rings().iter().any(|&f| {
            self.cogs()
                .iter()
                .any(|&r| ratio((f, r)) < ratio(self.pair) && self.can_select(f, r))
        })
    }
    pub fn shift(&mut self, d: i8) {
        if self.erg {
            self.target = (self.target as i16 + 5 * d.signum() as i16).clamp(30, 100) as u16;
        } else if !self.automatic {
            self.shift = d.signum();
        }
    }
    pub fn set_erg(&mut self, on: bool) {
        if self.erg == on {
            return;
        }
        self.minimum_ratio = 0.;
        self.at_minimum = false;
        self.selection_rpm = 0.;
        if on {
            self.virtual_pair = self.pair;
        } else {
            let (f, r) = self.virtual_pair;
            self.select(self.preset, f, r);
        }
        self.erg = on;
        self.preselected = false;
        self.settled = false;
        self.change_time = 0.;
        self.shift = 0;
        self.candidate = None;
        self.blocked = false;
    }
    pub fn set_automatic(&mut self, on: bool) {
        self.automatic = on;
        self.selection_rpm = 0.;
        self.candidate = None;
        self.shift = 0;
        self.change_time = 0.;
        self.preselected = false;
        if on {
            self.settled = false;
        }
    }
    pub fn reset(&mut self) {
        self.at_minimum = false;
        self.selection_rpm = 0.;
        self.minimum_ratio = 0.;
        self.candidate = None;
        self.settled = false;
        self.preselected = false;
        self.change_time = 0.;
        self.started = false;
        self.speed = 0.;
        self.brake = 0.;
        self.shift = 0;
        self.watts = None;
        self.rpm = 0.;
        self.required = 0.;
        self.usable = 0;
        self.coasting = false;
        self.blocked = false;
    }
    // ERG is constant power. The displayed drivetrain follows wheel speed
    // and cadence, and never feeds a grade or ratio back to the brake.
    fn advance_erg(&mut self, sample: Sample, live: bool, grade: f32, limit: f32, dt: f32) {
        let rpm = sample.rpm;
        self.required = if rpm >= 40. { self.target as f32 } else { 0. };
        self.watts = if live {
            sample.watts
        } else {
            Some(self.required)
        };
        self.coasting = rpm < 40.;
        self.at_minimum = live && self.floor().is_some_and(|floor| self.required <= floor);
        self.blocked = false;
        self.usable = self.rings().len() * self.cogs().len();
        let watts = if self.coasting {
            0.
        } else {
            self.watts.unwrap_or(self.required)
        };
        // Integrate work against road forces. No physical-cog speed cap.
        self.speed = self
            .roll(self.speed, grade, watts, f32::INFINITY, dt)
            .min(limit);
        if self.coasting {
            self.candidate = None;
            self.change_time = 0.;
            self.selection_rpm = 0.;
            return;
        }
        // Estimate the displayed ratio from a smoothed cadence only. The
        // measured power continues to drive motion without any gear cap.
        let cadence = self.smooth_rpm(rpm, dt);
        let desired = self.speed.max(0.01) * 60. / (cadence * self.wheel);
        let mut best = self.pair;
        for &f in self.rings() {
            for &r in self.cogs() {
                if distance(ratio((f, r)), desired) < distance(ratio(best), desired) {
                    best = (f, r);
                }
            }
        }
        // Hysteresis between adjacent ratios prevents chatter at a boundary.
        if best != self.pair
            && distance(ratio(best), desired) + 0.035 < distance(ratio(self.pair), desired)
        {
            if self.stable(best, dt, 0.8) {
                self.pair = best;
                self.change_time = 0.;
            }
        } else {
            self.candidate = None;
            self.change_time = 0.;
        }
        self.settled = true;
    }
    fn smooth_rpm(&mut self, rpm: f32, dt: f32) -> f32 {
        if self.selection_rpm < 40. || rpm < 40. {
            self.selection_rpm = rpm;
        } else {
            self.selection_rpm += (rpm - self.selection_rpm) * (1. - (-dt / 1.1).exp());
        }
        self.selection_rpm
    }
    fn stable(&mut self, pair: (u8, u8), dt: f32, delay: f32) -> bool {
        if self.candidate != Some(pair) {
            self.change_time = 0.;
            self.candidate = Some(pair);
        }
        self.change_time += dt;
        if (!self.erg || self.settled) && self.change_time < delay {
            return false;
        }
        self.candidate = None;
        self.change_time = 0.;
        true
    }
    fn roll(&self, mut next: f32, grade: f32, power: f32, drive: f32, dt: f32) -> f32 {
        let mut remaining = dt;
        while remaining > 0. {
            let t = remaining.min(0.05);
            let h = self.environment.force(self.mass, next, grade) * t / (2. * self.mass);
            let coast = (next - 2. * h).max(0.);
            next = (((next - h).powi(2) + 2. * power * t / self.mass).sqrt() - h)
                .max(0.)
                .min(drive.max(coast));
            remaining -= t;
        }
        next
    }
    pub fn advance(
        &mut self,
        sample: Sample,
        live: bool,
        grade: f32,
        limit: f32,
        dt: f32,
    ) -> Option<i16> {
        let Sample {
            rpm,
            watts,
            physical,
        } = sample;
        self.rpm = rpm;
        if self.erg {
            self.advance_erg(sample, live, grade, limit, dt);
            return None;
        }
        let m = self.mass;
        let brake_mass = self.trainer_kg.unwrap_or(m);
        let wheel = self.wheel;
        let environment = self.environment;
        let force = |m, v, g| environment.force(m, v, g);
        let floor = self.floor().unwrap_or(0.);
        let drive = |pair| ratio(pair) * wheel * rpm / 60.;
        let load = |pair| {
            let v = drive(pair);
            (v * force(m, v, grade)).max(0.)
        };
        let speed = self.speed;
        let inertia = self.inertia;
        let engagement = |pair| {
            if inertia {
                ((5. - (speed - drive(pair)) * 60. / (ratio(pair) * wheel)) / 3.).clamp(0., 1.)
            } else {
                1.
            }
        };
        // The brake and road model use the live inputs. Only the selector
        // averages grade over distance (10 m decay) and cadence over time.
        if self.selection_rpm < 40. || rpm < 40. {
            self.selection_grade = grade;
            self.filtered_speed = physical;
        } else {
            self.selection_grade +=
                (grade - self.selection_grade) * (1. - (-dt * speed.max(1.) / 10.).exp());
            let alpha = 1. - (-dt / 1.1).exp();
            self.filtered_speed += (physical - self.filtered_speed) * alpha;
        }
        let srpm = self.smooth_rpm(rpm, dt);
        let sg = self.selection_grade;
        let min = Self::floor_at(srpm).unwrap_or(0.);
        let filtered_load = |p| {
            let s = ratio(p) * wheel * srpm / 60.;
            s * force(m, s, sg)
        };
        let possible =
            |w, s| !live || rpm < 40. || s <= 0. || equivalent(w, s, brake_mass).is_some();
        let allowed = |p| load(p) > 0. && load(p) >= floor && possible(load(p), physical);
        let rings = self.rings().to_vec();
        let cogs = self.cogs().to_vec();
        let mid = cogs.len() / 2;
        let center = (cogs[mid] as f32 * cogs[(cogs.len() - 1) / 2] as f32).sqrt();
        let mut options: Vec<_> = rings
            .iter()
            .flat_map(|&f| cogs.iter().map(move |&r| (f, r)))
            .collect();
        options.sort_by(|&a, &b| ratio(a).total_cmp(&ratio(b)));
        let nearest = |list: &[(u8, u8)], target: f32| {
            list.iter()
                .copied()
                .min_by(|&a, &b| distance(ratio(a), target).total_cmp(&distance(ratio(b), target)))
        };
        self.usable = options.iter().copied().filter(|&p| allowed(p)).count();
        let unloaded = rpm == 0. || load(self.pair) == 0.;
        let can_stage = |p| engagement(p) == 0. || (grade < 0. && load(p) < floor);
        let held =
            unloaded || engagement(self.pair) == 0. || (self.preselected && can_stage(self.pair));
        if !held {
            self.preselected = false;
        }
        // Allow preselection when stationary or freewheeling. On a loaded
        // drivetrain, reject ineffective lower gears even via direct selection.
        self.minimum_ratio = if held || rpm < 40. {
            0.
        } else {
            options
                .iter()
                .copied()
                .find(|&p| load(p) >= floor && filtered_load(p) >= min)
                .map_or(f32::INFINITY, ratio)
        };
        // Manual selection is never replaced automatically. For automatic
        // shifts enter an easier ratio 4 W above the floor and leave it only
        // 3 W below. Don't chase a falling load on descents or overrun.
        let filtered_speed = self.filtered_speed;
        let viable = |p| possible(filtered_load(p), filtered_speed);
        let target = if self.automatic
            && rpm >= 40.
            && sg >= -0.001
            && grade >= -0.001
            && !unloaded
            && engagement(self.pair) > 0.
        {
            let current = filtered_load(self.pair);
            let settled = self.settled;
            options
                .iter()
                .copied()
                .find(|&p| {
                    let margin = if settled && ratio(p) < ratio(self.pair) {
                        4.
                    } else if settled && p == self.pair {
                        -3.
                    } else {
                        0.
                    };
                    filtered_load(p) >= min + margin && viable(p) && (p == self.pair || allowed(p))
                })
                .filter(|&p| {
                    p != self.pair
                        && (!settled
                            || ratio(p) < ratio(self.pair)
                            || current < min - 3.
                            || !viable(self.pair))
                })
        } else {
            None
        };
        if let Some(p) = target {
            if self.stable(p, dt, 1.5) {
                self.pair = p;
            }
        } else {
            self.change_time = 0.;
            self.candidate = None;
        }
        self.settled |= rpm >= 40. && !unloaded && (target.is_none() || target == Some(self.pair));
        if self.shift != 0 {
            let mut anchors = Vec::new();
            for &p in &options {
                let score = |f: u8| distance(f as f32, ratio(p) * center);
                if rings.iter().any(|&f| score(f) < score(p.0)) {
                    continue;
                }
                if anchors
                    .last()
                    .is_some_and(|&q: &(u8, u8)| q.0 != p.0 && ratio(p) < ratio(q) * 1.03)
                {
                    continue;
                }
                anchors.push(p);
            }
            let anchor = |p| nearest(&anchors, ratio(p)).unwrap_or(p);
            let current = anchor(self.pair);
            if self.shift < 0 {
                anchors.reverse();
            }
            for &step in &anchors {
                if (ratio(step) - ratio(current)) * self.shift as f32 <= 0. {
                    continue;
                }
                let group: Vec<_> = options
                    .iter()
                    .copied()
                    .filter(|&p| {
                        (allowed(p) && self.can_select(p.0, p.1))
                            || (held && (unloaded || can_stage(p)))
                    })
                    .filter(|&p| nearest(&anchors, ratio(p)) == Some(step))
                    .collect();
                if let Some(p) = nearest(&group, ratio(step)) {
                    self.pair = p;
                    self.preselected = held;
                    break;
                }
            }
            self.shift = 0;
        }
        self.blocked = false;
        self.coasting = rpm == 0.
            || engagement(self.pair) == 0.
            || (self.preselected && can_stage(self.pair))
            || load(self.pair) == 0.;
        let v = drive(self.pair);
        // A live start already has a spinning flywheel. Starting the
        // virtual wheel at rest would send a series of false corrections.
        let speed = if live && !self.started && physical > 0. && rpm >= 40. {
            v.min(limit)
        } else {
            speed
        };
        self.started |= speed > 0. || rpm >= 40.;
        let ease = (m * speed * 0.00006).min(0.1);
        self.brake = if self.inertia && ease > 0. {
            self.brake + (grade - self.brake).clamp(-dt / (ease * 100.), dt / (ease * 100.))
        } else {
            grade
        };
        let demand = if self.coasting {
            0.
        } else if !self.inertia {
            load(self.pair)
        } else {
            (force(m, speed, self.brake) * v * engagement(self.pair)).clamp(0., load(self.pair))
        };
        self.required = demand;
        // Once at minimum, require 2 W of headroom to re-engage simulation.
        self.at_minimum = rpm >= 40. && demand <= floor + if self.at_minimum { 2. } else { 0. };
        self.watts = if live { watts } else { Some(demand) };
        let power = if self.coasting {
            0.
        } else if live {
            // The trainer has already measured the transmitted power. The
            // engagement ramp was applied to the requested load above.
            watts.unwrap_or(0.)
        } else {
            demand
        };
        let next = if self.inertia {
            self.roll(speed, grade, power, v, dt)
        } else {
            v
        };
        // A turn only dissipates kinetic energy. It never changes brake grade.
        self.speed = next.min(limit);
        if !live || rpm < 40. {
            None
        } else {
            let result = equivalent(demand, physical, brake_mass);
            self.blocked = !self.at_minimum && result.is_none();
            result
        }
    }
}
