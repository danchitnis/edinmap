//! Static, time-independent radiance transfer. One texel per 3.125 m.
//! The whole field and lamp positions are resident before the first redraw.
use super::*;
use crate::lamps::Lamp;
use std::{io::Read, path::PathBuf};

pub(super) struct Transport {
    pub view: w::TextureView,
    pub sampler: w::Sampler,
    lamps: w::Buffer,
    lights: Vec<Lamp>,
    groups: Vec<(Vec3, Vec3, std::ops::Range<u32>)>,
    pipelines: [(w::RenderPipeline, w::BindGroup); 2],
    pub bytes: usize,
    pub area: [f32; 4],
}
fn paths(city: &City) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(s) = std::env::var_os("EDINMAP_TRANSPORT") {
        paths.push(s.into());
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(p) = exe.parent().and_then(|d| d.parent()) {
            paths.push(p.join("Resources/transport.bin.gz"));
        }
    }
    paths.push(city.root.with_extension("lit.gz"));
    paths
}

fn read(city: &City, length: usize) -> Result<(Vec<Lamp>, Vec<u8>)> {
    use anyhow::ensure;
    let path = paths(city)
        .into_iter()
        .find(|p| p.is_file())
        .context("No native lighting asset")?;
    let mut decoder = flate2::read::GzDecoder::new(std::fs::File::open(&path)?);
    let header = format!(
        "LIT1{}{}",
        city.revision,
        city.horizon.as_deref().unwrap_or("")
    );
    let mut found = vec![0; header.len()];
    decoder.read_exact(&mut found)?;
    ensure!(
        found == header.as_bytes(),
        "Lighting pack revision mismatch"
    );
    let mut bytes = Vec::with_capacity(length + 2_000_000);
    decoder
        .take(length as u64 + 24_000_001)
        .read_to_end(&mut bytes)?;
    ensure!(
        bytes.len() >= length && (bytes.len() - length).is_multiple_of(24),
        "Invalid lighting field"
    );
    let records = bytes.len() - length;
    let mut heads = Vec::with_capacity(records / 24);
    for row in bytes[..records].as_chunks::<24>().0 {
        let xyz: [f32; 3] = bytemuck::pod_read_unaligned(&row[..12]);
        ensure!(xyz.iter().all(|n| n.is_finite()), "Invalid lamp");
        let mask = std::array::from_fn(|i| {
            let k = 12 + i * 3;
            u32::from_le_bytes([row[k], row[k + 1], row[k + 2], 0]) as f32
        });
        heads.push(Lamp {
            position: xyz.into(),
            mask,
        });
    }
    bytes.drain(..records);
    println!(
        "Metal light field · {} mapped heads · {} texels",
        heads.len(),
        length / 4
    );
    Ok((heads, bytes))
}
// Average incident energy before projection. Keep distant streets continuous
// when many lamps or lit windows fall inside a single display pixel.
fn pyramid(mut pixels: Vec<u8>, mut width: usize, mut height: usize, levels: u32) -> Vec<u8> {
    let mut start = 0;
    for _ in 1..levels {
        let end = pixels.len();
        let stride = 4 * width;
        for y in 0..height / 2 {
            for x in 0..width / 2 {
                let i = start + 2 * y * stride + 8 * x;
                for c in i..i + 4 {
                    let total = u16::from(pixels[c])
                        + u16::from(pixels[c + 4])
                        + u16::from(pixels[c + stride])
                        + u16::from(pixels[c + stride + 4]);
                    pixels.push(((total + 2) / 4) as u8);
                }
            }
        }
        width /= 2;
        height /= 2;
        start = end;
    }
    pixels
}
impl Transport {
    pub fn new(
        device: &w::Device,
        queue: &w::Queue,
        city: &City,
        shader: &w::ShaderModule,
        camera: &w::Buffer,
    ) -> Self {
        let g = &city.grid;
        let mut width = g.cols as u32 * 200;
        let mut height = g.rows as u32 * 200;
        let mut area = [
            g.west,
            g.north,
            g.cols as f32 * g.span as f32,
            g.rows as f32 * g.span as f32,
        ];
        let (mut lights, pixels, levels) = match read(city, width as usize * height as usize * 4) {
            Ok((lights, pixels)) => (lights, pixels, 7),
            Err(error) => {
                eprintln!("Local lights only · {error}");
                width = 1;
                height = 1;
                area = [0.; 4];
                (vec![], vec![0, 0, 128, 128], 1)
            }
        };
        let data = pyramid(pixels, width as usize, height as usize, levels);
        let view = device
            .create_texture_with_data(
                queue,
                &w::TextureDescriptor {
                    label: Some("City irradiance and sky visibility"),
                    size: w::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: levels,
                    sample_count: 1,
                    dimension: w::TextureDimension::D2,
                    format: COLOR,
                    usage: w::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
                w::util::TextureDataOrder::LayerMajor,
                &data,
            )
            .create_view(&Default::default());
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            mipmap_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let tile = |p: &[f32; 3]| g.tile(Vec2::new(p[0], p[2]));
        lights.sort_by_key(|q| tile(&q.position.to_array()));
        let mut heads: Vec<_> = lights.iter().map(|q| q.position.to_array()).collect();
        let mut groups = vec![];
        let mut offset = 0;
        for cells in heads.chunk_by(|a, b| tile(a) == tile(b)) {
            let mut lo = Vec3::splat(f32::INFINITY);
            let mut hi = -lo;
            for &xyz in cells {
                lo = lo.min(xyz.into());
                hi = hi.max(xyz.into());
            }
            let end = offset + cells.len() as u32;
            groups.push((
                (lo + hi) * 0.5,
                (hi - lo) * 0.5 + Vec3::splat(5.),
                offset..end,
            ));
            offset = end;
        }
        if heads.is_empty() {
            heads.push([0.; 3]);
        }
        let lamps = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some("All lamp heads"),
            contents: bytemuck::cast_slice(&heads),
            usage: w::BufferUsages::VERTEX,
        });
        let add = w::BlendComponent {
            src_factor: w::BlendFactor::One,
            dst_factor: w::BlendFactor::One,
            operation: w::BlendOperation::Add,
        };
        let pipelines = [COLOR, HDR].map(|format| {
            let pipeline = device.create_render_pipeline(&w::RenderPipelineDescriptor {
                label: Some("Depth-tested lamp cores"),
                layout: None,
                vertex: w::VertexState {
                    module: shader,
                    entry_point: Some("lamp_vertex"),
                    compilation_options: Default::default(),
                    buffers: &[w::VertexBufferLayout {
                        array_stride: 12,
                        step_mode: w::VertexStepMode::Instance,
                        attributes: &w::vertex_attr_array![0=>Float32x3],
                    }],
                },
                primitive: Default::default(),
                multisample: Default::default(),
                depth_stencil: Some(w::DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: false,
                    depth_compare: w::CompareFunction::GreaterEqual,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                fragment: Some(w::FragmentState {
                    module: shader,
                    entry_point: Some("lamp_fragment"),
                    compilation_options: Default::default(),
                    targets: &[Some(w::ColorTargetState {
                        format,
                        blend: Some(w::BlendState {
                            color: add,
                            alpha: w::BlendComponent::REPLACE,
                        }),
                        write_mask: w::ColorWrites::RED
                            | w::ColorWrites::GREEN
                            | w::ColorWrites::BLUE,
                    })],
                }),
                multiview: None,
                cache: None,
            });
            let group = device.create_bind_group(&w::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[w::BindGroupEntry {
                    binding: 0,
                    resource: camera.as_entire_binding(),
                }],
            });
            (pipeline, group)
        });
        Self {
            view,
            sampler,
            lamps,
            lights,
            groups,
            pipelines,
            bytes: data.len() + heads.len() * 12,
            area,
        }
    }
    // Local shading queries the same immutable inventory as the aerial pass.
    // Bin lookup is independent of the detailed mesh streaming worker.
    pub fn nearby(&self, p: Vec3) -> impl Iterator<Item = &Lamp> {
        self.groups
            .iter()
            .filter(move |(centre, extent, _)| {
                ((p - *centre).abs() - *extent)
                    .max(Vec3::ZERO)
                    .length_squared()
                    < 250. * 250.
            })
            .flat_map(|(_, _, r)| &self.lights[r.start as usize..r.end as usize])
    }
    pub fn draw(&self, pass: &mut w::RenderPass, eye: Vec3, frustum: &Frustum, hdr: bool) {
        let (pipeline, group) = &self.pipelines[hdr as usize];
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, group, &[]);
        pass.set_vertex_buffer(0, self.lamps.slice(..));
        for (centre, extent, range) in &self.groups {
            if frustum.visible(*centre - eye, *extent) {
                pass.draw(0..6, range.clone());
            }
        }
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn mip_energy() {
        let p = super::pyramid(
            [255, 0, 0, 0]
                .into_iter()
                .flat_map(|x| [x, 0, 128, 128])
                .collect(),
            2,
            2,
            2,
        );
        assert_eq!(&p[16..], &[64, 0, 128, 128]);
    }
}
