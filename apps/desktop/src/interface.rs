// Astro renders these same groups. Keep host-specific input and painting native.
use serde::Deserialize;
use std::sync::LazyLock;

#[derive(Deserialize)]
pub struct Control {
    pub id: String,
    pub icon: String,
    pub label: String,
}
#[derive(Deserialize)]
pub struct Search {
    pub placeholder: String,
    pub limit: usize,
    pub near: f32,
    pub far: f32,
}
#[derive(Deserialize)]
pub struct Flight {
    pub speed: f32,
    pub fast: f32,
    pub turn: f32,
    pub height: f32,
    pub pitch: f32,
    pub ceiling: f32,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Interface {
    pub opening_time_utc: f64,
    pub inset: f32,
    pub button: f32,
    pub gap: f32,
    pub dock_bottom: f32,
    pub zoom: f32,
    pub label_ranks: Vec<(f32, u8)>,
    pub search: Search,
    pub flight: Flight,
    pub walk_hint: String,
    pub flight_hint: String,
    pub directions: [String; 8],
    pub tools: Vec<Control>,
    pub rail: Vec<Control>,
    pub dock: Vec<Control>,
    pub layers: Vec<Control>,
}
pub static UI: LazyLock<Interface> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../shared/interface.json")).expect("shared controls")
});

#[derive(Deserialize)]
pub struct Glyph {
    pub lines: Vec<Vec<[f32; 2]>>,
    #[serde(default)]
    pub circles: Vec<[f32; 3]>,
}
pub static ICONS: LazyLock<std::collections::HashMap<String, Glyph>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../shared/icons.json")).expect("shared glyphs")
});

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn controls_have_artwork() {
        for control in UI.tools.iter().chain(&UI.rail).chain(&UI.dock) {
            assert!(
                matches!(control.icon.as_str(), "north" | "perspective" | "survey")
                    || ICONS.contains_key(&control.icon),
                "{}",
                control.id
            );
        }
        for key in ["brand", "camera", "search"] {
            assert!(ICONS.contains_key(key));
        }
    }
}
