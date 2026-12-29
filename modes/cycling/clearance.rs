//! Check the swept tyre and shoulder clearance before freezing the route.
use crate::{Route, Vec2, BIKE};

impl Route {
    pub(super) fn clear_posts(&mut self, floor: &impl Fn(Vec2, Option<f32>) -> Option<f32>) {
        if !self.snapped() || self.length() < 4. {
            return;
        }
        let clear = |p: Vec2, side: Vec2, last: Option<f32>| {
            let y = floor(p, last)?;
            if last.is_some_and(|a| (a - y).abs() > BIKE.step) {
                return None;
            }
            for offset in [-BIKE.half_width, BIKE.half_width] {
                if (floor(p + side * offset, Some(y))? - y).abs() > BIKE.clearance {
                    return None;
                }
            }
            Some(y)
        };
        let mut gaps = vec![];
        let mut previous = None;
        let mut start = None;
        for i in 0..=(self.length() / 0.2).ceil() as usize {
            let s = (i as f32 * 0.2).min(self.length());
            if let Some(y) = clear(self.at(s), self.forward(s, 0.65).perp(), previous) {
                if let Some(a) = start.take() {
                    if s - a <= 2. {
                        gaps.push((a, s));
                    }
                }
                previous = Some(y);
            } else {
                start.get_or_insert(s);
                previous = None;
            }
        }
        if gaps.is_empty() {
            return;
        }
        // A short smooth deviation must fit on the same continuous surface.
        // Don't skip a missing tile or bypass barriers by disabling collisions.
        for (a, b) in gaps {
            let span = 5_f32.min(a).min(self.length() - b);
            if span < 1.8 {
                continue;
            }
            let lo = self
                .distances
                .partition_point(|s| *s < a - span)
                .saturating_sub(1);
            let hi = self
                .distances
                .partition_point(|s| *s <= b + span)
                .min(self.path.len() - 1);
            let offsets: Vec<_> = (lo..=hi)
                .map(|i| {
                    let s = self.distances[i];
                    let t = ((span - (a - s).max(s - b).max(0.)) / span).clamp(0., 1.);
                    self.forward(s, 0.65).perp() * t * t * (3. - 2. * t)
                })
                .collect();
            'trial: for distance in [0.65, -0.65, 1., -1., 1.4, -1.4, 1.8, -1.8] {
                let mut trial = Vec::new();
                for (i, &offset) in offsets.iter().enumerate() {
                    let p = self.path[lo + i];
                    let q = p + offset * distance;
                    let road = self.network.on_carriageway(p);
                    for j in 1..=6 {
                        let v = p.lerp(q, j as f32 / 6.);
                        if !(if road {
                            self.network.on_carriageway(v)
                        } else {
                            self.network.covered(v)
                        }) {
                            continue 'trial;
                        }
                    }
                    trial.push(q);
                }
                let mut height = None;
                for pair in trial.windows(2) {
                    let edge = pair[1] - pair[0];
                    let n = (edge.length() / 0.15).ceil().max(1.) as usize;
                    for j in 0..=n {
                        height = clear(
                            pair[0] + edge * (j as f32 / n as f32),
                            edge.normalize_or_zero().perp(),
                            height,
                        );
                        if height.is_none() {
                            continue 'trial;
                        }
                    }
                }
                self.path[lo..=hi].copy_from_slice(&trial);
                break;
            }
        }
        for i in 1..self.path.len() {
            self.distances[i] = self.distances[i - 1] + self.path[i].distance(self.path[i - 1]);
        }
        self.update_limits();
    }
}
