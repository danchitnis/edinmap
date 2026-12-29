//! Bluetooth Fitness Machine Service. Transports own GATT and a timer
//! independent of rendering. Only acknowledged changes advance the queue.
#[derive(Default, Clone, Copy)]
pub struct Sample {
    pub rpm: f32,
    pub watts: Option<f32>,
    pub physical: f32,
}
#[derive(Default)]
pub struct Trainer {
    speed: Option<(f32, f64)>,
    cadence: Option<(f32, f64)>,
    power: Option<(f32, f64)>,
    minimum: Vec<u8>,
    pub profile_kg: Option<f32>,
    power_feature: bool,
    power_range: Option<(u16, u16, u16)>,
    pending: Option<(Vec<u8>, f64, u16)>,
    last: Vec<u8>,
    wanted: Vec<u8>,
    controlled: bool,
    armed: bool,
    next: f64,
    last_frame: f64,
    gear: u16,
    acknowledged_gear: u16,
    pub resistance: Option<i16>,
    pub active: bool,
    pub stopping: bool,
    pub warning: bool,
    pub confirmed: u32,
}
const FLAT: [u8; 7] = [17, 0, 0, 0, 0, 0, 0];
fn word(data: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_le_bytes(data.get(i..i + 2)?.try_into().ok()?))
}
impl Trainer {
    pub fn sample(&self, now: f64) -> Option<Sample> {
        let current = |p: Option<(f32, f64)>| p.filter(|(_, t)| now - *t < 2.5).map(|p| p.0);
        Some(Sample {
            rpm: current(self.cadence)?,
            physical: current(self.speed)?,
            watts: current(self.power),
        })
    }
    pub fn ready(&self) -> bool {
        !self.minimum.is_empty() && !self.stopping && !self.warning
    }
    pub fn erg_ready(&self) -> bool {
        self.power_feature
            && self.power_range.is_some_and(|(min, max, step)| {
                min <= 30 && max >= 100 && (30 - min) % step == 0 && 5 % step == 0
            })
    }
    pub fn packet(&mut self, id: u16, data: &[u8], now: f64) {
        match id {
            // Optional User Data Service weight in units of 5 grams.
            // Read-only: this is separate from the virtual system mass.
            0x2a98 if data.len() == 2 => {
                self.profile_kg = word(data, 0)
                    .map(|w| w as f32 / 200.)
                    .filter(|kg| (35. ..=200.).contains(kg))
            }
            0x2acc => self.power_feature = data.len() >= 8 && data[4] & 8 != 0,
            0x2ad8 => {
                self.power_range = match (word(data, 0), word(data, 2), word(data, 4)) {
                    (Some(lo), Some(hi), Some(step))
                        if data.len() == 6 && hi < 32768 && step > 0 && hi > lo =>
                    {
                        Some((lo, hi, step))
                    }
                    _ => None,
                };
            }
            0x2ad6 => {
                let range = match data {
                    [lo, hi, step] if hi > lo && *step > 0 && *step <= hi - lo => vec![4, *lo],
                    [a, b, _, _, _, _]
                        if word(data, 2) > word(data, 0)
                            && word(data, 2).unwrap() < 32768
                            && word(data, 4).unwrap() > 0
                            && word(data, 4).unwrap()
                                <= word(data, 2).unwrap() - word(data, 0).unwrap() =>
                    {
                        vec![4, *a, *b]
                    }
                    _ => vec![],
                };
                self.minimum = range;
            }
            0x2ad2 => {
                let Some(f) = word(data, 0) else { return };
                let mut i = 2;
                if f & 1 == 0 {
                    let Some(s) = word(data, i) else { return };
                    i += 2;
                    if s != 65535 {
                        self.speed = Some((s as f32 / 360., now));
                    }
                }
                if f & 2 != 0 {
                    i += 2;
                }
                if f & 4 != 0 {
                    let Some(c) = word(data, i) else { return };
                    i += 2;
                    if c < 600 {
                        self.cadence = Some((c as f32 / 2., now));
                    }
                }
                if f & 8 != 0 {
                    i += 2;
                }
                if f & 16 != 0 {
                    i += 3;
                }
                if f & 32 != 0 {
                    self.resistance = word(data, i).map(|w| w as i16);
                    i += 2;
                }
                if f & 64 != 0 {
                    self.power = word(data, i)
                        .filter(|&v| v < 32768)
                        .map(|v| (v as f32, now))
                }
            }
            0x2a63 => {
                if let Some(w) = word(data, 2).filter(|&v| v < 32768) {
                    self.power = Some((w as f32, now))
                }
            }
            // Reset or control permission lost. Discard pending commands
            // instead of writing again without a fresh Start live.
            0x2ada if matches!(data.first(), Some(0xff | 1)) && (self.active || self.stopping) => {
                self.lost()
            }
            0x2ad9 => {
                let Some((cmd, _, _)) = &self.pending else {
                    return;
                };
                if data.len() < 3 || data[0] != 128 || data[1] != cmd[0] {
                    return;
                }
                let (cmd, _, gear) = self.pending.take().unwrap();
                if data[2] != 1 {
                    self.warning = true;
                    self.active = false;
                    self.stopping = self.controlled && cmd[0] != 4;
                    return;
                }
                match cmd[0] {
                    0 => self.controlled = true,
                    4 if !self.active => {
                        self.stopping = false;
                        self.controlled = false;
                        self.armed = false;
                        self.confirmed += 1;
                    }
                    _ => {
                        self.armed = true;
                        self.confirmed += 1;
                        self.next = now + 0.1;
                    }
                }
                self.acknowledged_gear = gear;
                self.last = cmd;
            }
            _ => {}
        }
    }
    pub fn start(&mut self, now: f64) -> bool {
        if !self.ready() || self.sample(now).is_none() || self.active || self.pending.is_some() {
            return false;
        }
        self.active = true;
        self.armed = false;
        self.controlled = false;
        self.last.clear();
        self.gear = 0;
        self.acknowledged_gear = 0;
        self.next = 0.;
        self.wanted = FLAT.to_vec();
        self.last_frame = now;
        self.confirmed = 0;
        true
    }
    pub fn start_erg(&mut self, now: f64) -> bool {
        if !self.erg_ready() || !self.start(now) {
            return false;
        }
        // ERG starts directly in target-power mode after Request Control.
        self.armed = true;
        self.wanted.clear();
        true
    }
    pub fn stop(&mut self) {
        if self.active {
            self.active = false;
            self.stopping =
                self.pending.is_some() || (self.controlled && self.last != self.minimum);
            if !self.stopping {
                self.controlled = false;
            }
        }
    }
    pub fn lost(&mut self) {
        let warning = self.active || self.stopping || self.warning;
        *self = Self {
            warning,
            ..Self::default()
        };
    }
    pub fn demand(&mut self, grade: Option<i16>, gear: u16, now: f64) {
        self.last_frame = now;
        // A frame is a freshness signal only. Compare the latest intent
        // with the acknowledged command, never with an unsent shift.
        self.gear = gear;
        self.wanted.clear();
        if let Some(g) = grade {
            let [a, b] = g.to_le_bytes();
            self.wanted.extend([17, 0, 0, a, b, 40, 51]);
        } else {
            self.wanted.extend(FLAT);
        }
    }
    pub fn minimum_load(&mut self, now: f64) {
        self.last_frame = now;
        self.gear = 0;
        self.wanted.clone_from(&self.minimum);
    }
    pub fn power_target(&mut self, watts: u16, now: f64) {
        self.last_frame = now;
        self.gear = 0;
        self.wanted.clear();
        if self.erg_ready()
            && (30..=100).contains(&watts)
            && watts.is_multiple_of(5)
            && self.sample(now).is_some_and(|s| s.rpm >= 40.)
        {
            self.wanted.push(5);
            self.wanted.extend(watts.to_le_bytes());
        } else {
            self.wanted.extend(&self.minimum);
        }
    }
    pub fn poll(&mut self, now: f64) -> Option<Vec<u8>> {
        if self.active && (self.sample(now).is_none() || now - self.last_frame > 2.5) {
            self.stop();
        }
        if let Some((_, at, _)) = &self.pending {
            if now - at > 3. {
                self.lost();
                self.warning = true;
            }
            return None;
        }
        // Cadence can drop while the previous command is in flight.
        if self.active
            && self.wanted.first() == Some(&5)
            && self.sample(now).is_none_or(|s| s.rpm < 40.)
        {
            self.wanted.clone_from(&self.minimum);
        }
        let cmd = if self.stopping {
            if !self.controlled {
                self.stopping = false;
                return None;
            }
            self.minimum.clone()
        } else if !self.active {
            return None;
        } else if !self.controlled {
            vec![0]
        } else if !self.armed {
            FLAT.to_vec()
        } else {
            if self.wanted.is_empty() || self.wanted == self.last {
                self.acknowledged_gear = self.gear;
                return None;
            }
            if self.wanted != FLAT && self.wanted != self.minimum {
                if self.gear == self.acknowledged_gear && now < self.next {
                    return None;
                }
                if self.wanted.len() == 7
                    && self.last.len() == 7
                    && self.last != FLAT
                    && (word(&self.last, 3)? as i16).abs_diff(word(&self.wanted, 3)? as i16) < 10
                {
                    return None;
                }
            }
            self.wanted.clone()
        };
        self.pending = Some((cmd.clone(), now, self.gear));
        Some(cmd)
    }
}
