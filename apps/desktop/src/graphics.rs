// Preference governs the degradation order, independently of the quality ceiling.
use super::Settings;
#[derive(Debug, Copy, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub enum Priority {
    Quality,
    Balanced,
    Performance,
}
impl Priority {
    pub fn minimum(self, ceiling: f32) -> f32 {
        if self == Self::Quality {
            ceiling.min(0.85)
        } else {
            0.45
        }
    }
}
#[derive(Default)]
pub struct Effects {
    pub level: u8,
}
impl Effects {
    pub fn step(&mut self, s: &Settings, current: f32, ms: f32) -> f32 {
        if !s.adaptive {
            self.level = 0;
            return s.scale;
        }
        let ratio = ms * s.target as f32 / 1000.;
        let (threshold, stride) = match s.priority {
            Priority::Quality => (1.28, 0.035),
            Priority::Balanced => (1.12, 0.08),
            Priority::Performance => (1.06, 0.12),
        };
        let mut next = current;
        if ratio > threshold {
            if self.level < 3 {
                self.level += 1;
            } else {
                next -= stride;
            }
            if s.priority == Priority::Performance && self.level < 3 {
                next -= stride;
            }
        } else if ratio < 1.045 {
            if current < s.scale {
                next += 0.025;
            } else {
                self.level = self.level.saturating_sub(1);
            }
        }
        next.clamp(s.priority.minimum(s.scale), s.scale)
    }
    pub fn distance(&self, s: &Settings) -> f32 {
        if self.level < 3 {
            s.detail
        } else {
            (s.detail * 0.55).max(100.).min(s.detail)
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn presets_preserve_player_preferences() {
        for preset in Preset::ALL {
            let mut s = Settings {
                target: 45,
                visibility_km: 19.,
                priority: Priority::Quality,
                ..Default::default()
            };
            preset.apply(&mut s);
            assert_eq!(
                (s.target, s.priority, s.visibility_km),
                (45, Priority::Quality, 19.)
            );
            assert_eq!(
                s.reflections && s.contact && s.shadows,
                preset != Preset::Low
            );
            assert_eq!(
                s.scale,
                match preset {
                    Preset::Low => 0.65,
                    Preset::Medium => 0.85,
                    _ => 1.,
                }
            );
        }
    }
    #[test]
    fn policy_order_and_recovery() {
        for priority in [Priority::Balanced, Priority::Quality, Priority::Performance] {
            let mut s = Settings {
                priority,
                ..Default::default()
            };
            let mut e = Effects::default();
            let mut scale = e.step(&s, 1., 30.);
            assert_eq!(e.level, 1);
            assert_eq!(scale < 1., priority == Priority::Performance);
            assert_eq!(e.distance(&s), s.detail);
            for _ in 0..24 {
                scale = e.step(&s, scale, 36.);
            }
            assert_eq!(scale, priority.minimum(s.scale));
            assert!(e.distance(&s) >= 100.);
            for _ in 0..40 {
                scale = e.step(&s, scale, 10.);
            }
            assert_eq!((scale, e.level), (1., 0));
            s.adaptive = false;
            assert_eq!(e.step(&s, 0.55, 80.), 1.);
            assert_eq!(s.visibility_km, 12.);
        }
    }
}

#[derive(Default, Debug, Clone, Copy, PartialEq, Eq)]
pub enum Preset {
    Low,
    Medium,
    #[default]
    High,
    Ultra,
}
impl Preset {
    pub const ALL: [Self; 4] = [Self::Low, Self::Medium, Self::High, Self::Ultra];
    pub fn label(self) -> &'static str {
        match self {
            Self::Low => "Low",
            Self::Medium => "Medium",
            Self::High => "High",
            Self::Ultra => "Ultra",
        }
    }
    pub fn apply(self, s: &mut Settings) {
        (s.range, s.detail, s.scale) = match self {
            Self::Low => (500., 80., 0.65),
            Self::Medium => (850., 300., 0.85),
            Self::High => (1250., 500., 1.),
            Self::Ultra => (1900., 900., 1.),
        };
        s.shadows = self != Self::Low;
        s.reflections = s.shadows;
        s.contact = s.shadows;
    }
}
