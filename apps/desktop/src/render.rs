mod bloom;
mod closes;
pub(crate) mod floodlights;
mod landmarks;
mod materials;
mod sections;
mod streetscape;
mod terrain;
mod timings;
mod transport;
mod vehicle;
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Model {
    Car,
    Motorbike,
    Cycling,
}
const SKY_ID: i32 = -3;
const UNIFORMS: usize = 40 + 2 * 96 + 13 + 3;
mod instances;
mod shadows;
use crate::city::{City, Tile};
use crate::glazing::Vertex;
use crate::streets;
use anyhow::{Context, Result};
use glam::{Mat4, Vec2, Vec3};
use std::collections::{BTreeMap, HashMap};
use wgpu::{self as w, util::DeviceExt};
const COLOR: w::TextureFormat = w::TextureFormat::Rgba8Unorm;
pub const HDR: w::TextureFormat = w::TextureFormat::Rgba16Float;
const DISPLAY: w::TextureFormat = w::TextureFormat::Rgba8UnormSrgb;
const DEPTH: w::TextureFormat = w::TextureFormat::Depth32Float;

pub struct Frame {
    pub hdr: bool,
    pub extended: bool,
    pub color: w::Texture,
    view: w::TextureView,
    intermediate: w::TextureView,
    highlights: std::sync::OnceLock<bloom::Pyramid>,
    pub display: w::TextureView,
    depth: w::TextureView,
    pub size: [u32; 2],
}
impl Frame {
    pub fn new(device: &w::Device, size: [u32; 2]) -> Self {
        Self::with_output(device, size, false, false)
    }
    pub fn with_output(device: &w::Device, size: [u32; 2], hdr: bool, extended: bool) -> Self {
        let create = |format, usage| {
            device.create_texture(&w::TextureDescriptor {
                label: None,
                size: w::Extent3d {
                    width: size[0],
                    height: size[1],
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: w::TextureDimension::D2,
                format,
                usage: w::TextureUsages::RENDER_ATTACHMENT | usage,
                view_formats: if format == COLOR { &[DISPLAY] } else { &[] },
            })
        };
        let color = create(
            if extended { HDR } else { COLOR },
            w::TextureUsages::TEXTURE_BINDING | w::TextureUsages::COPY_SRC,
        );
        let view = color.create_view(&Default::default());
        let depth =
            create(DEPTH, w::TextureUsages::TEXTURE_BINDING).create_view(&Default::default());
        Self {
            hdr,
            extended,
            // egui samples linear RGB and encodes sRGB for the display layer.
            // Extended output is already linear and must retain values above white.
            display: color.create_view(&w::TextureViewDescriptor {
                format: Some(if extended { HDR } else { DISPLAY }),
                ..Default::default()
            }),
            color,
            highlights: Default::default(),
            intermediate: create(
                if hdr { HDR } else { COLOR },
                w::TextureUsages::TEXTURE_BINDING,
            )
            .create_view(&Default::default()),
            view,
            depth,
            size,
        }
    }
}
pub(crate) struct Mesh {
    lamps: Vec<crate::lamps::Lamp>,
    instances: Option<instances::Instances>,
    vertices: w::Buffer,
    solid: u32,
    original: u32,
    count: u32,
    indices: Option<(w::Buffer, u32)>,
    patches: Vec<terrain::Patch>,
    city_runs: [Vec<terrain::Patch>; 3],
    map: w::BindGroup,
    shadow_mask: w::BindGroup,
    bytes: usize,
}
impl Mesh {
    fn draw_city(
        &self,
        pass: &mut w::RenderPass,
        view: &Frustum,
        eye: Vec3,
        groups: std::ops::Range<usize>,
    ) {
        let starts = [0, self.solid, self.original];
        for i in groups {
            let base = starts[i];
            terrain::visible(&self.city_runs[i], view, eye, |r| {
                pass.draw(base + r.start..base + r.end, 0..1)
            });
        }
    }
}
// EDM1 triangles are three 24-byte vertices, with a signed style in
// the top byte of the first colour. Keep roads, terrain and foliage in
// the original pass. Both passes share the original shadow casters.
fn split_solids(verts: &mut [u8]) -> u32 {
    let mut others = Vec::new();
    let mut solid = 0;
    for at in (0..verts.len()).step_by(72) {
        let kind = verts[at + 15] as i8;
        if matches!(kind, 1..=95 | -15 | -11 | -4 | -2) {
            if solid != at {
                verts.copy_within(at..at + 72, solid);
            }
            solid += 72;
        } else {
            others.extend_from_slice(&verts[at..at + 72]);
        }
    }
    verts[solid..].copy_from_slice(&others);
    (solid / 24) as u32
}
struct DistantMesh {
    id: i32,
    centre: Vec3,
    extents: Vec3,
    vertices: w::Buffer,
    indices: w::Buffer,
    count: u32,
}

struct Frustum {
    planes: [glam::Vec4; 4],
    range: f32,
}
impl Frustum {
    fn new(matrix: Mat4, range: f32) -> Self {
        let t = matrix.transpose();
        Self {
            planes: [
                t.w_axis + t.x_axis,
                t.w_axis - t.x_axis,
                t.w_axis + t.y_axis,
                t.w_axis - t.y_axis,
            ],
            range,
        }
    }
    fn visible(&self, delta: Vec3, extents: Vec3) -> bool {
        let nearest = (delta.abs() - extents).max(Vec3::ZERO);
        nearest.x * nearest.x + nearest.z * nearest.z <= self.range * self.range
            && self.planes.iter().all(|plane| {
                plane.truncate().dot(delta) + plane.w + plane.truncate().abs().dot(extents) >= 0.
            })
    }
}
// The streaming worker prepares at most one complete tile at a time.
// Installation swaps the distant mesh for its textured replacement in one frame.
pub(crate) struct Uploader {
    device: w::Device,
    queue: w::Queue,
    layout: w::BindGroupLayout,
    shadow_layout: w::BindGroupLayout,
    street_detail: bool,
    sections: Option<usize>,
    model_extents: std::sync::Arc<[Vec3]>,
    local_only: bool,
    sampler: w::Sampler,
}
impl Uploader {
    fn mesh(&self, bytes: Vec<u8>, indices: &[u32], rgba: &[u8], width: u32) -> Mesh {
        let buf = |contents: &[u8], usage| {
            self.device
                .create_buffer_init(&w::util::BufferInitDescriptor {
                    label: None,
                    contents,
                    usage,
                })
        };
        let vertices = buf(&bytes, w::BufferUsages::VERTEX);
        let texture = self.device.create_texture_with_data(
            &self.queue,
            &w::TextureDescriptor {
                label: None,
                size: w::Extent3d {
                    width,
                    height: width,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: w::TextureDimension::D2,
                format: COLOR,
                usage: w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            w::util::TextureDataOrder::LayerMajor,
            rgba,
        );
        let view = texture.create_view(&Default::default());
        let shadow_mask = self.device.create_bind_group(&w::BindGroupDescriptor {
            label: Some("Street coverage in the sun pass"),
            layout: &self.shadow_layout,
            entries: &[w::BindGroupEntry {
                binding: 0,
                resource: w::BindingResource::TextureView(&view),
            }],
        });
        let map = self.device.create_bind_group(&w::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                w::BindGroupEntry {
                    binding: 0,
                    resource: w::BindingResource::TextureView(&view),
                },
                w::BindGroupEntry {
                    binding: 1,
                    resource: w::BindingResource::Sampler(&self.sampler),
                },
            ],
        });
        let index = (!indices.is_empty()).then(|| {
            (
                buf(bytemuck::cast_slice(indices), w::BufferUsages::INDEX),
                indices.len() as u32,
            )
        });
        let count = indices
            .iter()
            .min()
            .copied()
            .unwrap_or((bytes.len() / 24) as u32);
        Mesh {
            lamps: vec![],
            instances: None,
            vertices,
            count,
            original: count,
            solid: count,
            indices: index,
            patches: vec![],
            city_runs: Default::default(),
            map,
            shadow_mask,
            bytes: bytes.len() + rgba.len() + std::mem::size_of_val(indices),
        }
    }
    pub(crate) fn prepare(&self, city: &City, t: &mut Tile) -> Mesh {
        let mut verts = std::mem::take(&mut t.vertices);
        if city.city == "edinburgh" {
            closes::line(&mut verts, t.footprints(), t.passages());
        }
        // Draw walls and roofs through a branch without fragment discard.
        // Preserve order within each group to keep depth ties deterministic.
        // Keep optional trim and foliage in a trailing range. Shadows use
        // the original casters and distant tiles never submit this range.
        let original = verts.len();
        let mut items = t.take_instances();
        let original_items = items.len();
        if self.street_detail {
            streetscape::detail(&mut verts, self.sections, &mut items);
        }
        let solid = split_solids(&mut verts[..original]);
        let offset = (verts.len() / 24) as u32;
        let n = 250u32;
        let start = verts.len();
        for row in 0..=n {
            for col in 0..=n {
                let uv = Vec2::new(col as f32, row as f32) / n as f32;
                let p = t.origin + uv * t.width as f32 * 0.5;
                let sea = city.water_at(p) >= 208;
                let v = Vertex {
                    xyz: [p.x, if sea { 0. } else { t.height_at(p) }, p.y],
                    // Ground takes its colour from the street texture. Use
                    // its spare blue byte for grade in tenths of a percent.
                    color: if sea {
                        101 << 24
                    } else {
                        (100 << 24) | (t.grade(p) * 10.).round().min(255.) as u32
                    },
                    uv: uv.into(),
                };
                verts.extend_from_slice(bytemuck::bytes_of(&v));
            }
        }
        let (idx, patches) = terrain::grid(bytemuck::cast_slice(&verts[start..]), offset, n, n);
        let geometry: &[Vertex] = bytemuck::cast_slice(&verts[..start]);
        let runs = [
            terrain::triangles(&geometry[..solid as usize]),
            terrain::triangles(&geometry[solid as usize..original / 24]),
            terrain::triangles(&geometry[original / 24..]),
        ];
        let mut mesh = self.mesh(verts, &idx, &std::mem::take(&mut t.texture), t.width as u32);
        mesh.city_runs = runs;
        mesh.patches = patches;
        mesh.original = (original / 24) as u32;
        mesh.solid = solid;
        if self.local_only {
            mesh.lamps = crate::lamps::collect(t, &items[..original_items]);
        }
        mesh.bytes += items.len() * 32;
        mesh.instances = instances::Instances::new(&self.device, items, &self.model_extents);
        mesh
    }
}
pub struct Renderer {
    pub device: w::Device,
    pub queue: w::Queue,
    pub gpu: String,
    landmarks: landmarks::Library,
    models: instances::Library,
    pub map: [f32; 4],
    pub lens: Option<f32>,
    pub travel_fov: f32,
    map_area: [f32; 4],
    network_bytes: usize,
    flood_bytes: usize,
    pub has_flood_atlas: bool,
    pipeline: w::RenderPipeline,
    hdr_pipelines: [w::RenderPipeline; 5],
    model_pipeline: w::RenderPipeline,
    sky_pipeline: w::RenderPipeline,
    solid_pipeline: w::RenderPipeline,
    distant_pipeline: w::RenderPipeline,
    vehicle: Option<vehicle::Vehicle>,
    pub model: Model,
    pub vehicle_frame: Option<edinmap_travel::Frame>,
    horizon: Vec<DistantMesh>,
    horizon_bytes: usize,
    camera: w::Buffer,
    scene: w::BindGroup,
    pub shadows_on: bool,
    pub sky: crate::daylight::Sky,
    exposure: f32,
    pub adapt_seconds: Option<f32>,
    pub static_view: bool,
    pub quality: [f32; 4],
    pub timings: timings::Timings,
    post: w::RenderPipeline,
    post_extended: w::RenderPipeline,
    pub headroom: f32,
    bright: w::RenderPipeline,
    reduce: w::RenderPipeline,
    expand: w::RenderPipeline,
    pub atmosphere: [u8; 2],
    pub effects: [f32; 4],
    shadows: shadows::Shadows,
    transport: transport::Transport,
    pending_paint: Option<streets::Patch>,
    paint: w::Texture,
    street_detail: bool,
    material_bytes: usize,
    paint_group: w::BindGroup,
    paint_area: [f32; 4],
    sampler: w::Sampler,
    // Stable depth ties when a slider unloads and reinstalls tiles.
    meshes: BTreeMap<i32, Mesh>,
    portals: Vec<[f32; 4]>,
    centres: HashMap<i32, Vec2>,
    span: f32,
}
impl Renderer {
    pub fn has_city_lighting(&self) -> bool {
        self.transport.area[2] > 0.
    }
    pub fn configure(&mut self, [material, glass, shadow, leaves, sky, lights, bounce]: [u8; 7]) {
        self.shadows_on = shadow > 0 && self.map[0] < 2.;
        self.effects = [glass, bounce, shadow, 0].map(f32::from);
        self.quality = [leaves, sky, lights, material].map(f32::from);
    }
    pub fn configure_motion(&mut self, s: &crate::Settings, cost: u8, dt: f32, idle: f32) {
        let previous = self.effects[0];
        let material = self.quality[3];
        let levels = s.active(cost);
        self.configure(levels);
        // Crossfade automatic tier changes while walking. A hard switch
        // between reflective glass and a room is visible even in one frame.
        if s.adaptive && s.levels[0] >= 2 && material >= 1. {
            let step = 6. * dt.max(0.);
            self.quality[3] = self.quality[3].clamp(material - step, material + step);
        }
        self.effects[0] = s.reflection_level(levels[1], previous, dt, idle);
    }
    pub async fn new(adapter: &w::Adapter, city: &City) -> Result<Self> {
        let (device, queue) = adapter
            .request_device(
                &w::DeviceDescriptor {
                    required_features: adapter.features() & w::Features::TIMESTAMP_QUERY,
                    ..Default::default()
                },
                None,
            )
            .await?;
        let (tiles, sampler, material_bytes, sections) = materials::upload(&device, &queue, city);
        let street_detail = !sections.is_empty();
        // Both targets pair the same city materials with their own resource layout.
        let shader = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("City"),
            source: w::ShaderSource::Wgsl(
                format!(
                    "const hasCity = {street_detail};\n{}",
                    concat!(
                        include_str!("../../../shared/shaders/output.wgsl"),
                        "\n",
                        include_str!("scene.wgsl"),
                        "\n",
                        include_str!("../../../shared/shaders/city.wgsl")
                    )
                )
                .into(),
            ),
        });
        let timings = timings::Timings::new(&device, &queue);
        let bounce = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("HDR output"),
            source: w::ShaderSource::Wgsl(
                concat!(
                    include_str!("../../../shared/shaders/output.wgsl"),
                    "\n",
                    include_str!("bounce.wgsl")
                )
                .into(),
            ),
        });
        let fullscreen = |vertex, entry, format: w::TextureFormat, blend| {
            device.create_render_pipeline(&w::RenderPipelineDescriptor {
                label: Some(entry),
                layout: None,
                vertex: w::VertexState {
                    module: &bounce,
                    entry_point: Some(vertex),
                    compilation_options: Default::default(),
                    buffers: &[],
                },
                primitive: Default::default(),
                depth_stencil: None,
                multisample: Default::default(),
                fragment: Some(w::FragmentState {
                    module: &bounce,
                    entry_point: Some(entry),
                    compilation_options: Default::default(),
                    targets: &[Some(w::ColorTargetState {
                        format,
                        blend,
                        write_mask: w::ColorWrites::ALL,
                    })],
                }),
                multiview: None,
                cache: None,
            })
        };
        let post = fullscreen("screen", "resolve", COLOR, None);
        let post_extended = fullscreen("screen", "resolve", HDR, None);
        let bright = fullscreen("screen", "extract", COLOR, None);
        let reduce = fullscreen("bloomScreen", "reduceBloom", COLOR, None);
        let expand = fullscreen(
            "bloomScreen",
            "expandBloom",
            COLOR,
            Some(w::BlendState::ALPHA_BLENDING),
        );
        let near_attrs = w::vertex_attr_array![0=>Float32x3,1=>Uint32,2=>Float32x2];
        let far_attrs = w::vertex_attr_array![0=>Float32x3,1=>Uint32];
        let near_layout = [
            w::VertexBufferLayout {
                array_stride: 24,
                step_mode: w::VertexStepMode::Vertex,
                attributes: &near_attrs,
            },
            instances::layout(),
        ];
        let far_layout = [w::VertexBufferLayout {
            array_stride: 16,
            step_mode: w::VertexStepMode::Vertex,
            attributes: &far_attrs,
        }];
        let make_pipeline = |format: w::TextureFormat,
                             vertex: &str,
                             fragment: &str,
                             layout: Option<&w::PipelineLayout>| {
            let far = vertex == "distant";
            device.create_render_pipeline(&w::RenderPipelineDescriptor {
                label: Some(if far { "Horizon" } else { "Street scene" }),
                layout,
                vertex: w::VertexState {
                    module: &shader,
                    entry_point: Some(vertex),
                    compilation_options: Default::default(),
                    buffers: if far { &far_layout } else { &near_layout },
                },
                primitive: Default::default(),
                depth_stencil: Some(w::DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: true,
                    depth_compare: w::CompareFunction::Greater,
                    stencil: Default::default(),
                    bias: Default::default(),
                }),
                multisample: Default::default(),
                fragment: Some(w::FragmentState {
                    module: &shader,
                    entry_point: Some(fragment),
                    compilation_options: Default::default(),
                    targets: &[Some(format.into())],
                }),
                multiview: None,
                cache: None,
            })
        };
        let camera = device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: (16 * UNIFORMS) as u64,
            usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let pipeline = make_pipeline(COLOR, "vertex", "fragment", None);
        // A dedicated sky fragment avoids running the full material shader
        // on the background triangle. Reuse the existing texture bindings.
        let layout = device.create_pipeline_layout(&w::PipelineLayoutDescriptor {
            label: Some("Shared city and horizon resources"),
            bind_group_layouts: &[
                &pipeline.get_bind_group_layout(0),
                &pipeline.get_bind_group_layout(1),
                &pipeline.get_bind_group_layout(2),
            ],
            push_constant_ranges: &[],
        });
        let sky_pipeline = make_pipeline(COLOR, "vertex", "sky_fragment", Some(&layout));
        let model_pipeline = make_pipeline(COLOR, "model_vertex", "fragment", Some(&layout));
        let solid_pipeline =
            make_pipeline(COLOR, "building_vertex", "solid_fragment", Some(&layout));
        let distant_pipeline = make_pipeline(COLOR, "distant", "distant_fragment", Some(&layout));
        let hdr_pipelines = [
            ("vertex", "fragment"),
            ("vertex", "sky_fragment"),
            ("model_vertex", "fragment"),
            ("building_vertex", "solid_fragment"),
            ("distant", "distant_fragment"),
        ]
        .map(|(v, f)| make_pipeline(HDR, v, f, Some(&layout)));
        let (min, max) = city.bounds();
        let ([width, height], pixels) = city
            .atlas
            .as_ref()
            .map(|a| (city.network_size(), a.network.as_slice()))
            .unwrap_or(([1, 1], &[0]));
        let network = device
            .create_texture_with_data(
                &queue,
                &w::TextureDescriptor {
                    label: Some("Map roads and rails"),
                    dimension: w::TextureDimension::D2,
                    size: w::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    format: w::TextureFormat::R8Unorm,
                    usage: w::TextureUsages::TEXTURE_BINDING,
                    view_formats: &[],
                },
                w::util::TextureDataOrder::LayerMajor,
                pixels,
            )
            .create_view(&Default::default());
        let shadows = shadows::Shadows::new(&device, &shader);
        let transport = transport::Transport::new(&device, &queue, city, &shader, &camera);
        let floods = floodlights::upload(&device, &queue, city);
        let bind_camera = |pipeline: &w::RenderPipeline| {
            device.create_bind_group(&w::BindGroupDescriptor {
                label: None,
                layout: &pipeline.get_bind_group_layout(0),
                entries: &[
                    w::BindGroupEntry {
                        binding: 0,
                        resource: camera.as_entire_binding(),
                    },
                    w::BindGroupEntry {
                        binding: 1,
                        resource: w::BindingResource::TextureView(&network),
                    },
                    w::BindGroupEntry {
                        binding: 2,
                        resource: w::BindingResource::TextureView(&transport.view),
                    },
                    w::BindGroupEntry {
                        binding: 3,
                        resource: w::BindingResource::Sampler(&transport.sampler),
                    },
                    w::BindGroupEntry {
                        binding: 4,
                        resource: w::BindingResource::Sampler(&shadows.sampler),
                    },
                    w::BindGroupEntry {
                        binding: 5,
                        resource: w::BindingResource::TextureView(&shadows.layers[0].view),
                    },
                    w::BindGroupEntry {
                        binding: 6,
                        resource: w::BindingResource::TextureView(&shadows.layers[1].view),
                    },
                    w::BindGroupEntry {
                        binding: 7,
                        resource: w::BindingResource::TextureView(&shadows.layers[2].view),
                    },
                    w::BindGroupEntry {
                        binding: 8,
                        resource: w::BindingResource::TextureView(&shadows.layers[3].view),
                    },
                    w::BindGroupEntry {
                        binding: 9,
                        resource: floods.data.as_entire_binding(),
                    },
                    w::BindGroupEntry {
                        binding: 10,
                        resource: w::BindingResource::TextureView(&floods.atlas),
                    },
                    w::BindGroupEntry {
                        binding: 11,
                        resource: w::BindingResource::TextureView(&floods.river),
                    },
                ],
            })
        };
        let scene = bind_camera(&pipeline);
        let paint = device.create_texture(&w::TextureDescriptor {
            label: Some("Street markings"),
            size: w::Extent3d {
                width: streets::SIDE,
                height: streets::SIDE,
                depth_or_array_layers: 1,
            },
            dimension: w::TextureDimension::D2,
            mip_level_count: 1,
            sample_count: 1,
            format: COLOR,
            usage: w::TextureUsages::TEXTURE_BINDING | w::TextureUsages::COPY_DST,
            view_formats: &[],
        });

        let paint_group = device.create_bind_group(&w::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(2),
            entries: &[
                w::BindGroupEntry {
                    binding: 0,
                    resource: w::BindingResource::TextureView(
                        &paint.create_view(&Default::default()),
                    ),
                },
                w::BindGroupEntry {
                    binding: 1,
                    resource: w::BindingResource::TextureView(&tiles),
                },
                w::BindGroupEntry {
                    binding: 2,
                    resource: w::BindingResource::Sampler(&sampler),
                },
            ],
        });
        let mut horizon = Vec::new();
        let mut horizon_bytes = 0;
        city.visit_horizon(|id, v, i| {
            let buffer = |contents: &[u8], usage| {
                device.create_buffer_init(&w::util::BufferInitDescriptor {
                    label: None,
                    contents,
                    usage,
                })
            };
            let mut min = Vec3::splat(f32::INFINITY);
            let mut max = -min;
            for xyz in v.as_chunks::<16>().0 {
                let p = Vec3::from_array(bytemuck::pod_read_unaligned(&xyz[..12]));
                min = min.min(p);
                max = max.max(p);
            }
            horizon_bytes += v.len() + i.len();
            horizon.push(DistantMesh {
                id,
                centre: (min + max) * 0.5,
                extents: (max - min) * 0.5,
                vertices: buffer(v, w::BufferUsages::VERTEX),
                indices: buffer(i, w::BufferUsages::INDEX),
                count: (i.len() / 4) as u32,
            });
        })?;
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let info = adapter.get_info();
        let mut r = Self {
            vehicle: None,
            model: Model::Car,
            vehicle_frame: None,
            landmarks: landmarks::Library::new(&device, city),
            models: instances::Library::new(&device, &city.models, street_detail, &sections),
            device,
            queue,
            gpu: format!("{} · {:?}", info.name, info.backend),
            pipeline,
            hdr_pipelines,
            model_pipeline,
            sky_pipeline,
            solid_pipeline,
            distant_pipeline,
            horizon,
            horizon_bytes,
            network_bytes: pixels.len() + city.models.iter().map(Vec::len).sum::<usize>(),
            map: [0., 1., 0., 1.],
            lens: None,
            travel_fov: 1.06,
            map_area: [min.x, min.y, max.x - min.x, max.y - min.y],
            camera,
            scene,
            paint,
            street_detail,
            material_bytes,
            shadows,
            transport,
            flood_bytes: floods.bytes,
            has_flood_atlas: floods.baked,
            shadows_on: true,
            adapt_seconds: None,
            static_view: true,
            exposure: 1.,
            sky: crate::daylight::Sky::at(crate::daylight::Clock::default().utc),
            quality: [2.; 4],
            timings,
            post,
            post_extended,
            headroom: 1.,
            bright,
            reduce,
            expand,
            atmosphere: [2, 2],
            effects: [2., 2., 2., 2.],
            paint_group,
            pending_paint: None,
            paint_area: [0.; 4],
            sampler,
            meshes: BTreeMap::new(),
            portals: city.cutouts(),
            centres: HashMap::new(),
            span: city.grid.span as f32,
        };
        anyhow::ensure!(
            r.portals.len() <= 16,
            "Too many overlapping street cutouts for format 1"
        );
        // Untagged girders have no rooms or masonry courses. Restrict this
        // distinction to the bridge mesh, including outside the tile grid.
        let mut bridges = city.bridges()?;
        for v in bridges.as_chunks_mut::<{ size_of::<Vertex>() }>().0 {
            if v[15] == 0 {
                v[15] = (-14_i8) as u8;
            }
        }
        r.upload(-1, bridges, &[], &[255; 4], 1);
        // Sky triangle at far depth. Use the same projection uniform to
        // keep the horizon fixed as the camera changes pitch.
        let sky = [[-1., -1.], [3., -1.], [-1., 3.]].map(|uv| Vertex {
            xyz: [uv[0], uv[1], 0.],
            color: 102 << 24,
            uv,
        });
        r.upload(
            SKY_ID,
            bytemuck::cast_slice(&sky).to_vec(),
            &[],
            &[255; 4],
            1,
        );
        if city.extension > 0. {
            let g = &city.grid;
            let width = g.cols as usize * g.span;
            let cols = width.div_ceil(12) as u32;
            let rows = (city.extension / 12.).ceil() as u32;
            let mut bank = vec![];
            for j in 0..=rows {
                for i in 0..=cols {
                    let x = g.west + width as f32 * i as f32 / cols as f32;
                    let z = g.north - city.extension * (1. - j as f32 / rows as f32);
                    let value = city.water_at(Vec2::new(x, z));
                    let h = if value < 64 { f32::from(value) } else { 0. };
                    let color = if value >= 208 { 101 << 24 } else { 0x717d56 };
                    bank.push(Vertex {
                        xyz: [x, h, z],
                        color,
                        uv: [0.; 2],
                    });
                }
            }
            let (idx, patches) = terrain::grid(&bank, 0, cols, rows);
            let mut mesh =
                r.uploader()
                    .mesh(bytemuck::cast_slice(&bank).to_vec(), &idx, &[255; 4], 1);
            mesh.patches = patches;
            r.meshes.insert(-2, mesh);
        }
        Ok(r)
    }
    pub(crate) fn uploader(&self) -> Uploader {
        Uploader {
            device: self.device.clone(),
            queue: self.queue.clone(),
            layout: self.pipeline.get_bind_group_layout(1),
            shadow_layout: self.shadows.near.get_bind_group_layout(1),
            street_detail: self.street_detail,
            sections: self.models.sections,
            model_extents: self.models.extents.clone(),
            local_only: self.transport.area[2] == 0.,
            sampler: self.sampler.clone(),
        }
    }
    fn upload(&mut self, id: i32, bytes: Vec<u8>, indices: &[u32], rgba: &[u8], width: u32) {
        self.meshes
            .insert(id, self.uploader().mesh(bytes, indices, rgba, width));
    }
    pub fn add(&mut self, city: &City, id: i32, t: &mut Tile) {
        let mesh = self.uploader().prepare(city, t);
        self.install(id, t, mesh);
    }
    pub(crate) fn install(&mut self, id: i32, t: &Tile, mesh: Mesh) {
        self.centres
            .insert(id, t.origin + Vec2::splat(self.span * 0.5));
        self.invalidate_shadow(id);
        self.meshes.insert(id, mesh);
    }
    pub fn retain(&mut self, tiles: &HashMap<i32, Tile>) {
        for id in self
            .centres
            .keys()
            .filter(|id| !tiles.contains_key(id))
            .copied()
            .collect::<Vec<_>>()
        {
            self.invalidate_shadow(id);
        }
        self.centres.retain(|id, _| tiles.contains_key(id));
        self.meshes
            .retain(|&id, _| id < 0 || tiles.contains_key(&id));
    }
    pub fn paint(&mut self, patch: streets::Patch) {
        self.pending_paint = Some(patch);
    }
    pub fn memory(&self, frame: &Frame) -> usize {
        (streets::SIDE * streets::SIDE * 4) as usize
            + self.material_bytes
            + self.landmarks.bytes
            + shadows::BYTES
            + self.transport.bytes
            + self.flood_bytes
            + frame.highlights.get().map_or(0, |b| b.bytes)
            + self.network_bytes
            + self.horizon_bytes
            + self.meshes.values().map(|m| m.bytes).sum::<usize>()
            + (frame.size[0]
                * frame.size[1]
                * (12 + 4 * u32::from(frame.hdr) + 4 * u32::from(frame.extended)))
                as usize
    }
    pub fn draw(
        &mut self,
        frame: &Frame,
        eye: Vec3,
        dir: Vec3,
        range: f32,
        detail: f32,
        encoder: &mut w::CommandEncoder,
    ) -> usize {
        // Keep the new texture and its world coordinates in the same
        // submission, even if a surface resize interrupted the last draw.
        if let Some(patch) = self.pending_paint.take() {
            encoder.copy_buffer_to_texture(
                w::TexelCopyBufferInfo {
                    buffer: &patch.pixels,
                    layout: w::TexelCopyBufferLayout {
                        offset: 0,
                        bytes_per_row: Some(streets::SIDE * 4),
                        rows_per_image: None,
                    },
                },
                self.paint.as_image_copy(),
                self.paint.size(),
            );
            self.paint_area = [patch.centre.x, patch.centre.y, patch.width, 0.];
        }
        // Reversed floating-point depth keeps centimetre-scale trim distinct
        // across the view range. Translate before projection in the shader.
        let mut view = Mat4::look_to_rh(Vec3::ZERO, dir, Vec3::Y);
        if self.model == Model::Motorbike && self.map[0] == 0. {
            if let Some(ride) = self.vehicle_frame.filter(|f| f.animation[3] > 0.5) {
                // The view matrix is the inverse of the banked rider camera.
                view = Mat4::from_rotation_z(ride.suspension[3]) * view;
            }
        }
        let matrix = Mat4::perspective_rh(
            if self.map[0] > 0. {
                crate::atlas::FOV
            } else if let Some(z) = self.lens {
                crate::phone::fov(z)
            } else {
                self.travel_fov
            },
            frame.size[0] as f32 / frame.size[1] as f32,
            // Visibility is a ground radius. A drone must not clip the city
            // below it when its altitude exceeds that radius.
            range.hypot(eye.y) * 1.12,
            0.14,
        ) * view;
        let mut values = [[0f32; 4]; UNIFORMS];
        values[27] = self.map;
        values[28] = self.map_area;
        values[29] = self.effects;
        values[22] = self.paint_area;
        values[..4].copy_from_slice(&matrix.to_cols_array_2d());
        values[4] = eye.extend(range).into();
        let sky = self.sky;
        let source = if sky.sun.y > 0. { sky.sun } else { sky.moon };
        values[5] = source.extend(detail).into();
        values[30] = sky.sun.extend(sky.lamps).into();
        values[31] = sky.moon.extend(sky.phase).into();
        values[32] = [sky.homes, sky.sidereal, 0., 0.];
        values[33] = self.quality;
        // Metres per pixel at one metre along the view axis.
        let focal = Vec3::new(matrix.x_axis.y, matrix.y_axis.y, matrix.z_axis.y).length();
        values[29][3] = 2. / (frame.size[1] as f32 * focal);
        values[244] = self.transport.area;
        static SIGNAL_CLOCK: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();
        values[247][0] = (SIGNAL_CLOCK
            .get_or_init(std::time::Instant::now)
            .elapsed()
            .as_secs_f64()
            % 40.) as f32;
        if let Some(f) = self.vehicle_frame.filter(|_| self.model != Model::Cycling) {
            values[245] = f
                .body
                .position
                .extend(if self.model == Model::Motorbike {
                    2.
                } else {
                    1.
                })
                .into();
            let axis = Mat4::from_rotation_y(-f.body.yaw)
                * Mat4::from_rotation_x(f.body.pitch + f.suspension[1]);
            values[246] = (-axis.z_axis.truncate()).extend(f.animation[2]).into();
        }
        values[34..38].copy_from_slice(&matrix.inverse().to_cols_array_2d());
        let glow = sky.lamps * f32::from(self.atmosphere[1]) * 0.5;
        let post = frame.hdr
            || self.map[0] < 2.
                && (self.effects[0] > 1.
                    || self.effects[1] >= 2.
                    || (self.shadows_on && self.effects[2] >= 3. && sky.sun.y > 0.)
                    || glow > 0.);
        values[38] = [
            frame.size[0] as f32,
            frame.size[1] as f32,
            // 0 direct, 1 legacy effects, 2 HDR to SDR, 2 + headroom for extended display.
            if frame.extended {
                // Keep the physical multiplier for Stats. Only the shader uses
                // the square-law scale of the authored colours.
                let encoded = 1.055 * self.headroom.clamp(1., 8.).powf(1. / 2.4) - 0.055;
                2. + encoded * encoded
            } else if frame.hdr {
                2.
            } else if post {
                1.
            } else {
                0.
            },
            0.,
        ];
        values[6..6 + self.portals.len()].copy_from_slice(&self.portals);
        // Keep the shadow atlas over the buildings being examined as
        // the map zooms, instead of following the camera up into the sky.
        let shadow_centre = if self.map[0] == 1. {
            eye + dir * ((self.map[2] - eye.y) / dir.y)
        } else if eye.y > 180. && dir.y < -0.12 {
            eye + dir * ((eye.y - 100.) / -dir.y).min((eye.y - 180.) * 1.85)
        } else {
            eye
        };
        values[39] = [
            f32::from(self.atmosphere[0]) * 0.5,
            glow,
            sky.evening,
            eye.distance(shadow_centre),
        ];
        if sky.lamps > 0.
            && self.quality[2] > 0.
            && self.map[0] < 2.
            && (eye.distance(shadow_centre) < 400. || self.transport.area[2] == 0.)
        {
            let mut nearby = Vec::new();
            let count = (self.quality[2] as usize * 32).min(96);
            for lamp in self
                .transport
                .nearby(shadow_centre)
                .chain(self.meshes.values().flat_map(|m| &m.lamps))
            {
                let delta = lamp.position - shadow_centre;
                let d = delta.length_squared();
                if d < 250. * 250. && (self.map[0] > 0. || delta.dot(dir) > -18.) {
                    nearby.push((d, lamp));
                }
            }
            nearby.sort_unstable_by(|a, b| {
                a.0.total_cmp(&b.0)
                    .then(a.1.position.x.total_cmp(&b.1.position.x))
            });
            let limit = nearby.get(count).map_or(250., |q| q.0.sqrt());
            for (i, (d, lamp)) in nearby.iter().take(count).enumerate() {
                values[40 + i * 2] = lamp
                    .position
                    .extend(((limit - d.sqrt()) / 15.).clamp(0., 1.))
                    .into();
                values[41 + i * 2] = lamp.mask;
            }
            values[32][2] = nearby.len().min(count) as f32;
            values[32][3] = limit + 16. + eye.distance(shadow_centre);
        }
        // Adapt to local light sources with no extra GPU readback. A still
        // capture uses the viewfinder exposure even if tiles arrive late.
        let close = if values[32][2] > 0. {
            let delta = Vec3::from_slice(&values[40]) - eye;
            (1. - delta.length() / 24.).clamp(0., 1.)
        } else {
            0.
        };
        let target = 1. + sky.lamps * (0.28 - 0.57 * close);
        self.exposure = match self.adapt_seconds {
            Some(dt) => self.exposure + (target - self.exposure) * (1. - (-dt * 2.5).exp()),
            None => target,
        };
        values[38][3] = self.exposure;
        self.update_shadow(shadow_centre, &mut values, encoder);
        if let Some(f) = self.vehicle_frame {
            if self
                .vehicle
                .as_ref()
                .is_none_or(|v| v.model != self.model || v.extended != frame.extended)
            {
                self.vehicle = Some(vehicle::Vehicle::new(
                    &self.device,
                    self.model,
                    frame.extended,
                ));
            }
            if self.model != Model::Cycling {
                self.capture_streets(f, values, encoder);
            }
        } else {
            self.vehicle = None;
        }
        self.queue
            .write_buffer(&self.camera, 0, bytemuck::cast_slice(&values));
        let [pipeline, sky_pipeline, model_pipeline, solid_pipeline, distant_pipeline] =
            if frame.hdr {
                self.hdr_pipelines.each_ref()
            } else {
                [
                    &self.pipeline,
                    &self.sky_pipeline,
                    &self.model_pipeline,
                    &self.solid_pipeline,
                    &self.distant_pipeline,
                ]
            };
        let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
            label: None,
            color_attachments: &[Some(w::RenderPassColorAttachment {
                view: if post {
                    &frame.intermediate
                } else {
                    &frame.view
                },
                resolve_target: None,
                ops: w::Operations {
                    load: w::LoadOp::Clear(w::Color {
                        r: 0.79,
                        g: 0.841,
                        b: 0.86,
                        a: 1.,
                    }),
                    store: w::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                view: &frame.depth,
                depth_ops: Some(w::Operations {
                    load: w::LoadOp::Clear(0.),
                    store: if post {
                        w::StoreOp::Store
                    } else {
                        w::StoreOp::Discard
                    },
                }),
                stencil_ops: None,
            }),
            timestamp_writes: self.timings.pass(1),
            occlusion_query_set: None,
        });
        let frustum = Frustum::new(matrix, range);
        pass.set_pipeline(pipeline);
        pass.set_bind_group(0, &self.scene, &[]);
        pass.set_bind_group(2, &self.paint_group, &[]);
        for (id, mesh) in &self.meshes {
            let mut count = mesh.original;
            if let Some(centre) = self.centres.get(id) {
                let delta = Vec3::new(centre.x, 175., centre.y) - eye;
                let half = self.span * 0.5 + 120.;
                if self.quality[3] > 1.
                    && self.map[0] < 2.
                    && delta.x.abs().max(delta.z.abs()) < half + 165.
                {
                    count = mesh.count;
                }
                if self.map[1] == 1. && !frustum.visible(delta, Vec3::new(half, 430., half)) {
                    continue;
                }
            }
            pass.set_bind_group(1, &mesh.map, &[]);
            pass.set_vertex_buffer(0, mesh.vertices.slice(..));
            pass.set_vertex_buffer(1, self.models.identity.slice(..));
            if self.map[0] < 2. || self.map[0] >= 4. || *id < 0 {
                if *id == SKY_ID {
                    pass.set_pipeline(sky_pipeline);
                    pass.draw(0..mesh.count, 0..1);
                    pass.set_pipeline(pipeline);
                } else if *id < 0 {
                    pass.draw(0..mesh.count, 0..1);
                } else {
                    // Draw sculpted fronts before the windows they cover, so
                    // early depth rejection can skip the original room shader.
                    let landmarks =
                        self.quality[3] > 1. && self.map[0] < 2. && self.landmarks.has_cell(*id);
                    if mesh.solid > 0 || landmarks {
                        pass.set_pipeline(solid_pipeline);
                        if landmarks {
                            self.landmarks.draw(&mut pass, *id, |centre, half| {
                                frustum.visible(centre - eye, half)
                            });
                            pass.set_vertex_buffer(0, mesh.vertices.slice(..));
                        }
                        if self.map[1] == 1. {
                            mesh.draw_city(&mut pass, &frustum, eye, 0..1);
                        } else {
                            pass.draw(0..mesh.solid, 0..1);
                        }
                        pass.set_pipeline(pipeline);
                    }
                    if mesh.solid < count {
                        if self.map[1] == 1. {
                            let end = if count > mesh.original { 3 } else { 2 };
                            mesh.draw_city(&mut pass, &frustum, eye, 1..end);
                        } else {
                            pass.draw(mesh.solid..count, 0..1);
                        }
                    }
                }
            }
            if let Some((index, count)) = &mesh.indices {
                pass.set_index_buffer(index.slice(..), w::IndexFormat::Uint32);
                if self.map[1] == 1. && !mesh.patches.is_empty() {
                    terrain::visible(&mesh.patches, &frustum, eye, |range| {
                        pass.draw_indexed(range, 0, 0..1)
                    });
                } else {
                    pass.draw_indexed(0..*count, 0, 0..1);
                }
            }
            if self.map[0] < 2. || self.map[0] >= 4. {
                if let Some(instances) = &mesh.instances {
                    pass.set_pipeline(model_pipeline);
                    self.models.draw(
                        &mut pass,
                        instances,
                        Vec2::new(shadow_centre.x, shadow_centre.z),
                        instances::Detail {
                            distance: detail,
                            leaves: self.quality[3] > 1.
                                && self.quality[0] > 1.
                                && self.map[0] < 2.,
                            profiles: self.quality[3] > 1. && self.map[0] < 2.,
                        },
                        |p, half| self.map[1] != 1. || frustum.visible(p - eye, half),
                    );
                    pass.set_pipeline(pipeline);
                }
            }
        }
        // A cell is represented once. Replace the coarse mesh atomically
        // when its textured terrain and full building geometry are ready.
        pass.set_pipeline(distant_pipeline);
        let mut drawn = 0;
        for mesh in &self.horizon {
            if self.meshes.contains_key(&mesh.id)
                || !frustum.visible(
                    mesh.centre - eye,
                    mesh.extents + Vec3::Y * (self.map[1] - 1.) * 600.,
                )
            {
                continue;
            }
            pass.set_vertex_buffer(0, mesh.vertices.slice(..));
            pass.set_index_buffer(mesh.indices.slice(..), w::IndexFormat::Uint32);
            pass.draw_indexed(0..mesh.count, 0, 0..1);
            drawn += 1;
        }
        if self.map[0] < 2. && sky.lamps > 0. && self.quality[2] > 0. {
            self.transport.draw(&mut pass, eye, &frustum, frame.hdr);
        }
        if !post {
            if let (Some(f), Some(vehicle)) = (self.vehicle_frame, &self.vehicle) {
                vehicle.draw(&self.queue, &mut pass, f, matrix, eye, sky.sun);
            }
        }
        drop(pass);
        if post {
            let highlights = if glow > 0. {
                let pyramid = frame
                    .highlights
                    .get_or_init(|| bloom::Pyramid::new(&self.device, frame.size));
                self.bloom(encoder, &frame.intermediate, pyramid);
                &pyramid.levels[0]
            } else {
                &frame.intermediate
            };
            let resolve_pipeline = if frame.extended {
                &self.post_extended
            } else {
                &self.post
            };
            let group = self.device.create_bind_group(&w::BindGroupDescriptor {
                label: None,
                layout: &resolve_pipeline.get_bind_group_layout(0),
                entries: &[
                    w::BindGroupEntry {
                        binding: 0,
                        resource: self.camera.as_entire_binding(),
                    },
                    w::BindGroupEntry {
                        binding: 1,
                        resource: w::BindingResource::TextureView(&frame.intermediate),
                    },
                    w::BindGroupEntry {
                        binding: 2,
                        resource: w::BindingResource::TextureView(&frame.depth),
                    },
                    w::BindGroupEntry {
                        binding: 3,
                        resource: w::BindingResource::TextureView(highlights),
                    },
                    w::BindGroupEntry {
                        binding: 4,
                        resource: w::BindingResource::Sampler(&self.sampler),
                    },
                ],
            });
            let mut resolve = encoder.begin_render_pass(&w::RenderPassDescriptor {
                label: Some("Bounce and reflections"),
                color_attachments: &[Some(w::RenderPassColorAttachment {
                    view: &frame.view,
                    resolve_target: None,
                    ops: w::Operations {
                        load: w::LoadOp::Clear(w::Color::BLACK),
                        store: w::StoreOp::Store,
                    },
                })],
                timestamp_writes: self.timings.pass(2),
                ..Default::default()
            });
            resolve.set_pipeline(resolve_pipeline);
            resolve.set_bind_group(0, &group, &[]);
            resolve.draw(0..3, 0..1);
            drop(resolve);
            // The contact shadow is a transparent quad. Keep it and the
            // moving body out of screen-space ray and bounce samples.
            // Retain city depth so buildings still occlude the vehicle.
            if let (Some(f), Some(vehicle)) = (self.vehicle_frame, &self.vehicle) {
                let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
                    label: Some("Vehicle over resolved street"),
                    color_attachments: &[Some(w::RenderPassColorAttachment {
                        view: &frame.view,
                        resolve_target: None,
                        ops: w::Operations {
                            load: w::LoadOp::Load,
                            store: w::StoreOp::Store,
                        },
                    })],
                    depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                        view: &frame.depth,
                        depth_ops: Some(w::Operations {
                            load: w::LoadOp::Load,
                            store: w::StoreOp::Discard,
                        }),
                        stencil_ops: None,
                    }),
                    ..Default::default()
                });
                vehicle.draw(&self.queue, &mut pass, f, matrix, eye, sky.sun);
            }
        }
        drawn
    }
    // A screenshot cannot establish that extended highlights survived. Run
    // the actual final transfer twice and inspect positive IEEE half values,
    // whose bit patterns are ordered from black through and above white.
    pub fn check_output(&self) -> Result<()> {
        let shader = self.device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("Brightness ramp"),
            source: w::ShaderSource::Wgsl(concat!(
                include_str!("../../../shared/shaders/output.wgsl"),"\n",include_str!("bounce.wgsl"),
                "\n@fragment fn ramp(@builtin(position) p:vec4f)->@location(0) vec4f {return finish(vec3f(floor(p.x)*.25));}"
            ).into())
        });
        for extended in [false, true] {
            let target = Frame::with_output(&self.device, [17, 1], true, extended);
            let pipeline = self
                .device
                .create_render_pipeline(&w::RenderPipelineDescriptor {
                    label: Some("Check output transfer"),
                    layout: None,
                    vertex: w::VertexState {
                        module: &shader,
                        entry_point: Some("screen"),
                        buffers: &[],
                        compilation_options: Default::default(),
                    },
                    fragment: Some(w::FragmentState {
                        module: &shader,
                        entry_point: Some("ramp"),
                        targets: &[Some(target.color.format().into())],
                        compilation_options: Default::default(),
                    }),
                    primitive: Default::default(),
                    depth_stencil: None,
                    multisample: Default::default(),
                    multiview: None,
                    cache: None,
                });
            let group = self.device.create_bind_group(&w::BindGroupDescriptor {
                layout: &pipeline.get_bind_group_layout(0),
                label: None,
                entries: &[w::BindGroupEntry {
                    binding: 0,
                    resource: self.camera.as_entire_binding(),
                }],
            });
            let mut u = [[0f32; 4]; 40];
            u[38][2] = if extended { 6. } else { 2. };
            self.queue
                .write_buffer(&self.camera, 0, bytemuck::cast_slice(&u));
            let mut enc = self.device.create_command_encoder(&Default::default());
            let mut pass = enc.begin_render_pass(&w::RenderPassDescriptor {
                color_attachments: &[Some(w::RenderPassColorAttachment {
                    view: &target.view,
                    resolve_target: None,
                    ops: Default::default(),
                })],
                ..Default::default()
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
            drop(pass);
            self.queue.submit([enc.finish()]);
            if extended {
                let (buf, _) = self.read_rows(&target.color, 8)?;
                let pixels = buf.slice(..).get_mapped_range();
                let levels: Vec<_> = pixels[..17 * 8]
                    .as_chunks::<8>()
                    .0
                    .iter()
                    .map(|p| u16::from_le_bytes([p[0], p[1]]))
                    .collect();
                anyhow::ensure!(
                    levels[0] == 0
                        && levels.windows(2).all(|p| p[1] > p[0])
                        && levels[16] > 0x3c00
                        && levels[16] < 0x7c00,
                    "HDR ramp clipped: {levels:?}"
                );
            } else {
                let rgb = self.read_rgb(&target)?;
                anyhow::ensure!(
                    rgb[0] == 0
                        && rgb[12] < rgb[24]
                        && rgb[24] < rgb[48]
                        && rgb[48] < 255
                        && rgb.windows(4).all(|p| p[3] >= p[0]),
                    "SDR shoulder clipped: {rgb:?}"
                );
            }
        }
        println!("SDR and extended brightness ramps passed");
        Ok(())
    }
    // Read back an actual off-screen GPU render for repeatable visual checks.
    pub fn read_rgb(&self, frame: &Frame) -> Result<Vec<u8>> {
        self.read_texture(&frame.color)
    }
    fn read_rows(&self, color: &w::Texture, stride: u32) -> Result<(w::Buffer, usize)> {
        let (width, height) = (color.width(), color.height());
        let row = (width * stride).next_multiple_of(256);
        let buf = self.device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: u64::from(row * height),
            usage: w::BufferUsages::COPY_DST | w::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        let mut enc = self.device.create_command_encoder(&Default::default());
        enc.copy_texture_to_buffer(
            color.as_image_copy(),
            w::TexelCopyBufferInfo {
                buffer: &buf,
                layout: w::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(row),
                    rows_per_image: None,
                },
            },
            color.size(),
        );
        self.queue.submit([enc.finish()]);
        let (tx, rx) = std::sync::mpsc::channel();
        buf.slice(..).map_async(w::MapMode::Read, move |result| {
            let _ = tx.send(result);
        });
        self.device.poll(w::Maintain::Wait);
        rx.recv().context("GPU readback")??;
        Ok((buf, row as usize))
    }
    pub fn read_texture(&self, color: &w::Texture) -> Result<Vec<u8>> {
        anyhow::ensure!(color.format() != HDR, "Use the SDR output for photos");
        let (width, height) = (color.width(), color.height());
        let (buf, row) = self.read_rows(color, 4)?;
        let mut data = Vec::with_capacity((width * height * 3) as usize);
        for line in buf.slice(..).get_mapped_range().chunks(row) {
            for p in line[..width as usize * 4].as_chunks::<4>().0 {
                if matches!(
                    color.format(),
                    w::TextureFormat::Bgra8Unorm | w::TextureFormat::Bgra8UnormSrgb
                ) {
                    data.extend_from_slice(&[p[2], p[1], p[0]]);
                } else {
                    data.extend_from_slice(&p[..3]);
                }
            }
        }
        Ok(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn solid_split_preserves_order_and_triangle_payloads() {
        let triangles = [-1i8, 65, -3, -11, 0, -2, 100, -15, 11, -4].map(|style| {
            let mut tri = [style as u8; 72];
            tri[71] = 42;
            tri
        });
        let mut data = triangles.concat();
        assert_eq!(split_solids(&mut data), 18);
        let expected = [1, 3, 5, 7, 8, 9, 0, 2, 4, 6]
            .map(|i| triangles[i])
            .concat();
        assert_eq!(data, expected);
        assert_eq!(split_solids(&mut []), 0);
    }
    #[test]
    fn long_view_keeps_edge_tiles_and_culls_behind() {
        let view = Frustum::new(Mat4::perspective_rh(1.06, 1.6, 13440., 0.14), 12000.);
        let extent = Vec3::splat(313.);
        assert!(view.visible(Vec3::new(0., 0., -12200.), extent));
        assert!(!view.visible(Vec3::new(0., 0., -12400.), extent));
        assert!(!view.visible(Vec3::new(0., 0., 800.), extent));
        assert!(!view.visible(Vec3::new(6000., 0., -2000.), extent));
        assert!(view.visible(Vec3::ZERO, extent));
    }
}
