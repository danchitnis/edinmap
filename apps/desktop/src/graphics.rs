use super::{Game, Settings};
use serde::{Deserialize, Serialize};
#[derive(Debug, Copy, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum Priority {
    #[serde(alias = "Performance")]
    Resolution,
    #[serde(alias = "Quality")]
    Effects,
    #[serde(alias = "Balanced")]
    Automatic,
}
impl Priority {
    pub fn minimum(self, ceiling: f32) -> f32 {
        ceiling.min(0.45)
    }
}
#[derive(Default)]
pub struct Effects {
    pub level: u8,
    pub(crate) facade_loss: f32,
}
impl Effects {
    pub fn step(&mut self, s: &Settings, current: f32, ms: f32) -> f32 {
        if !s.adaptive {
            self.level = 0;
            return s.scale;
        }
        let ratio = ms * s.target as f32 / 1000.;
        let min = s.priority.minimum(s.scale);
        let mut next = current;
        if ratio > 1.09 {
            if self.level < 3 && (s.priority != Priority::Resolution || current <= min) {
                self.level += 1;
            }
            if s.priority != Priority::Effects || self.level == 3 {
                next -= 0.085;
            }
        } else if ratio < 1.025 {
            if self.level > 0 && (s.priority == Priority::Resolution || current >= s.scale) {
                self.level -= 1;
            } else {
                next += 0.035;
            }
        }
        next.clamp(min, s.scale)
    }
    // Frame timings can include shader compilation, slider drags and tile
    // uploads. A stationary comparison always uses the requested values.
    pub fn settle(&mut self, s: &Settings, scale: &mut f32, still: bool) {
        if still || !s.adaptive {
            *self = Self::default();
            *scale = s.scale;
        }
    }
    // The distance band for procedural windows must move continuously too.
    // Otherwise the last load tier removes entire streets in a single frame.
    pub fn fade_facades(&mut self, s: &Settings, dt: f32, idle: f32) {
        if !s.adaptive || idle >= 0.35 {
            self.facade_loss = 0.;
            return;
        }
        let goal = if self.level == 3 {
            1. - recovery(idle)
        } else {
            0.
        };
        let step = dt / 0.14;
        self.facade_loss = goal.clamp(self.facade_loss - step, self.facade_loss + step);
    }
    pub fn distance(&self, s: &Settings) -> f32 {
        s.detail * (1. - 0.4 * self.facade_loss)
    }
}
fn recovery(idle: f32) -> f32 {
    ((idle - 0.19) / 0.16).clamp(0., 1.)
}
#[derive(Default, Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Preset {
    Performance,
    Balanced,
    #[default]
    Ultra,
    Cinematic,
    Custom,
}
impl Preset {
    pub fn hdr(self) -> bool {
        matches!(self, Self::Ultra | Self::Cinematic)
    }
    pub const ALL: [Self; 4] = [
        Self::Performance,
        Self::Balanced,
        Self::Ultra,
        Self::Cinematic,
    ];
    pub fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "performance" | "low" | "medium" => Some(Self::Performance),
            "balanced" => Some(Self::Balanced),
            "high" | "ultra" => Some(Self::Ultra),
            "cinematic" => Some(Self::Cinematic),
            _ => None,
        }
    }
    pub fn apply(self, s: &mut Settings) {
        (s.range, s.detail, s.scale, s.levels) = match self {
            Self::Performance => (650., 160., 0.7, [1, 1, 1, 1, 1, 1, 0]),
            Self::Balanced => (925., 310., 0.82, [2, 1, 1, 2, 1, 2, 1]),
            Self::Ultra => (1250., 500., 1., [2; 7]),
            Self::Cinematic => (1900., 900., 1., [3; 7]),
            Self::Custom => return,
        };
        s.atmosphere = match self {
            Self::Performance => [2, 0],
            Self::Cinematic => [2, 3],
            _ => [2, 2],
        };
        s.profile = self;
        s.adaptive = self != Self::Cinematic;
    }
}
pub fn overlay() -> egui::Frame {
    crate::map_ui::panel().fill(egui::Color32::from_rgba_unmultiplied(6, 16, 28, 194))
}
// Reserve a footer so Save and the size toggle stay reachable even when
// every section is open. Separate IDs preserve the dragged size on restore.
pub fn settings_window(
    ctx: &egui::Context,
    mut expanded: bool,
    contents: impl FnOnce(&mut egui::Ui),
) -> (bool, bool) {
    let screen = ctx.screen_rect();
    let room = (screen.size() - egui::vec2(52., 84.)).max(egui::vec2(150., 90.));
    let mut save = false;
    let window = egui::Window::new("Settings")
        .id(egui::Id::new(("settings_window", expanded)))
        .frame(overlay().inner_margin(10.))
        .collapsible(false)
        .max_size(room);
    let window = if expanded {
        window
            .fixed_size(room.min(egui::vec2(680., room.y)))
            .anchor(egui::Align2::CENTER_CENTER, [0., 0.])
    } else {
        let height = (room.y - 62.).max(90.);
        window
            .resizable(true)
            .min_size([room.x.min(280.), height.min(154.)])
            .default_size([room.x.min(332.), height.min(532.)])
            .default_pos([16., 78.])
    };
    window.show(ctx, |ui| {
        let height = (ui.available_height()
            - ui.spacing().interact_size.y
            - 2. * ui.spacing().item_spacing.y
            - 8.)
            .max(35.);
        egui::ScrollArea::vertical()
            .max_height(height)
            .auto_shrink([false, false])
            .show(ui, contents);
        ui.separator();
        ui.horizontal(|ui| {
            save = ui.button("Save and return").clicked();
            if ui
                .button(if expanded { "Restore" } else { "Expand" })
                .clicked()
            {
                expanded = !expanded;
            }
        });
    });
    (expanded, save)
}

pub const LABELS: [&str; 12] = [
    "Scale",
    "Detail m",
    "Materials",
    "Reflections",
    "Shadows",
    "Foliage",
    "Stars",
    "Lamps",
    "Indirect",
    "Façades m",
    "Haze",
    "Glow",
];
impl Settings {
    pub fn active(&self, cost: u8) -> [u8; 7] {
        let mut v = self.levels;
        for (i, q) in v.iter_mut().enumerate() {
            if self.adaptive && cost > 0 {
                // Keep the sky term on glass while dropping the expensive
                // screen-space rays. Only the user can switch glass off.
                let floor = u8::from(*q > 0 && i != 6);
                *q = q
                    .saturating_sub(cost.saturating_sub(u8::from(!matches!(i, 1 | 6))))
                    .max(floor);
            }
        }
        v
    }
    // Between levels one and two, the fractional part is confidence in
    // screen-space rays. Recover before the 350 ms stationary comparison.
    pub fn reflection_level(&self, active: u8, previous: f32, dt: f32, idle: f32) -> f32 {
        let goal = f32::from(active);
        if !self.adaptive || self.levels[1] < 2 || previous < 1. || idle >= 0.35 {
            return goal;
        }
        let step = dt / 0.14;
        goal.max(1. + recovery(idle))
            .clamp(previous.min(2.) - step, previous + step)
            .max(1.)
    }
    // Presets are templates. Editing a slider never changes the frame-rate
    // policy, and returning to a template restores its name.
    pub fn identify_profile(&mut self) {
        self.profile = Preset::ALL
            .into_iter()
            .find(|p| {
                let mut template = Settings::default();
                p.apply(&mut template);
                self.range == template.range
                    && self.detail == template.detail
                    && self.scale == template.scale
                    && self.levels == template.levels
                    && self.atmosphere == template.atmosphere
                    && (*p != Preset::Cinematic || !self.adaptive)
            })
            .unwrap_or(Preset::Custom);
    }
    pub fn migrate(&mut self) {
        // Older saves only enforced the Cinematic lock while its name matched.
        if self.profile == Preset::Cinematic {
            self.adaptive = false;
        }
        self.target = self.target.clamp(24, 120);
        self.eye_height = self.eye_height.clamp(0.8, 2.5);
        self.walk_speed = self.walk_speed.clamp(0.5, 8.);
        self.vibration_strength = self.vibration_strength.min(100);
        self.scale = self.scale.clamp(0.5, 1.);
        self.visibility_km = self.visibility_km.clamp(2., 30.);
        self.range = self.range.clamp(400., 2000.);
        self.detail = self.detail.clamp(60., 1000.);
        for q in self.levels.iter_mut().chain(&mut self.atmosphere) {
            *q = (*q).min(3);
        }
        for (i, b) in [
            (1, self.reflections.take()),
            (2, self.shadows.take()),
            (6, self.contact.take()),
        ] {
            if b == Some(false) {
                self.levels[i] = 0;
            }
        }
        self.identify_profile();
    }
    fn graphics_slider(
        &mut self,
        ui: &mut egui::Ui,
        index: usize,
        actual: String,
    ) -> egui::Response {
        let response = match index {
            0 => ui.add(
                egui::Slider::new(&mut self.scale, 0.5..=1.)
                    .text(actual)
                    .fixed_decimals(2),
            ),
            1 => ui.add(
                egui::Slider::new(&mut self.range, 400.0..=2000.)
                    .text(actual)
                    .fixed_decimals(0),
            ),
            9 => ui.add(
                egui::Slider::new(&mut self.detail, 60.0..=1000.)
                    .text(actual)
                    .fixed_decimals(0),
            ),
            10 | 11 => {
                ui.add(egui::Slider::new(&mut self.atmosphere[index - 10], 0..=3).text(actual))
            }
            i => ui.add(egui::Slider::new(&mut self.levels[i - 2], 0..=3).text(actual)),
        };
        if response.changed() {
            self.identify_profile();
        }
        response
    }
}
impl Game {
    pub fn slider(&mut self, ui: &mut egui::Ui, index: usize) {
        let effective = self.settings.active(self.effects.level);
        let s = &mut self.settings;
        let label = LABELS[index];
        let actual = match index {
            1 if self.nav.active && self.nav.orbit.distance > 6500. => format!("{label} → 400"),
            1 if self.pending.is_some() => format!("{label} …"),
            2..=8 if effective[index - 2] != s.levels[index - 2] => {
                format!("{label} → {}", effective[index - 2])
            }
            9 if self.effects.distance(s) != s.detail => {
                format!("{label} → {:.0}", self.effects.distance(s))
            }
            _ => label.to_string(),
        };
        let response = s.graphics_slider(ui, index, actual);
        if response.changed() {
            self.effects = Effects::default();
            self.scale = s.scale;
        }
        let hint = match index {
            1 => "Full-detail tile radius · up to 48 tiles · 400 m on the regional map",
            2 => "Surface grain on nearby materials",
            3 => "Off · sky and highlights · screen-space · fine screen-space",
            6 => "Visible stars after dark",
            7 => "Street lamps · higher levels filter shadows and distant lights",
            9 => "Façade distance when walking or flying",
            11 => "Glow around visible lights after dark",
            _ => return,
        };
        response.on_hover_text(hint);
    }
    pub fn visibility_control(&mut self, ui: &mut egui::Ui) {
        ui.add(
            egui::Slider::new(&mut self.settings.visibility_km, 2.0..=30.)
                .text("Visibility")
                .suffix(" km"),
        );
    }
    pub fn graphics_controls(&mut self, ui: &mut egui::Ui) {
        ui.spacing_mut().slider_width = (ui.available_width() - 170.).clamp(74., 360.);
        self.visibility_control(ui);
        ui.horizontal(|ui| {
            egui::ComboBox::from_id_salt("profile")
                .selected_text(format!("{:?}", self.settings.profile))
                .show_ui(ui, |ui| {
                    for p in Preset::ALL {
                        if ui
                            .selectable_label(self.settings.profile == p, format!("{p:?}"))
                            .clicked()
                        {
                            p.apply(&mut self.settings);
                            self.scale = self.settings.scale;
                            self.effects = Effects::default();
                        }
                    }
                });
            ui.checkbox(&mut self.settings.overlay, "Stats · F3");
        });
        let s = &mut self.settings;
        let mut choice = if s.adaptive { Some(s.priority) } else { None };
        let options = [
            (Some(Priority::Automatic), "Automatic"),
            (Some(Priority::Resolution), "Resolution first"),
            (Some(Priority::Effects), "Effects first"),
            (None, "Fixed quality"),
        ];
        ui.horizontal(|ui| {
            egui::ComboBox::from_id_salt("fallback")
                .selected_text(options.iter().find(|a| a.0 == choice).unwrap().1)
                .show_ui(ui, |ui| {
                    for (p, label) in options {
                        if ui.selectable_value(&mut choice, p, label).clicked() {
                            if let Some(p) = choice {
                                s.priority = p;
                            }
                            s.adaptive = choice.is_some();
                            s.identify_profile();
                            self.scale = s.scale;
                            self.effects = Effects::default();
                        }
                    }
                });
            ui.small(format!("{} Hz · {:.0}%", s.target, self.scale * 100.));
        });
        for i in 0..LABELS.len() {
            self.slider(ui, i);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn settings_footer_can_expand_and_restore_with_overflow() {
        for size in [egui::vec2(1180., 760.), egui::vec2(400., 320.)] {
            let ctx = egui::Context::default();
            let screen = egui::Rect::from_min_size(egui::Pos2::ZERO, size);
            let mut expanded = false;
            let mut normal = egui::Vec2::ZERO;
            for want in [false, true, false] {
                assert_eq!(expanded, want);
                let mut render = |events| {
                    ctx.run(
                        egui::RawInput {
                            screen_rect: Some(screen),
                            events,
                            ..Default::default()
                        },
                        |ctx| {
                            let (next, saved) = settings_window(ctx, expanded, |ui| {
                                for _ in 0..60 {
                                    ui.label("More settings");
                                }
                            });
                            assert!(!saved);
                            expanded = next;
                        },
                    )
                };
                for _ in 0..3 {
                    render(vec![]);
                }
                let shapes = render(vec![]).shapes;
                let rect = ctx
                    .memory(|m| m.area_rect(egui::Id::new(("settings_window", want))))
                    .unwrap();
                assert!(screen.expand(1.).contains_rect(rect), "{screen:?} {rect:?}");
                if want {
                    assert!(
                        rect.height() > normal.y && rect.width() >= normal.x,
                        "{rect:?} {normal:?}"
                    );
                } else if normal == egui::Vec2::ZERO {
                    normal = rect.size();
                } else {
                    assert_eq!(normal, rect.size());
                }
                let button = |label: &str| {
                    shapes
                        .iter()
                        .find_map(|s| match &s.shape {
                            egui::Shape::Text(t) if t.galley.text() == label => {
                                let bounds = t.visual_bounding_rect();
                                assert!(s.clip_rect.contains_rect(bounds));
                                Some(bounds.center())
                            }
                            _ => None,
                        })
                        .expect("footer button not drawn")
                };
                button("Save and return");
                let pos = button(if want { "Restore" } else { "Expand" });
                for pressed in [true, false] {
                    render(vec![
                        egui::Event::PointerMoved(pos),
                        egui::Event::PointerButton {
                            pos,
                            button: egui::PointerButton::Primary,
                            pressed,
                            modifiers: Default::default(),
                        },
                    ]);
                }
            }
        }
    }

    #[test]
    fn adaptive_load_preserves_glass_and_explicit_off() {
        let mut s = Settings::default();
        for tier in 0..=3 {
            s.levels[1] = tier;
            for cost in 0..=3 {
                assert_eq!(
                    s.active(cost)[1],
                    tier.saturating_sub(cost).max(tier.min(1))
                );
            }
        }
    }
    #[test]
    fn ultra_blends_screen_rays_and_respects_the_slider() {
        let mut s = Settings::default();
        let dt = 1. / 120.;
        let mut last = 2.;
        for i in 0..90 {
            let idle = ((i as f32 - 40.) * dt).max(0.);
            let level = s.reflection_level(if idle < 0.35 { 1 } else { 2 }, last, dt, idle);
            assert!((1. ..=2.).contains(&level) && (level - last).abs() < 0.07);
            if i == 35 {
                assert_eq!(level, 1.);
            }
            last = level;
        }
        assert_eq!(last, 2.);
        s.levels[1] = 0;
        assert_eq!(s.reflection_level(0, last, dt, 0.), 0.);
    }
    #[test]
    fn facade_distance_is_continuous_through_heavy_load_and_recovery() {
        let s = Settings::default();
        let mut e = Effects {
            level: 3,
            facade_loss: 0.,
        };
        let mut previous = s.detail;
        for frame in 0..60 {
            e.fade_facades(&s, 1. / 60., ((frame as f32 - 20.) / 60.).max(0.));
            let current = e.distance(&s);
            assert!((current - previous).abs() < 0.05 * s.detail);
            if frame == 18 {
                assert_eq!(current, 0.6 * s.detail);
            }
            previous = current;
        }
        assert_eq!(previous, s.detail);
    }
    #[test]
    fn policy_order_and_recovery() {
        for priority in [Priority::Resolution, Priority::Effects, Priority::Automatic] {
            let mut s = Settings {
                priority,
                ..Default::default()
            };
            let mut e = Effects::default();
            let mut scale = e.step(&s, 1., 50.);
            assert_eq!(scale < 1., priority != Priority::Effects);
            assert_eq!(e.level > 0, priority != Priority::Resolution);
            for _ in 0..20 {
                scale = e.step(&s, scale, 60.);
            }
            assert_eq!((scale, e.level), (0.45, 3));
            for _ in 0..40 {
                scale = e.step(&s, scale, 3.);
            }
            assert_eq!((scale, e.level), (1., 0));
            s.adaptive = false;
            assert_eq!(e.step(&s, 0.6, 88.), 1.);
        }
    }
    #[test]
    fn migration() {
        let mut s: Settings =
            serde_json::from_str(r#"{"priority":"Balanced","reflections":false,"walk_speed":4.5}"#)
                .unwrap();
        s.migrate();
        assert_eq!(s.profile, Preset::Custom);
        assert_eq!(s.levels[1], 0);
        for preset in Preset::ALL {
            preset.apply(&mut s);
            assert_eq!(s.walk_speed, 4.5);
        }
    }

    // Drive the same egui slider as the floating HUD and the settings panel.
    fn drag_to_end(s: &mut Settings, index: usize, high: bool) {
        let ctx = egui::Context::default();
        let mut pos = egui::Pos2::ZERO;
        let mut changed = false;
        for action in [None, Some(true), Some(false)] {
            let mut input = egui::RawInput::default();
            if let Some(pressed) = action {
                input.events.push(egui::Event::PointerMoved(pos));
                input.events.push(egui::Event::PointerButton {
                    pos,
                    pressed,
                    button: egui::PointerButton::Primary,
                    modifiers: Default::default(),
                });
            }
            let _ = ctx.run(input, |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| {
                    let result = s.graphics_slider(ui, index, LABELS[index].into());
                    pos = result.rect.left_center()
                        + egui::vec2(
                            if high {
                                ui.spacing().slider_width - 2.
                            } else {
                                2.
                            },
                            0.,
                        );
                    changed |= result.changed();
                });
            });
        }
        assert!(changed, "slider {} ignored pointer", LABELS[index]);
    }
    #[test]
    fn cinematic_detail_edit_keeps_full_quality_under_load() {
        let mut s = Settings {
            target: 120,
            ..Default::default()
        };
        Preset::Cinematic.apply(&mut s);
        drag_to_end(&mut s, 1, true);
        assert_eq!(s.range, 2000.);
        assert_eq!(s.profile, Preset::Custom);
        assert!(!s.adaptive);
        let mut e = Effects::default();
        for _ in 0..5 {
            assert_eq!(e.step(&s, 1., 16.67), 1.);
            assert_eq!(s.active(e.level), [3; 7]);
            assert_eq!(e.distance(&s), 900.);
        }
        let mut saved: Settings = serde_json::from_slice(&serde_json::to_vec(&s).unwrap()).unwrap();
        saved.migrate();
        assert!(s == saved);
    }
    #[test]
    fn cinematic_reflection_slider_restores_every_value() {
        let mut s = Settings::default();
        Preset::Cinematic.apply(&mut s);
        let original = s.clone();
        drag_to_end(&mut s, 3, false);
        assert_eq!(s.levels[1], 0);
        assert!(!s.adaptive);
        drag_to_end(&mut s, 3, true);
        assert!(s == original);
    }
    #[test]
    fn parked_camera_restores_requested_scale_and_levels() {
        for preset in Preset::ALL {
            let mut s = Settings::default();
            preset.apply(&mut s);
            let mut e = Effects {
                level: 3,
                facade_loss: 1.,
            };
            let mut scale = 0.45;
            e.settle(&s, &mut scale, true);
            assert_eq!(scale, s.scale);
            assert_eq!(s.active(e.level), s.levels);
            assert_eq!(e.distance(&s), s.detail);
            let original = s.clone();
            for level in 0..=3 {
                s.levels[1] = level;
                s.identify_profile();
                let mut expected = original.levels;
                expected[1] = level;
                assert_eq!(s.active(0), expected);
                assert_eq!(s.adaptive, original.adaptive);
            }
            s.levels = original.levels;
            s.identify_profile();
            assert!(s == original);
        }
    }
    #[test]
    fn legacy_cinematic_and_explicit_adaptation_survive_edits() {
        let mut s = Settings::default();
        Preset::Cinematic.apply(&mut s);
        s.adaptive = true; // old file whose lock was implicit
        s.migrate();
        assert!(!s.adaptive);
        s.adaptive = true;
        s.priority = Priority::Effects;
        s.identify_profile();
        assert_eq!(s.profile, Preset::Custom);
        let mut restored: Settings =
            serde_json::from_slice(&serde_json::to_vec(&s).unwrap()).unwrap();
        restored.migrate();
        assert!(s == restored);
        assert!(s.adaptive);
    }
}
