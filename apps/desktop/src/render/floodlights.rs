//! Site-specific lights are resident even when the detailed cells are not.
//! The same source frames drive the Metal ray bake and both WGSL mesh passes.
use super::*;
use anyhow::ensure;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
};

const PLAN: &[u8] = include_bytes!("../../../../cities/edinburgh/floodlights.json");
const SIDE: usize = 384;
#[derive(Deserialize)]
struct Event {
    date: u32,
    colour: [f32; 3],
}
#[derive(Deserialize)]
struct Site {
    bounds: [f32; 6],
    colour: [f32; 3],
    event: Option<Event>,
    rooms: Option<f32>,
    beams: Vec<[f32; 8]>,
}
struct Plan {
    sites: Vec<Site>,
    blocks: Vec<[f32; 4]>,
    beams: Vec<[f32; 4]>,
}
impl Plan {
    fn new() -> Self {
        let sites: Vec<Site> = serde_json::from_slice(PLAN).expect("Edinburgh floodlights");
        let mut blocks = vec![[sites.len() as f32, 0., 0., 0.]];
        let mut beams = vec![];
        for site in &sites {
            let [x, y, z, u, v, w] = site.bounds;
            blocks.push([x, y, z, (beams.len() / 3) as f32]);
            for &[a, b, c, h, k, j, degrees, level] in &site.beams {
                let origin = Vec3::new(a, b, c);
                let ray = Vec3::new(h, k, j) - origin;
                let axis = ray.normalize();
                let right = axis.cross(Vec3::Y).normalize();
                beams.push(origin.extend((degrees.to_radians() * 0.5).tan()).to_array());
                beams.push(axis.extend(ray.length()).to_array());
                beams.push(right.extend(level).to_array());
            }
            blocks.push([u, v, w, (beams.len() / 3) as f32]);
            blocks.push(
                Vec3::from(site.colour)
                    .extend(site.rooms.unwrap_or(1.))
                    .to_array(),
            );
            blocks.push(site.event.as_ref().map_or([0.; 4], |e| {
                Vec3::from(e.colour)
                    .extend((e.date - 20000000) as f32)
                    .to_array()
            }));
        }
        blocks[0][1] = blocks.len() as f32;
        Self {
            sites,
            blocks,
            beams,
        }
    }
    fn layers(&self) -> usize {
        self.beams.len() / 3
    }
    fn header(&self, city: &City) -> Result<Vec<u8>> {
        let mut digest = Sha256::new();
        digest.update(fs::read(city.root.join("city.json"))?);
        digest.update(PLAN);
        digest.update(include_bytes!("../glazing.rs"));
        digest.update(include_bytes!("../../lighting/floodlights.metal"));
        digest.update(bytemuck::cast_slice::<_, u8>(&self.beams));
        let mut h = b"FLD2".to_vec();
        h.extend_from_slice(&digest.finalize());
        h.extend_from_slice(&(self.layers() as u32).to_le_bytes());
        h.extend_from_slice(&(SIDE as u32).to_le_bytes());
        Ok(h)
    }
    fn read(&self, city: &City) -> Result<Vec<u8>> {
        let local = city.root.with_extension("flood.gz");
        let asset = std::env::current_exe()?
            .parent()
            .and_then(Path::parent)
            .map(|p| p.join("Resources/floodlights.bin.gz"))
            .filter(|p| p.is_file())
            .unwrap_or(local);
        self.decode(city, &asset)
    }
    fn decode(&self, city: &City, asset: &Path) -> Result<Vec<u8>> {
        let mut gz = flate2::read::GzDecoder::new(fs::File::open(asset)?);
        let expected = self.header(city)?;
        let mut header = vec![0; expected.len()];
        gz.read_exact(&mut header)?;
        ensure!(header == expected, "Mismatched floodlight geometry or aim");
        let n = SIDE * SIDE * 2 * self.layers() + 4096 * 256 * 2 * 4;
        let mut depth = Vec::with_capacity(n);
        gz.take(n as u64 + 1).read_to_end(&mut depth)?;
        ensure!(depth.len() == n, "Invalid floodlight field");
        Ok(depth)
    }
}

pub fn verify(city: &City, path: &Path) -> Result<()> {
    Plan::new().decode(city, path).map(drop)
}

// Export only validated geometry from the cells crossed by the central beams.
// The three cantilevers are an independent mesh outside the terrain survey.
pub fn export(city: &City, out: &Path) -> Result<()> {
    ensure!(city.city == "edinburgh", "Expected Edinburgh");
    let plan = Plan::new();
    let mut file = std::io::BufWriter::new(fs::File::create_new(out)?);
    file.write_all(&plan.header(city)?)?;
    file.write_all(bytemuck::cast_slice(&plan.beams))?;
    // Include the whole path from the fixture to its receiving bounds,
    // even for a beam that originates in a neighbouring cell.
    let coverage: Vec<_> = plan
        .sites
        .iter()
        .map(|site| {
            let [x, _, z, u, _, v] = site.bounds;
            let mut lo = Vec2::new(x, z);
            let mut hi = Vec2::new(u, v);
            for beam in &site.beams {
                let p = Vec2::new(beam[0], beam[2]);
                lo = lo.min(p);
                hi = hi.max(p);
            }
            (lo, hi)
        })
        .collect();
    for id in 0..city.grid.cols * city.grid.rows {
        let a = city.grid.origin(id);
        let b = a + Vec2::splat(city.grid.span as f32);
        if city.has(id)
            && coverage
                .iter()
                .any(|(lo, hi)| lo.cmple(b).all() && hi.cmpge(a).all())
        {
            file.write_all(&city.load(id)?.vertices)?;
        }
    }
    file.write_all(&city.bridges()?)?;
    file.flush()?;
    Ok(())
}
pub(super) struct Floodlights {
    pub data: w::Buffer,
    pub river: w::TextureView,
    pub atlas: w::TextureView,
    pub bytes: usize,
    pub baked: bool,
}
pub(super) fn upload(device: &w::Device, queue: &w::Queue, city: &City) -> Floodlights {
    let mut plan = Plan::new();
    let baked = if city.city == "edinburgh" {
        plan.read(city)
            .map_err(|e| eprintln!("Using analytic floodlights · {e}"))
            .ok()
    } else {
        plan.blocks[0][0] = 0.;
        None
    };
    let (size, layers, pixels) = if let Some(bytes) = baked {
        println!(
            "Metal floodlights · {} beams · {SIDE}² visibility each",
            plan.layers()
        );
        (SIDE, plan.layers(), bytes)
    } else {
        (1, 2, vec![0; 12])
    };
    plan.blocks.extend(plan.beams);
    let data = device.create_buffer_init(&w::util::BufferInitDescriptor {
        label: Some("Landmark lights"),
        contents: bytemuck::cast_slice(&plan.blocks),
        usage: w::BufferUsages::STORAGE,
    });
    let (depth, truss) = pixels.split_at(size * size * 2 * layers);
    let river = device
        .create_texture_with_data(
            queue,
            &w::TextureDescriptor {
                label: Some("Forth Bridge · two ray-traced elevations"),
                size: w::Extent3d {
                    width: if size > 1 { 4096 } else { 1 },
                    height: if size > 1 { 256 } else { 1 },
                    depth_or_array_layers: 2,
                },
                dimension: w::TextureDimension::D2,
                format: COLOR,
                mip_level_count: 1,
                sample_count: 1,
                usage: w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            w::util::TextureDataOrder::LayerMajor,
            truss,
        )
        .create_view(&Default::default());
    let atlas = device
        .create_texture_with_data(
            queue,
            &w::TextureDescriptor {
                label: Some("Metal ray distances from architectural floodlights"),
                size: w::Extent3d {
                    width: size as u32,
                    height: size as u32,
                    depth_or_array_layers: layers as u32,
                },
                dimension: w::TextureDimension::D2,
                format: w::TextureFormat::R16Uint,
                mip_level_count: 1,
                sample_count: 1,
                usage: w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            w::util::TextureDataOrder::LayerMajor,
            depth,
        )
        .create_view(&Default::default());
    Floodlights {
        baked: size > 1,
        bytes: pixels.len() + data.size() as usize,
        data,
        river,
        atlas,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn beam_frames_cover_their_aim_points() {
        let p = Plan::new();
        assert!(p.layers() <= 256);
        for (i, beam) in p.beams.as_chunks::<3>().0.iter().enumerate() {
            let origin = Vec3::from_slice(&beam[0]);
            let axis = Vec3::from_slice(&beam[1]);
            let right = Vec3::from_slice(&beam[2]);
            assert!(axis.is_normalized() && right.is_normalized() && axis.dot(right).abs() < 1e-5);
            assert!(beam[0][3] > 0. && beam[1][3] > 0. && beam[2][3] > 0.);
            let point = origin + axis * beam[1][3];
            let group = p.blocks[1..]
                .as_chunks::<4>()
                .0
                .iter()
                .find(|s| s[1][3] > i as f32)
                .unwrap();
            assert!(
                point.cmpge(Vec3::from_slice(&group[0])).all()
                    && point.cmple(Vec3::from_slice(&group[1])).all(),
                "beam {i}"
            );
        }
    }
}
