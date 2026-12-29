//! Local map index. Widths describe strokes, while pavements are filled
//! polygons. A pavement point should stay where it was placed on the slab.
use edinmap_travel_api::{StreetSegment, Vec2};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};

type Cell = (i32, i32);
fn cell(p: Vec2) -> Cell {
    ((p.x / 16.).floor() as i32, (p.y / 16.).floor() as i32)
}
// Hosts use decimetre street coordinates. Do not join nearby parallel ways.
fn node(p: Vec2) -> Cell {
    ((p.x * 10.).round() as i32, (p.y * 10.).round() as i32)
}
fn point((x, z): Cell) -> Vec2 {
    Vec2::new(x as f32 / 10., z as f32 / 10.)
}

#[derive(Clone, Copy)]
pub(super) struct Pin {
    pub position: Vec2,
    line: Option<StreetSegment>,
    pub road: bool,
    pub snapped: bool,
}
#[derive(Default)]
pub(super) struct Network {
    strokes: HashMap<Cell, Vec<(StreetSegment, bool)>>,
    links: [HashMap<Cell, Vec<Cell>>; 2],
    pavements: Areas,
    roads: Areas,
}
#[derive(Default)]
struct Areas {
    areas: Vec<Vec<Vec<Vec2>>>,
    coverage: HashMap<Cell, Vec<usize>>,
}

impl Network {
    pub fn street(&mut self, s: StreetSegment, road: bool) {
        if !s.a.is_finite()
            || !s.b.is_finite()
            || !s.width.is_finite()
            || s.width <= 0.
            || s.a == s.b
            || s.a.distance(s.b) > 5000.
        {
            return;
        }
        let (a, b) = (node(s.a), node(s.b));
        if a != b {
            for (from, to) in [(a, b), (b, a)] {
                let next = self.links[road as usize].entry(from).or_default();
                if !next.contains(&to) {
                    next.push(to);
                }
            }
        }
        let steps = (s.a.distance(s.b) / 8.).ceil() as usize;
        let mut previous = None;
        for i in 0..=steps {
            let k = cell(s.a.lerp(s.b, i as f32 / steps as f32));
            if previous != Some(k) {
                self.strokes.entry(k).or_default().push((s, road));
                previous = Some(k);
            }
        }
    }
    pub fn pavement(&mut self, rings: Vec<Vec<Vec2>>) {
        self.pavements.add(rings);
    }
    pub fn carriageway(&mut self, rings: Vec<Vec<Vec2>>) {
        self.roads.add(rings);
    }
}
impl Areas {
    fn add(&mut self, rings: Vec<Vec<Vec2>>) {
        let mut min = Vec2::splat(f32::INFINITY);
        let mut max = -min;
        for &p in rings.iter().flatten() {
            if !p.is_finite() {
                return;
            }
            min = min.min(p);
            max = max.max(p);
        }
        if !min.is_finite() || (max - min).max_element() > 5000. {
            return;
        }
        let (x, z) = cell(min);
        let (u, v) = cell(max);
        for i in x..=u {
            for j in z..=v {
                self.coverage
                    .entry((i, j))
                    .or_default()
                    .push(self.areas.len());
            }
        }
        self.areas.push(rings);
    }
    fn contains(&self, p: Vec2) -> bool {
        let Some(ids) = self.coverage.get(&cell(p)) else {
            return false;
        };
        ids.iter().any(|&i| {
            let mut inside = false;
            // Even-odd fill, including interior holes and implicit closure.
            for ring in &self.areas[i] {
                let Some(&last) = ring.last() else { continue };
                let mut a = last;
                for &b in ring {
                    if (a.y > p.y) != (b.y > p.y)
                        && p.x < a.x + (p.y - a.y) * (b.x - a.x) / (b.y - a.y)
                    {
                        inside = !inside;
                    }
                    a = b;
                }
            }
            inside
        })
    }
    // Intersect a line normal to the road with each even-odd boundary.
    // Merge adjoining road records, but never span a hole or a median.
    fn spans(&self, p: Vec2, normal: Vec2) -> Vec<(f32, f32)> {
        let mut spans = Vec::new();
        let mut crossings = Vec::new();
        let mut ids = Vec::new();
        for offset in [0., -12., 12.] {
            if let Some(group) = self.coverage.get(&cell(p + normal * offset)) {
                ids.extend_from_slice(group);
            }
        }
        ids.sort_unstable();
        ids.dedup();
        for id in ids {
            crossings.clear();
            for ring in &self.areas[id] {
                let Some(last) = ring.last() else { continue };
                let mut a = *last - p;
                for &v in ring {
                    let b = v - p;
                    let (u, w) = (normal.perp_dot(a), normal.perp_dot(b));
                    if (u > 0.) != (w > 0.) {
                        crossings.push(normal.dot(a.lerp(b, u / (u - w))));
                    }
                    a = b;
                }
            }
            crossings.sort_unstable_by(f32::total_cmp);
            spans.extend(crossings.as_chunks::<2>().0.iter().map(|c| (c[0], c[1])));
        }
        spans.sort_unstable_by(|a, b| a.0.total_cmp(&b.0));
        spans
    }
    fn section(&self, p: Vec2, normal: Vec2) -> Option<(f32, f32)> {
        let spans = self.spans(p, normal);
        let mut merged: Option<(f32, f32)> = None;
        for (lo, hi) in spans {
            if let Some((a, b)) = merged {
                if lo <= b + 0.08 {
                    merged = Some((a, b.max(hi)));
                    continue;
                }
                if a <= 0. && b >= 0. {
                    return merged;
                }
            }
            merged = Some((lo, hi));
        }
        merged.filter(|&(a, b)| a <= 0. && b >= 0.)
    }
}
impl Network {
    fn nearest(&self, p: Vec2, road: bool, inside: bool) -> Option<Pin> {
        let (x, z) = cell(p);
        let mut distance = 12.;
        let mut best = None;
        for i in x - 1..=x + 1 {
            for j in z - 1..=z + 1 {
                let Some(lines) = self.strokes.get(&(i, j)) else {
                    continue;
                };
                for &(s, is_road) in lines {
                    if is_road != road {
                        continue;
                    }
                    let d = s.b - s.a;
                    let q = s.a + d * ((p - s.a).dot(d) / d.length_squared()).clamp(0., 1.);
                    let gap = p.distance(q);
                    if gap >= distance || (inside && gap > s.width * 0.5) {
                        continue;
                    }
                    distance = gap;
                    best = Some(Pin {
                        position: q,
                        line: Some(s),
                        road,
                        snapped: true,
                    });
                }
            }
        }
        best
    }
    fn centre(&self, p: Vec2, tangent: Vec2, width: f32, fallback: Vec2) -> Vec2 {
        let n = tangent.perp().normalize_or_zero();
        let Some((mut a, mut b)) = self.roads.section(p, n) else {
            return fallback;
        };
        // Raised islands can be separate footprints inside one road polygon.
        for (lo, hi) in self.pavements.spans(p, n) {
            if hi <= 0. {
                a = a.max(hi);
            } else if lo >= 0. {
                b = b.min(lo);
            }
        }
        let mid = p + n * ((a + b) * 0.5);
        // An intersection can open out into the entire cross street.
        // In that case retain the way alignment inside this carriageway.
        if b - a > (width * 1.8).max(14.) && (a..=b).contains(&n.dot(fallback - p)) {
            return fallback;
        }
        if b - a < 1.4 || b - a > 26. || self.pavements.contains(mid) {
            return fallback;
        }
        mid
    }
    pub fn place(&self, p: Vec2, snap: bool) -> Option<Pin> {
        if !p.is_finite() {
            return None;
        }
        let direct = Pin {
            position: p,
            line: None,
            road: false,
            snapped: snap,
        };
        if !snap {
            return Some(direct);
        }
        let road = self.nearest(p, true, false);
        let path = self.nearest(p, false, false);
        let mapped = self.on_carriageway(p);
        if let Some(mut hit) = road {
            let s = hit.line.unwrap();
            let inside = hit.position.distance(p) <= s.width * 0.5;
            let pavement = self.pavements.contains(p);
            if mapped || (inside && (!pavement || hit.position.distance(p) < 0.75)) {
                if mapped {
                    hit.position = self.centre(p, s.b - s.a, s.width, hit.position);
                }
                return Some(hit);
            }
            if pavement {
                return Some(
                    path.filter(|q| q.position.distance(p) < 0.75)
                        .unwrap_or(direct),
                );
            }
            if path.is_none_or(|q| q.position.distance(p) > hit.position.distance(p)) {
                hit.position = self.centre(hit.position, s.b - s.a, s.width, hit.position);
                return Some(hit);
            }
        }
        if self.pavements.contains(p) && path.is_none_or(|q| q.position.distance(p) > 0.75) {
            return Some(direct);
        }
        path
    }
    pub fn on_carriageway(&self, p: Vec2) -> bool {
        self.roads.contains(p) && !self.pavements.contains(p)
    }
    pub fn on_road(&self, p: Vec2) -> bool {
        self.roads.contains(p)
            || (!self.pavements.contains(p) && self.nearest(p, true, true).is_some())
    }
    pub fn covered(&self, p: Vec2) -> bool {
        self.on_road(p) || self.pavements.contains(p) || self.nearest(p, false, true).is_some()
    }
    pub fn between(&self, start: Pin, end: Pin, points: &mut Vec<Vec2>) {
        let bends = self.bends(start, end);
        let same = start
            .line
            .zip(end.line)
            .is_some_and(|(a, b)| (a.a == b.a && a.b == b.b) || (a.b == b.a && a.a == b.b));
        if !start.road || !end.road || (bends.is_none() && !same) {
            points.extend(bends.into_iter().flatten());
            points.push(end.position);
            return;
        }
        let first = points.len();
        let mut p = start.position;
        for q in bends.into_iter().flatten().chain([end.position]) {
            let tangent = q - p;
            let count = if self.roads.areas.is_empty() {
                1
            } else {
                (tangent.length() / 3.).ceil().max(1.) as usize
            };
            for i in 1..=count {
                let base = p.lerp(q, i as f32 / count as f32);
                let centre = if i == count && q == end.position {
                    q
                } else if let Some(line) = self.nearest(base, true, false).and_then(|v| v.line) {
                    self.centre(base, tangent, line.width, base)
                } else {
                    base
                };
                // Drop redundant samples on straight runs so they cannot
                // force a tight turn radius or artificial corner braking.
                if points.len() > first {
                    let a = points[points.len() - 2];
                    let b = points[points.len() - 1];
                    let d = centre - a;
                    if d.length_squared() > 0.01
                        && (b - a).dot(centre - b) > 0.
                        && (b - a).perp_dot(d).abs() < 0.08 * d.length()
                    {
                        points.pop();
                    }
                }
                if points
                    .last()
                    .is_none_or(|prev| prev.distance(centre) > 0.05)
                {
                    points.push(centre);
                }
            }
            p = q;
        }
    }
    // Follow connected carriageway centrelines even when a chord across
    // the inside of the bend would be covered by a footpath.
    pub fn bends(&self, start: Pin, end: Pin) -> Option<Vec<Vec2>> {
        if start.road != end.road {
            return None;
        }
        let links = &self.links[start.road as usize];
        let (a, b) = (start.line?, end.line?);
        let (p, q) = (start.position, end.position);
        let length = p.distance(q);
        if length > 1500. || length < 2. || (a.a == b.a && a.b == b.b) || (a.b == b.a && a.a == b.b)
        {
            return None;
        }
        let n = length.ceil() as usize;
        if !start.road && (1..n).all(|i| self.covered(p.lerp(q, i as f32 / n as f32))) {
            return None;
        }
        let mut limit = (length * 1.55 + 2.).min(1500.);
        let mut queue = BinaryHeap::new();
        let mut seen = HashMap::new();
        for source in [a.a, a.b] {
            let cost = p.distance(source);
            seen.insert(node(source), (cost, None));
            queue.push(Reverse((cost.to_bits(), node(source))));
        }
        let mut finish = None;
        while let Some(Reverse((bits, k))) = queue.pop() {
            let cost = f32::from_bits(bits);
            let at = point(k);
            if cost > seen[&k].0 || cost + at.distance(q) > limit {
                continue;
            }
            if k == node(b.a) || k == node(b.b) {
                finish = Some(k);
                limit = cost + at.distance(q);
                continue;
            }
            for &next in links.get(&k)? {
                let total = cost + at.distance(point(next));
                if total <= limit && seen.get(&next).is_none_or(|&(old, _)| total < old) {
                    seen.insert(next, (total, Some(k)));
                    queue.push(Reverse((total.to_bits(), next)));
                }
            }
        }
        let mut k = finish?;
        let mut bends = vec![];
        loop {
            let v = point(k);
            if v.distance(p) > 0.25 && v.distance(q) > 0.25 {
                bends.push(v);
            }
            let Some(previous) = seen[&k].1 else { break };
            k = previous;
        }
        bends.reverse();
        Some(bends)
    }
}
