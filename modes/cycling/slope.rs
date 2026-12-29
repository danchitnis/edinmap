//! Both the route preview and the rider use half-metre terrain samples.
use crate::Route;
use edinmap_travel_api::Vec2;

// Median of local gradients over the surrounding ten metres. A kerb or an
// isolated bad height affects only a minority of the two-metre intervals.
// A real sustained gradient retains its full magnitude.
pub(super) fn grade(heights: &[Option<f32>]) -> Option<f32> {
    let mut slopes = [0.; 20];
    let mut n = 0;
    let span = 4.min(heights.len().checked_sub(1)?);
    if span == 0 {
        return None;
    }
    for window in heights.windows(span + 1) {
        if window
            .windows(2)
            .all(|p| matches!(p, [Some(a), Some(b)] if (a-b).abs() <= 0.54))
        {
            slopes[n] = (window[span]? - window[0]?) * 2. / span as f32;
            n += 1;
        }
    }
    if n == 0 {
        return None;
    }
    slopes[..n].sort_unstable_by(f32::total_cmp);
    Some((slopes[(n - 1) / 2] + slopes[n / 2]) * 0.5)
}

// One band per percentage point. Missing elevations are grey, never downhill.
pub fn colour(grade: Option<f32>) -> u32 {
    let Some(g) = grade else { return 0xb9c6d0 };
    const BANDS: [u32; 19] = [
        0x16cf64, 0x20d978, 0x23e48a, 0x26e6a5, 0x27dcca, 0x2ccce7, 0x32b7ff, 0x3495ff, 0x659fff,
        0xaaa9e2, 0xffc367, 0xffac38, 0xff9626, 0xff7d22, 0xff6228, 0xff4830, 0xff343b, 0xf21f38,
        0xe61132,
    ];
    BANDS[((g * 100.).round().clamp(-7., 11.) as i32 + 7) as usize]
}

impl Route {
    /// Cache the colours between edits so panning does not resample the city.
    pub fn shade(&mut self, floor: impl Fn(Vec2, Option<f32>) -> Option<f32>) {
        if self.path.len() < 2 || !self.colours.is_empty() {
            return;
        }
        self.clear_posts(&floor);
        let mut last = None;
        let heights: Vec<_> = (0..=(self.length() * 2.).floor() as usize)
            .map(|i| {
                last = floor(self.at(i as f32 * 0.5), last).filter(|v| v.is_finite());
                last
            })
            .collect();
        for &s in &self.distances {
            let i = ((s * 2.).round() as usize).min(heights.len() - 1);
            let mut lo = i.saturating_sub(10);
            let mut hi = (i + 11).min(heights.len());
            if let Some(gap) = heights[lo..i].iter().rposition(Option::is_none) {
                lo += gap + 1;
            }
            if let Some(gap) = heights[i..hi].iter().position(Option::is_none) {
                hi = i + gap;
            }
            self.colours
                .push(colour(heights[i].and_then(|_| grade(&heights[lo..hi]))));
        }
    }
}
