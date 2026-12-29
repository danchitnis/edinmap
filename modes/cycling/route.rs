use super::network::{Network, Pin};
use edinmap_travel_api::{StreetSegment, Vec2};

enum Undo {
    Add,
    Remove(usize, Pin),
    Move(usize, Pin),
}

#[derive(Default)]
pub struct Route {
    pub(super) network: Network,
    pins: Vec<Pin>,
    history: Vec<Undo>,
    dragging: Option<(usize, Pin)>,
    pub freehand: bool,
    pub path: Vec<Vec2>,
    pub unmapped: Vec<bool>,
    reversal: bool,
    pub colours: Vec<u32>,
    pub(super) distances: Vec<f32>,
    limits: Vec<f32>,
}
impl Route {
    pub fn street(&mut self, s: StreetSegment) {
        self.network.street(s, true);
    }
    pub fn pathway(&mut self, s: StreetSegment) {
        self.network.street(s, false);
    }
    pub fn carriageway(&mut self, rings: Vec<Vec<Vec2>>) {
        self.network.carriageway(rings);
    }
    pub fn pavement(&mut self, rings: Vec<Vec<Vec2>>) {
        self.network.pavement(rings);
    }
    pub fn pins(&self) -> impl ExactSizeIterator<Item = Vec2> + '_ {
        self.pins.iter().map(|p| p.position)
    }
    pub fn clear(&mut self) {
        self.dragging = None;
        self.pins.clear();
        self.history.clear();
        self.rebuild();
    }
    pub fn add(&mut self, p: Vec2) -> bool {
        let Some(pin) = self.network.place(p, !self.freehand) else {
            return false;
        };
        if self.dragging.is_some()
            || self
                .pins
                .last()
                .is_some_and(|a| a.position.distance(pin.position) < 1.)
        {
            return false;
        }
        self.history.push(Undo::Add);
        self.pins.push(pin);
        self.rebuild();
        true
    }
    pub fn begin_drag(&mut self, i: usize) -> bool {
        if i >= self.pins.len() || self.dragging.is_some() {
            return false;
        }
        self.dragging = Some((i, self.pins[i]));
        true
    }
    pub fn dragged(&self) -> Option<usize> {
        self.dragging.map(|(i, _)| i)
    }
    pub fn drag_to(&mut self, p: Vec2) -> bool {
        let Some((i, _)) = self.dragging else {
            return false;
        };
        let Some(pin) = self.network.place(p, !self.freehand) else {
            return false;
        };
        if self
            .pins
            .iter()
            .enumerate()
            .any(|(j, q)| i.abs_diff(j) == 1 && q.position.distance(pin.position) < 1.)
        {
            return false;
        }
        if self.pins[i].position != pin.position {
            self.pins[i] = pin;
            self.rebuild();
        }
        true
    }
    pub fn end_drag(&mut self, commit: bool) {
        if let Some((i, old)) = self.dragging.take() {
            if !commit {
                self.pins[i] = old;
                self.rebuild();
            } else if old.position != self.pins[i].position {
                self.history.push(Undo::Move(i, old));
            }
        }
    }
    pub fn remove(&mut self, i: usize) {
        if self.dragging.is_none() && i < self.pins.len() {
            self.history.push(Undo::Remove(i, self.pins.remove(i)));
            self.rebuild();
        }
    }
    pub fn can_undo(&self) -> bool {
        !self.history.is_empty() && self.dragging.is_none()
    }
    pub fn undo(&mut self) {
        if !self.can_undo() {
            return;
        }
        match self.history.pop().unwrap() {
            Undo::Add => {
                self.pins.pop();
            }
            Undo::Remove(i, p) => self.pins.insert(i, p),
            Undo::Move(i, p) => self.pins[i] = p,
        }
        self.rebuild();
    }
    pub(super) fn snapped(&self) -> bool {
        self.pins.iter().all(|p| p.snapped)
    }
    pub fn valid(&self) -> bool {
        self.length() > 1. && !self.reversal
    }
    pub fn length(&self) -> f32 {
        self.distances.last().copied().unwrap_or_default()
    }
    fn push(&mut self, p: Vec2) {
        let last = self.path.last().copied().unwrap_or(p);
        let length = last.distance(p);
        if length < 0.01 && !self.path.is_empty() {
            return;
        }
        let n = (length / 0.55).ceil().max(1.) as usize;
        let start = self.length();
        for i in 1..=n {
            let t = i as f32 / n as f32;
            let q = last.lerp(p, t);
            self.path.push(q);
            self.unmapped.push(!self.network.covered(q));
            self.distances.push(start + t * length);
        }
    }
    fn rebuild(&mut self) {
        self.path.clear();
        self.distances.clear();
        self.colours.clear();
        self.unmapped.clear();
        self.reversal = false;
        self.limits.clear();
        if self.pins.len() < 2 {
            return;
        }
        let mut points = vec![self.pins[0].position];
        for pair in self.pins.windows(2) {
            self.network.between(pair[0], pair[1], &mut points);
        }
        self.push(points[0]);
        for i in 1..points.len() - 1 {
            let p = points[i];
            let a = points[i - 1] - p;
            let b = points[i + 1] - p;
            let mut radius = (a.length().min(b.length()) * 0.43).min(10.);
            let road_corner = self.network.on_carriageway(p)
                && self.network.on_carriageway(p + a * 0.5)
                && self.network.on_carriageway(p + b * 0.5);
            // Trim the two tangents together. Reduce the radius until the
            // entire quadratic fits the mapped road, path or pavement.
            loop {
                let u = p + a.normalize_or_zero() * radius;
                let v = p + b.normalize_or_zero() * radius;
                let curve = |t: f32| u.lerp(p, t).lerp(p.lerp(v, t), t);
                let n = (radius * 4.).ceil().max(4.) as usize;
                if radius <= 0.4
                    || !self.network.covered(p)
                    || (0..=n).all(|j| {
                        let c = curve(j as f32 / n as f32);
                        if road_corner {
                            self.network.on_carriageway(c)
                        } else {
                            self.network.covered(c)
                        }
                    })
                {
                    for j in 0..=n {
                        self.push(curve(j as f32 / n as f32))
                    }
                    if a.normalize_or_zero().dot(b.normalize_or_zero()) > 0.998 || radius < 0.01 {
                        self.reversal = true;
                    }
                    break;
                }
                radius *= 0.72;
            }
        }
        self.push(*points.last().unwrap());
        self.update_limits();
    }
    pub(super) fn update_limits(&mut self) {
        if self.path.len() < 2 {
            return;
        }
        // v² = lateral acceleration / curvature. Propagate the speed
        // constraint backwards for a comfortable 2 m/s² approach.
        self.limits = self
            .distances
            .iter()
            .map(|&s| {
                let k = self.curvature(s).abs();
                (3.0 / k.max(0.001)).sqrt().max(1.4)
            })
            .collect();
        for i in (1..self.path.len()).rev() {
            let limit =
                (self.limits[i].powi(2) + 4. * (self.distances[i] - self.distances[i - 1])).sqrt();
            self.limits[i - 1] = self.limits[i - 1].min(limit);
        }
    }
    fn interval(&self, s: f32) -> (usize, f32) {
        let j = self
            .distances
            .partition_point(|&d| d < s)
            .clamp(1, self.path.len() - 1);
        (
            j,
            ((s - self.distances[j - 1]) / (self.distances[j] - self.distances[j - 1]))
                .clamp(0., 1.),
        )
    }
    pub fn at(&self, s: f32) -> Vec2 {
        let (j, t) = self.interval(s);
        self.path[j - 1].lerp(self.path[j], t)
    }
    pub fn limit(&self, s: f32) -> f32 {
        let (j, t) = self.interval(s);
        self.limits[j - 1] * (1. - t) + self.limits[j] * t
    }
    pub fn forward(&self, s: f32, r: f32) -> Vec2 {
        (self.at(s + r) - self.at(s - r)).normalize_or_zero()
    }
    pub fn curvature(&self, s: f32) -> f32 {
        let a = self.forward(s - 0.7, 0.8);
        let b = self.forward(s + 0.7, 0.8);
        a.perp_dot(b).atan2(a.dot(b)) / 1.4
    }
}
