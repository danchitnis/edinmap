use anyhow::{ensure, Context, Result};
use flate2::read::GzDecoder;
use glam::Vec2;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
};

#[derive(Deserialize)]
pub struct Grid {
    pub west: f32,
    pub north: f32,
    pub cols: i32,
    pub rows: i32,
    pub span: usize,
}
impl Grid {
    pub fn tile(&self, p: Vec2) -> Option<i32> {
        let loc = ((p - Vec2::new(self.west, self.north)) / self.span as f32)
            .floor()
            .as_ivec2();
        ((0..self.cols).contains(&loc.x) && (0..self.rows).contains(&loc.y))
            .then_some(loc.y * self.cols + loc.x)
    }
    pub fn origin(&self, id: i32) -> Vec2 {
        Vec2::new(self.west, self.north)
            + Vec2::new((id % self.cols) as f32, (id / self.cols) as f32) * self.span as f32
    }
}
#[derive(Deserialize)]
struct Entry {
    hash: String,
    buildings: usize,
    streets: usize,
    facades: Vec<i64>,
}
#[derive(Deserialize)]
pub struct Portal {
    x: f32,
    z: f32,
    cos: f32,
    sin: f32,
    span: f32,
    width: f32,
    carriage: f32,
    curb: f32,
    length: f32,
    low: f32,
    rise: f32,
    high: f32,
    grade: f32,
}
impl Portal {
    fn local(&self, p: Vec2) -> Vec2 {
        let d = p - Vec2::new(self.x, self.z);
        Vec2::new(
            d.x * self.cos + d.y * self.sin,
            d.y * self.cos - d.x * self.sin,
        )
    }
    fn floor(&self, p: Vec2, last: Option<f32>) -> Option<f32> {
        let q = self.local(p);
        if q.x.abs() > self.length || q.y.abs() > self.span {
            return None;
        }
        let top = self.high + q.y * self.grade;
        if q.x.abs() < self.width && last.is_none_or(|v| (v - top).abs() < 0.8) {
            Some(top + if q.x.abs() > self.carriage { 0.1 } else { 0. })
        } else if q.y.abs() < self.span - 0.22 {
            Some(self.low + q.x * self.rise + if q.y.abs() > self.curb { 0.1 } else { 0. })
        } else {
            None
        }
    }
}
#[derive(Deserialize)]
struct Deck {
    half: f32,
    road: f32,
    points: Vec<[f32; 3]>,
}
#[derive(Deserialize)]
pub struct View {
    pub label: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    pub pos: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    #[serde(default)]
    pub walk: bool,
}
#[derive(Deserialize)]
pub struct City {
    #[serde(default, rename = "publicLayers")]
    pub public_layers: HashMap<String, String>,
    #[serde(skip)]
    pub library: Option<crate::public_layers::Library>,
    pub name: String,
    pub views: Vec<View>,
    sources: String,
    water: String,
    pub horizon: Option<String>,
    kit: Option<String>,
    #[serde(skip)]
    pub models: Vec<Vec<u8>>,
    #[serde(skip)]
    pub atlas: Option<crate::atlas::Atlas>,
    #[serde(rename = "surveyMap")]
    survey_hash: Option<String>,
    #[serde(skip)]
    pub survey: Option<crate::survey::Survey>,
    pub navigation: Option<crate::atlas::Index>,
    #[serde(skip)]
    pub rails: Vec<Vec<u8>>,
    #[serde(rename = "streetPlan")]
    pub street_plan: Option<String>,
    #[serde(skip)]
    pub plan: Vec<Vec<u8>>,
    #[serde(skip)]
    coast: Vec<u8>,
    credits: String,
    pub city: String,
    format: u32,
    pub revision: String,
    pub pilot: bool,
    pub grid: Grid,
    pub extension: f32,
    #[serde(default)]
    obstacles: Vec<[f32; 3]>,
    #[serde(default)]
    clearances: Vec<Vec<f32>>,
    portals: Vec<Portal>,
    decks: Vec<Deck>,
    bridges: String,
    tiles: HashMap<i32, Entry>,
    #[serde(skip)]
    pub root: PathBuf,
}
pub(crate) fn unpack(path: &Path, hash: &str) -> Result<Vec<u8>> {
    let bytes = fs::read(path).with_context(|| {
        format!(
            "Missing {}. Extract all parts from the matching release.",
            path.display()
        )
    })?;
    ensure!(
        format!("{:x}", Sha256::digest(&bytes)) == hash,
        "Damaged file {}. Re-extract the matching release.",
        path.display()
    );
    let mut out = vec![];
    GzDecoder::new(bytes.as_slice())
        .take(128 << 20)
        .read_to_end(&mut out)?;
    ensure!(out.len() < 128 << 20, "Tile exceeds size limit");
    Ok(out)
}
fn valid_item(row: &[f32; 8], n: usize) -> bool {
    row[0] >= 0.
        && row[0].fract() == 0.
        && (row[0] as usize) < n
        && row.iter().all(|x| x.is_finite() && x.abs() < 50000.)
        && row[5..].iter().all(|&v| v > 0. && v < 100.)
}
pub(crate) fn decode_models(data: &[u8]) -> Result<Vec<Vec<u8>>> {
    ensure!(data.len() < 8 << 20, "Oversized model library");
    let mut input = data
        .strip_prefix(b"KIT1")
        .context("Invalid model library")?;
    let mut out = Vec::new();
    while !input.is_empty() {
        let mut size = [0; 4];
        input.read_exact(&mut size)?;
        let len = u32::from_le_bytes(size) as usize;
        ensure!(
            len > 0 && len.is_multiple_of(72) && out.len() < 64,
            "Invalid model size"
        );
        let (model, rest) = input.split_at_checked(len).context("Truncated model")?;
        ensure!(
            model.as_chunks::<24>().0.iter().all(|v| [0, 4, 8, 16, 20]
                .iter()
                .all(|&i| f32::from_le_bytes(v[i..i + 4].try_into().unwrap()).is_finite())),
            "Invalid model coordinates"
        );
        out.push(model.to_vec());
        input = rest;
    }
    ensure!(!out.is_empty(), "No district models");
    Ok(out)
}
impl City {
    pub fn open(path: &Path) -> Result<Self> {
        let bytes = fs::read(path.join("city.json")).with_context(|| format!(
            "Extract the manual city download into {} or pass its directory as the first argument.", path.display()
        ))?;
        let mut c: Self = serde_json::from_slice(&bytes)
            .context("Invalid city manifest. Use the matching data release.")?;
        c.root = path.to_owned();
        c.open_public()?;
        let g = &c.grid;
        ensure!(
            c.format == 1
                && g.span > 0
                && g.span <= 1024
                && (1..=1000).contains(&g.cols)
                && (1..=1000).contains(&g.rows),
            "Unsupported city format. Check the source release."
        );
        ensure!(
            c.tiles.keys().all(|id| (0..g.rows * g.cols).contains(id))
                && (c.pilot || c.tiles.len() == (g.rows * g.cols) as usize),
            "Incomplete city index"
        );
        ensure!(
            !c.views.is_empty()
                && c.views.iter().all(|v| v.pos.iter().all(|x| x.is_finite())
                    && v.pitch.abs() < 1.56
                    && v.yaw.is_finite()),
            "Invalid city viewpoints"
        );
        for (file, hash) in [("credits.txt", &c.credits), ("sources.json", &c.sources)] {
            let bytes = fs::read(path.join(file)).with_context(|| format!("Missing {file}"))?;
            ensure!(
                &format!("{:x}", Sha256::digest(bytes)) == hash,
                "Damaged {file}"
            );
        }
        ensure!(
            (0.0..=10000.).contains(&c.extension),
            "Invalid northern extent"
        );
        c.coast = unpack(&path.join("water.dat"), &c.water)?;
        let width = g.span * g.cols as usize / 4;
        let rows = (g.span * g.rows as usize + c.extension as usize) / 4;
        ensure!(
            width > 0 && rows > 0 && c.coast.len() == width * rows,
            "Wrong water grid"
        );
        if let Some(hash) = &c.survey_hash {
            c.survey = Some(crate::survey::Survey::load(&c, hash)?);
        }
        if let Some(hash) = &c.kit {
            let bytes = unpack(&path.join("kit.bin"), hash)?;
            c.models = decode_models(&bytes)?;
        }
        c.plan = c.read_plan()?;
        if let Some(nav) = &c.navigation {
            c.atlas = Some(nav.load(&c.root, &c)?);
            c.rails = c.read_chunks("rails.bin", b"RLY1", &nav.rails)?;
        }
        Ok(c)
    }
    pub fn water_at(&self, p: Vec2) -> u8 {
        let width = self.grid.span * self.grid.cols as usize / 4;
        let col = ((p.x - self.grid.west) / 4.) as usize;
        let row = ((p.y - self.grid.north + self.extension) / 4.) as usize;
        self.coast[row.min(self.coast.len() / width - 1) * width + col.min(width - 1)]
    }
    pub fn has(&self, id: i32) -> bool {
        self.tiles.contains_key(&id)
    }
    pub fn read_chunks(&self, file: &str, magic: &[u8], hash: &str) -> Result<Vec<Vec<u8>>> {
        let path = self.root.join(file);
        ensure!(
            std::fs::metadata(&path)?.len() <= 256 << 20,
            "Oversized {file}"
        );
        let data = std::fs::read(path)?;
        ensure!(
            format!("{:x}", Sha256::digest(&data)) == hash,
            "Damaged {file}"
        );
        let mut input = data.strip_prefix(magic).context("Invalid layer header")?;
        let mut cells = vec![];
        for _ in 0..self.grid.cols * self.grid.rows {
            let mut size = [0; 4];
            input.read_exact(&mut size)?;
            let (chunk, rest) = input
                .split_at_checked(u32::from_le_bytes(size) as usize)
                .context("Incomplete layer")?;
            cells.push(chunk.to_vec());
            input = rest;
        }
        ensure!(input.is_empty(), "Trailing layer data");
        Ok(cells)
    }
    pub fn bridges(&self) -> Result<Vec<u8>> {
        let data = unpack(&self.root.join("bridges.bin"), &self.bridges)?;
        ensure!(data.len() % 72 == 0, "Invalid bridges");
        Ok(data)
    }
    pub fn load(&self, id: i32) -> Result<Tile> {
        let entry = self.tiles.get(&id).context("Missing cell")?;
        let bytes = unpack(&self.root.join(format!("{id}.tile")), &entry.hash)?;
        ensure!(
            bytes.starts_with(b"EDM1") && bytes.len() >= 8,
            "Invalid tile"
        );
        let meta = 8 + u32::from_le_bytes(bytes[4..8].try_into()?) as usize;
        let width = self.grid.span * 2;
        let n = width * width;
        let end = meta + n * 4 + n / 4;
        ensure!(
            end <= bytes.len() && (bytes.len() - end).is_multiple_of(72),
            "Invalid cell length"
        );
        let mut collision: Collision = serde_json::from_slice(&bytes[8..meta])?;
        ensure!(
            collision.instances.len() <= 500_000
                && collision
                    .instances
                    .iter()
                    .all(|v| valid_item(v, self.models.len())),
            "Invalid district objects in {id}"
        );
        ensure!(
            collision
                .district_obstacles
                .iter()
                .all(|c| c[2] > 0. && c[2] < 20. && c.iter().all(|x| x.is_finite())),
            "Invalid obstacle in {id}"
        );
        if let Some(street) = &mut collision.street {
            street.prepare()?;
        }
        collision.circles.append(&mut collision.district_obstacles);
        let mut height = Vec::with_capacity(n);
        let mut h = 0u16;
        for (i, chunk) in bytes[meta..meta + n * 2]
            .as_chunks::<2>()
            .0
            .iter()
            .enumerate()
        {
            if i % width == 0 {
                h = 0;
            }
            h = h.wrapping_add(u16::from_le_bytes([chunk[0], chunk[1]]));
            height.push(height_cm(h));
        }
        let mut texture = Vec::with_capacity(n * 4);
        let land = &bytes[meta + n * 4..end];
        for (i, c) in bytes[meta + n * 2..meta + n * 4]
            .as_chunks::<2>()
            .0
            .iter()
            .enumerate()
        {
            let v = u16::from_le_bytes([c[0], c[1]]);
            texture.extend_from_slice(&[
                ((v >> 11) * 255 / 31) as u8,
                (((v >> 5) & 63) * 255 / 63) as u8,
                ((v & 31) * 255 / 31) as u8,
                if land[i / width / 2 * (width / 2) + (i % width) / 2] & 7 == 1 {
                    255
                } else {
                    0
                },
            ]);
        }
        if let Some(s) = &collision.street {
            s.mask(&mut texture, self.grid.origin(id), width);
        }
        let mut vertices = bytes[end..].to_vec();
        if self.city == "edinburgh" && !vertices.is_empty() {
            crate::glazing::prepare(
                bytemuck::try_cast_slice_mut(&mut vertices)
                    .map_err(|_| anyhow::anyhow!("Misaligned geometry in cell {id}"))?,
                &collision.buildings,
            );
        }
        if let Some(chunk) = self.rails.get(id as usize).filter(|v| !v.is_empty()) {
            let added = GzDecoder::new(chunk.as_slice())
                .take(64 << 20)
                .read_to_end(&mut vertices)?;
            ensure!(
                added < 64 << 20 && added.is_multiple_of(72),
                "Invalid railway geometry in cell {id}"
            );
        }
        Ok(Tile {
            origin: self.grid.origin(id),
            width,
            height,
            texture,
            land: bytes[meta + n * 4..end].to_vec(),
            vertices,
            collision,
        })
    }
    pub fn verify(&self) -> Result<()> {
        self.verify_plan()?;
        self.verify_public()?;
        if let Some(nav) = &self.navigation {
            println!(
                "{} railway sections, {} segments, {} labels",
                nav.sections, nav.segments, nav.labels
            );
        }
        self.bridges()?;
        self.visit_horizon(|_, _, _| {})?;
        let mut totals = [0; 3];
        let mut windows = crate::glazing::Audit::default();
        for (&id, e) in &self.tiles {
            let tile = self.load(id)?;
            ensure!(
                tile.vertices
                    .as_chunks::<24>()
                    .0
                    .iter()
                    .all(|v| [0, 4, 8, 16, 20]
                        .iter()
                        .all(|&i| f32::from_le_bytes(v[i..i + 4].try_into().unwrap()).is_finite())),
                "Invalid vertex in {id}"
            );
            if self.city == "edinburgh" {
                windows.add(
                    if tile.vertices.is_empty() {
                        &[]
                    } else {
                        bytemuck::cast_slice(&tile.vertices)
                    },
                    &tile.collision.instances,
                    id,
                )?;
            }
            totals[0] += e.buildings;
            totals[1] += e.streets;
            totals[2] += e.facades.len();
        }
        if self.city == "edinburgh" {
            windows.report(&self.models)?;
        }
        println!(
            "{} tiles, {} buildings, {} street features, {} enhanced building IDs across cells",
            self.tiles.len(),
            totals[0],
            totals[1],
            totals[2]
        );
        Ok(())
    }
    pub fn cutouts(&self) -> Vec<[f32; 4]> {
        self.portals
            .iter()
            .flat_map(|p| {
                [
                    [p.x, p.z, p.cos, p.sin],
                    [p.length, p.span, p.high, p.grade],
                ]
            })
            .collect()
    }
    // Unlike walking, measuring a surface ignores posts and other obstacles.
    pub fn street_height(&self, loaded: &HashMap<i32, Tile>, p: Vec2, lower: bool) -> Option<f32> {
        for portal in &self.portals {
            if let Some(h) = portal.floor(p, lower.then_some(portal.low)) {
                return Some(h);
            }
        }
        if !lower {
            for d in &self.decks {
                for pair in d.points.windows(2) {
                    let [x, y, z] = pair[0];
                    let [u, h, v] = pair[1];
                    let q = Vec2::new(u - x, v - z);
                    let delta = p - Vec2::new(x, z);
                    let t = delta.dot(q) / q.length_squared();
                    let offset = (delta - q * t).length();
                    if (0.0..=1.).contains(&t) && offset <= d.half {
                        return Some(y + t * (h - y) + if offset > d.road { 0.12 } else { 0. });
                    }
                }
            }
        }
        loaded
            .get(&self.grid.tile(p)?)?
            .collision
            .street
            .as_ref()?
            .height(p)
    }
    // Prefer the modelled top at the tyre's level, then the existing land raster.
    pub fn road_cover(&self, loaded: &HashMap<i32, Tile>, p: Vec2, height: f32) -> u8 {
        let Some(tile) = self.grid.tile(p).and_then(|id| loaded.get(&id)) else {
            return 3;
        };
        if let Some((y, kind)) = tile.collision.street.as_ref().and_then(|s| s.surface(p)) {
            if (y - height).abs() > 0.5 {
                return 3;
            }
            return if matches!(kind, 1 | 5) { 3 } else { 4 };
        }
        let q = (p - tile.origin).floor().as_uvec2();
        tile.land
            .get(q.y as usize * self.grid.span + q.x as usize)
            .map_or(3, |v| v & 7)
    }
    pub fn floor(&self, loaded: &HashMap<i32, Tile>, p: Vec2, last: Option<f32>) -> Option<f32> {
        self.floor_with_clearance(loaded, p, last, 0.)
    }
    pub fn floor_with_clearance(
        &self,
        loaded: &HashMap<i32, Tile>,
        p: Vec2,
        last: Option<f32>,
        headroom: f32,
    ) -> Option<f32> {
        let y = self.support(loaded, p, last, headroom)?;
        if loaded.values().any(|tile| {
            tile.collision
                .street
                .as_ref()
                .is_some_and(|s| s.blocked(p, y))
        }) {
            return None;
        }
        Some(y)
    }
    fn support(
        &self,
        loaded: &HashMap<i32, Tile>,
        p: Vec2,
        last: Option<f32>,
        headroom: f32,
    ) -> Option<f32> {
        for portal in &self.portals {
            if let Some(h) = portal.floor(p, last) {
                return Some(h);
            }
        }
        for d in &self.decks {
            let a = d.points.first()?;
            let b = d.points.last()?;
            if p.x < a[0].min(b[0]) - d.half
                || p.x > a[0].max(b[0]) + d.half
                || p.y < a[2].min(b[2]) - d.half
                || p.y > a[2].max(b[2]) + d.half
            {
                continue;
            }
            for (i, pair) in d.points.windows(2).enumerate() {
                let [x, y, z] = pair[0];
                let [u, h, v] = pair[1];
                let delta = Vec2::new(u - x, v - z);
                let diff = p - Vec2::new(x, z);
                let t = diff.dot(delta) / delta.length_squared();
                // The f32 samples of a straight deck are not exactly collinear.
                // Join adjacent segments when a wheel projects beyond one
                // and before the next. Keep the two abutments square.
                let t = if t > 1. && i + 2 < d.points.len() {
                    let [nx, _, nz] = d.points[i + 2];
                    if (p - Vec2::new(u, v)).dot(Vec2::new(nx - u, nz - v)) >= 0. {
                        continue;
                    }
                    1.
                } else if (0.0..=1.).contains(&t) {
                    t
                } else {
                    continue;
                };
                let dist = (diff - t * delta).length();
                let level = y + (h - y) * t + if dist > d.road { 0.12 } else { 0. };
                if dist <= d.half && last.is_none_or(|l| (l - level).abs() < 0.8) {
                    return Some(level);
                }
            }
        }
        let water = self.water_at(p);
        if water >= 208 {
            return None;
        }
        if p.y < self.grid.north
            && p.y >= self.grid.north - self.extension
            && p.x >= self.grid.west
            && p.x < self.grid.west + (self.grid.cols as usize * self.grid.span) as f32
            && water < 64
        {
            return Some(f32::from(water));
        }
        let id = self.grid.tile(p)?;
        let tile = loaded.get(&id)?;
        let h = tile.height_at(p);
        let top = tile
            .collision
            .street
            .as_ref()
            .and_then(|s| s.height(p))
            .unwrap_or(h);
        let q = (p - tile.origin).floor().as_uvec2();
        let mut blocked = tile.land[q.y as usize * self.grid.span + q.x as usize] & 7 == 2;
        blocked |= self
            .obstacles
            .iter()
            .any(|&[x, z, r]| (p * 10.).distance(Vec2::new(x, z)) < r);
        let mut best_route = None;
        let mut best_dist = f32::INFINITY;
        let mut highest_deck = None;
        let mut inside = false;
        let mut passage = false;
        for t in loaded.values() {
            let rel = p - t.origin;
            let span = self.grid.span as f32;
            if rel.min_element() < -90. || rel.max_element() > span + 90. {
                continue;
            }
            let c = &t.collision;
            for (j, path) in c.routes.iter().enumerate() {
                for (i, points) in path.windows(2).enumerate() {
                    let [x, z, a, r] = points[0];
                    let [u, v, b, s] = points[1];
                    let (dist, k) = project(p, x, z, u, v);
                    let clearance = self
                        .clearances
                        .get(j)
                        .and_then(|v| v.get(i))
                        .copied()
                        .unwrap_or(1.25);
                    if dist <= (r + (s - r) * k - 0.2).min(clearance) && dist < best_dist {
                        best_dist = dist;
                        best_route = Some(a + k * (b - a));
                    }
                }
            }
            for e in &c.decks {
                if let [x, z, u, v, a, b, w, ..] = e.as_slice() {
                    let (dist, k) = project(p * 10., *x, *z, *u, *v);
                    let y = (a + k * (b - a)) / 10.;
                    if dist <= *w && y > h + 0.1 && last.is_none_or(|l| (l - y).abs() < 0.8) {
                        highest_deck = Some(highest_deck.unwrap_or(f32::NEG_INFINITY).max(y));
                    }
                }
            }
            let dm = p * 10.;
            blocked |= c
                .circles
                .iter()
                .any(|&[x, z, r]| dm.distance_squared(Vec2::new(x, z)) < r * r);
            for (index, rings) in c.buildings.iter().enumerate() {
                if rings.iter().fold(false, |a, r| a ^ contains(r, dm)) {
                    if let Some(openings) = c.openings.get(&index) {
                        blocked |= !openings.iter().any(|(r, ceiling)| {
                            contains(r, dm) && *ceiling >= (top + headroom) * 10.
                        });
                    } else {
                        inside = true;
                    }
                }
            }
            let near =
                |e: &Vec<f32>, r: f32| e.len() >= 4 && project(dm, e[0], e[1], e[2], e[3]).0 < r;
            passage |= c.passages.iter().any(|e| near(e, 13.));
            for e in &c.walls {
                if !near(e, 3.5) {
                    continue;
                }
                if let [x, z, u, v, a, b, width, ..] = e.as_slice() {
                    if *width == 0. {
                        let (_, t) = project(dm, *x, *z, *u, *v);
                        let height = (a + t * (b - a)) / 10.;
                        if last.is_some_and(|y| (height - y).abs() < 0.8) {
                            return None;
                        }
                        if height >= top + headroom.max(1.9) {
                            continue;
                        }
                    }
                }
                blocked = true;
            }
        }
        best_route
            .or(highest_deck)
            .or_else(|| (!blocked && (!inside || passage)).then_some(top))
    }
}
fn project(p: Vec2, x: f32, z: f32, u: f32, v: f32) -> (f32, f32) {
    let d = Vec2::new(u - x, v - z);
    let q = p - Vec2::new(x, z);
    let t = (q.dot(d) / d.length_squared().max(0.00001)).clamp(0., 1.);
    ((q - t * d).length(), t)
}
fn contains(r: &[f32], p: Vec2) -> bool {
    if r.len() < 6 || !r.len().is_multiple_of(2) {
        return false;
    }
    let mut last = &r[r.len() - 2..];
    let mut hit = false;
    for cur in r.as_chunks::<2>().0 {
        if (cur[1] > p.y) != (last[1] > p.y)
            && p.x < (last[0] - cur[0]) * (p.y - cur[1]) / (last[1] - cur[1]) + cur[0]
        {
            hit = !hit
        }
        last = cur;
    }
    hit
}
#[derive(Deserialize)]
struct Collision {
    #[serde(default, rename = "streetModel")]
    street: Option<crate::street_model::StreetModel>,
    #[serde(default)]
    instances: Vec<[f32; 8]>,
    #[serde(default, rename = "districtObstacles")]
    district_obstacles: Vec<[f32; 3]>,
    #[serde(default)]
    circles: Vec<[f32; 3]>,
    #[serde(default)]
    openings: HashMap<usize, Vec<(Vec<f32>, f32)>>,
    buildings: Vec<Vec<Vec<f32>>>,
    walls: Vec<Vec<f32>>,
    passages: Vec<Vec<f32>>,
    decks: Vec<Vec<f32>>,
    routes: Vec<Vec<[f32; 4]>>,
}
// Row deltas wrap at 65536 cm. Only -10000..=55535 cm are valid.
// Signed i16 would turn the Pentland summits into deep pits.
pub(crate) fn height_cm(raw: u16) -> i32 {
    if raw > 55535 {
        i32::from(raw) - 65536
    } else {
        i32::from(raw)
    }
}
pub struct Tile {
    pub origin: Vec2,
    pub width: usize,
    height: Vec<i32>,
    land: Vec<u8>,
    collision: Collision,
    pub texture: Vec<u8>,
    pub vertices: Vec<u8>,
}
impl Tile {
    pub fn street_lamps(&self) -> &[[f32; 3]] {
        self.collision
            .street
            .as_ref()
            .map_or(&[], |s| s.lamps.as_slice())
    }
    pub fn passages(&self) -> &[Vec<f32>] {
        &self.collision.passages
    }
    pub fn footprints(&self) -> &[Vec<Vec<f32>>] {
        &self.collision.buildings
    }
    pub fn take_instances(&mut self) -> Vec<[f32; 8]> {
        std::mem::take(&mut self.collision.instances)
    }

    // Match the web terrain shader's +/- 5 m stencil, clipped at cell edges.
    pub fn grade(&self, p: Vec2) -> f32 {
        let lo = (p - Vec2::splat(5.)).max(self.origin + Vec2::splat(0.25));
        let hi =
            (p + Vec2::splat(5.)).min(self.origin + Vec2::splat(self.width as f32 * 0.5 - 0.25));
        let delta = Vec2::new(
            self.height_at(Vec2::new(hi.x, p.y)) - self.height_at(Vec2::new(lo.x, p.y)),
            self.height_at(Vec2::new(p.x, hi.y)) - self.height_at(Vec2::new(p.x, lo.y)),
        );
        100. * (delta / (hi - lo)).length()
    }
    pub fn height_at(&self, p: Vec2) -> f32 {
        let q = ((p - self.origin) * 2. - Vec2::splat(0.5))
            .clamp(Vec2::ZERO, Vec2::splat((self.width - 1) as f32));
        let i = (q.x as usize).min(self.width - 2);
        let j = (q.y as usize).min(self.width - 2);
        let a = q.x - i as f32;
        let b = q.y - j as f32;
        let pair = |y| {
            let k: usize = y * self.width + i;
            self.height[k] as f32 * (1. - a) + self.height[k + 1] as f32 * a
        };
        (pair(j) * (1. - b) + pair(j + 1) * b) * 0.01
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_broken_packs() {
        let dir = std::env::temp_dir().join(format!(
            "edinmap-fixture-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir(&dir).unwrap();
        let error = || {
            City::open(&dir)
                .err()
                .expect("an invalid pack must fail")
                .to_string()
        };
        assert!(error().contains("manual city download"));
        let mut data = serde_json::json!({
            "format":99, "city":"sample","name":"Sample","revision":"test","pilot":false,
            "views":[{"label":"A","pos":[0,1,0],"yaw":0,"pitch":0}],
            "grid":{"west":0,"north":0,"cols":1,"rows":1,"span":4},
            "water":"","credits":"","sources":"","extension":0,"portals":[],"decks":[],
            "bridges":"","tiles":{}
        });
        let path = dir.join("city.json");
        fs::write(&path, data.to_string()).unwrap();
        assert!(error().contains("Unsupported city format"));
        data["format"] = 1.into();
        fs::write(&path, data.to_string()).unwrap();
        assert!(error().contains("Incomplete city index"));
        let file = dir.join("0.tile");
        assert!(unpack(&file, "invalid")
            .unwrap_err()
            .to_string()
            .contains("Missing"));
        fs::write(&file, b"changed").unwrap();
        assert!(unpack(&file, "invalid")
            .unwrap_err()
            .to_string()
            .contains("Damaged"));
        fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn survey_elevation_limits() {
        assert_eq!(height_cm(33311), 33311);
        assert_eq!(height_cm(55535), 55535);
        assert_eq!(height_cm(55536), -10000);
        assert_eq!(height_cm(65535), -1);
    }
    #[test]
    fn sample_at_pixel_centres_and_boundaries() {
        let tile = Tile {
            origin: Vec2::new(-1., 2.),
            width: 2,
            height: vec![100, 200, 300, 400],
            land: vec![0],
            texture: vec![],
            vertices: vec![],
            collision: Collision {
                street: None,
                instances: vec![],
                district_obstacles: vec![],
                circles: vec![],
                openings: HashMap::new(),
                buildings: vec![],
                walls: vec![],
                passages: vec![],
                decks: vec![],
                routes: vec![],
            },
        };
        assert_eq!(tile.height_at(tile.origin + Vec2::splat(0.25)), 1.);
        assert_eq!(tile.height_at(tile.origin + Vec2::splat(0.5)), 2.5);
        assert_eq!(tile.height_at(tile.origin + Vec2::ONE), 4.);
    }
    #[test]
    fn levels() {
        let c = Portal {
            x: 0.,
            z: 0.,
            cos: 1.,
            sin: 0.,
            span: 6.,
            length: 21.,
            width: 8.,
            curb: 3.,
            carriage: 5.,
            low: 64.,
            high: 74.6,
            grade: 0.,
            rise: 0.,
        };
        assert_eq!(c.floor(Vec2::ZERO, Some(64.)), Some(64.));
        assert_eq!(c.floor(Vec2::ZERO, Some(74.6)), Some(74.6));
    }
    #[test]
    fn footprint() {
        let r = [0., 0., 9., 0., 9., 8., 0., 8.];
        assert!(contains(&r, Vec2::ONE));
        assert!(!contains(&r, Vec2::new(-1., 3.)))
    }
}

#[cfg(test)]
mod model_tests {
    use super::*;
    #[test]
    fn reject_invalid_instance_data() {
        assert!(decode_models(b"KIT1").is_err());
        let mut b = b"KIT1".to_vec();
        b.extend_from_slice(&72u32.to_le_bytes());
        b.extend([0; 72]);
        assert_eq!(decode_models(&b).unwrap().len(), 1);
        assert!(decode_models(&b[..79]).is_err());
        let mut item = [0., 1., 0., 1., 0., 1., 1., 1.];
        assert!(valid_item(&item, 1));
        assert!(!valid_item(&item, 0));
        item[0] = 0.5;
        assert!(!valid_item(&item, 3));
        item[0] = 0.;
        item[6] = 0.;
        assert!(!valid_item(&item, 1));
    }
}
