use super::{w, DeviceExt, Model, COLOR, DEPTH};
use edinmap_travel::Frame;
use glam::{Mat4, Vec3};
#[derive(serde::Deserialize)]
struct Mesh {
    vertices: Vec<f32>,
    indices: Vec<u32>,
    #[serde(default)]
    cabin: [u32; 2],
}
pub(super) struct Vehicle {
    pub(super) model: Model,
    pub(super) extended: bool,
    pipeline: w::RenderPipeline,
    group: w::BindGroup,
    params: w::Buffer,
    vertices: w::Buffer,
    indices: w::Buffer,
    count: u32,
    cabin: [u32; 2],
    probe: Option<Probe>,
}
impl Vehicle {
    pub(super) fn new(device: &w::Device, model: Model, extended: bool) -> Self {
        let (source, input) = match model {
            Model::Cycling => (
                include_str!("../../../../shared/shaders/cycling.wgsl"),
                "Out",
            ),
            Model::Motorbike => (
                include_str!("../../../../shared/shaders/motorbike.wgsl"),
                "Out",
            ),
            Model::Car => (edinmap_travel::car::SHADER, "Output"),
        };
        // The body is drawn over the resolved street, after tone mapping.
        let code = if extended {
            let transfer = include_str!("../../../../shared/shaders/output.wgsl");
            format!("{source}\n{transfer}\n@fragment fn linear_vehicle(in:{input})->@location(0) vec4f {{
                let c=vehicleColour(in);
                return vec4f(srgbLinear(max(c.rgb,vec3f(0.))),c.a);
            }}").into()
        } else {
            source.into()
        };
        let module = device.create_shader_module(w::ShaderModuleDescriptor {
            label: Some("Travel model"),
            source: w::ShaderSource::Wgsl(code),
        });
        let pipeline = device.create_render_pipeline(&w::RenderPipelineDescriptor {
            label: Some("Travel model"),
            layout: None,
            vertex: w::VertexState {
                module: &module,
                entry_point: Some("vertex"),
                compilation_options: Default::default(),
                buffers: &[w::VertexBufferLayout {
                    array_stride: 40,
                    step_mode: w::VertexStepMode::Vertex,
                    attributes: &w::vertex_attr_array![0=>Float32x3,1=>Float32x3,2=>Float32x4],
                }],
            },
            fragment: Some(w::FragmentState {
                module: &module,
                entry_point: Some(if extended {
                    "linear_vehicle"
                } else {
                    "fragment"
                }),
                compilation_options: Default::default(),
                targets: &[Some(w::ColorTargetState {
                    format: if extended { super::HDR } else { COLOR },
                    blend: Some(w::BlendState::ALPHA_BLENDING),
                    write_mask: w::ColorWrites::ALL,
                })],
            }),
            primitive: Default::default(),
            depth_stencil: Some(w::DepthStencilState {
                format: DEPTH,
                depth_write_enabled: true,
                depth_compare: w::CompareFunction::Greater,
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview: None,
            cache: None,
        });
        let params = device.create_buffer(&w::BufferDescriptor {
            label: None,
            size: 224,
            usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let probe = (model != Model::Cycling).then(|| Probe::new(device));
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let entries = if let Some(probe) = &probe {
            vec![
                w::BindGroupEntry {
                    binding: 0,
                    resource: params.as_entire_binding(),
                },
                w::BindGroupEntry {
                    binding: 1,
                    resource: w::BindingResource::TextureView(&probe.cube),
                },
                w::BindGroupEntry {
                    binding: 3,
                    resource: w::BindingResource::TextureView(&probe.rear),
                },
                w::BindGroupEntry {
                    binding: 2,
                    resource: w::BindingResource::Sampler(&sampler),
                },
            ]
        } else {
            vec![w::BindGroupEntry {
                binding: 0,
                resource: params.as_entire_binding(),
            }]
        };
        let group = device.create_bind_group(&w::BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        let mesh: Mesh = serde_json::from_str(match model {
            Model::Cycling => include_str!("../../../../shared/models/cycling/cyclist.json"),
            Model::Motorbike => include_str!("../../../../shared/models/motorbike/motorbike.json"),
            Model::Car => edinmap_travel::car::MESH,
        })
        .expect("Blender export");
        let upload = |contents: &[u8], usage| {
            device.create_buffer_init(&w::util::BufferInitDescriptor {
                label: None,
                usage,
                contents,
            })
        };
        Self {
            model,
            extended,
            pipeline,
            probe,
            params,
            group,
            vertices: upload(
                bytemuck::cast_slice(&mesh.vertices),
                w::BufferUsages::VERTEX,
            ),
            indices: upload(bytemuck::cast_slice(&mesh.indices), w::BufferUsages::INDEX),
            count: mesh.indices.len() as u32,
            cabin: mesh.cabin,
        }
    }
    pub(super) fn draw(
        &self,
        queue: &w::Queue,
        pass: &mut w::RenderPass,
        frame: Frame,
        matrix: Mat4,
        eye: Vec3,
        sun: Vec3,
    ) {
        let body = frame.body;
        let mut values = [[0.; 4]; 14];
        values[..4].copy_from_slice(&matrix.to_cols_array_2d());
        values[4..8].copy_from_slice(
            &(Mat4::from_rotation_y(-body.yaw) * Mat4::from_rotation_x(body.pitch))
                .to_cols_array_2d(),
        );
        values[8] = (body.position - eye).extend(frame.speed).into();
        values[9] = frame.animation;
        values[10] = sun.extend(0.).into();
        values[11] = [frame.rpm, frame.gear as f32, 0., 0.];
        values[12] = frame.suspension;
        values[13] = frame.wheels;
        queue.write_buffer(&self.params, 0, bytemuck::cast_slice(&values));
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.group, &[]);
        pass.set_vertex_buffer(0, self.vertices.slice(..));
        pass.set_index_buffer(self.indices.slice(..), w::IndexFormat::Uint32);
        pass.draw(0..6, 1..2);
        if self.model != Model::Car || frame.animation[3] > 0.5 {
            pass.draw_indexed(0..self.count, 0, 0..1);
        } else {
            pass.draw_indexed(0..self.cabin[0], 0, 0..1);
            pass.draw_indexed(self.cabin[1]..self.count, 0, 0..1);
        }
    }
}

// World-aligned city probe. Match the web viewer's reversed depth, RH face
// orientations and two-face rolling refresh. All views reuse the loaded tiles.
const SIDE: u32 = 320;
const BYTES: u64 = (super::UNIFORMS * 16) as u64;
struct Probe {
    cube: w::TextureView,
    rear: w::TextureView,
    rear_depth: w::TextureView,
    faces: [w::TextureView; 6],
    depth: w::TextureView,
    scratch: w::Buffer,
    last: Vec3,
    daylight: f32,
    count: usize,
    next: usize,
    pose: [f32; 4],
    quality: [f32; 4],
    remaining: usize,
    last_update: std::time::Instant,
}
impl Probe {
    fn new(device: &w::Device) -> Self {
        let texture = |format, layers, width, height| {
            device.create_texture(&w::TextureDescriptor {
                label: Some("Street reflection"),
                size: w::Extent3d {
                    width,
                    height,
                    depth_or_array_layers: layers,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: w::TextureDimension::D2,
                format,
                usage: w::TextureUsages::RENDER_ATTACHMENT | w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
        };
        let env = texture(COLOR, 6, SIDE, SIDE);
        Self {
            rear: texture(COLOR, 1, 1536, 512).create_view(&Default::default()),
            rear_depth: texture(DEPTH, 1, 1536, 512).create_view(&Default::default()),
            cube: env.create_view(&w::TextureViewDescriptor {
                dimension: Some(w::TextureViewDimension::Cube),
                ..Default::default()
            }),
            faces: std::array::from_fn(|i| {
                env.create_view(&w::TextureViewDescriptor {
                    dimension: Some(w::TextureViewDimension::D2),
                    base_array_layer: i as u32,
                    array_layer_count: Some(1),
                    ..Default::default()
                })
            }),
            depth: texture(DEPTH, 1, SIDE, SIDE).create_view(&Default::default()),
            scratch: device.create_buffer(&w::BufferDescriptor {
                label: None,
                size: BYTES * 8,
                usage: w::BufferUsages::COPY_SRC | w::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            }),
            last: Vec3::splat(f32::INFINITY),
            daylight: -2.,
            count: 0,
            next: 0,
            pose: [0.; 4],
            quality: [0.; 4],
            remaining: 0,
            last_update: std::time::Instant::now(),
        }
    }
}
impl super::Renderer {
    pub(super) fn capture_streets(
        &mut self,
        frame: Frame,
        mut values: [[f32; 4]; super::UNIFORMS],
        encoder: &mut w::CommandEncoder,
    ) {
        let Some(probe) = self.vehicle.as_mut().and_then(|v| v.probe.as_mut()) else {
            return;
        };
        let eye = frame.body.position + Vec3::Y * 1.09;
        let full = eye.distance_squared(probe.last) > 25.
            || (probe.daylight - self.sky.sun.y).abs() > 0.035;
        // A streamed tile may be kilometres away. Refresh in the usual
        // two-face batches on arrival instead of redrawing all six at once.
        // Complete all six faces when stopping. The direction only affects
        // the rear camera. Signals change on whole seconds, and a bounded
        // refresh picks up replacements even if the cell count stays constant.
        let pose = [
            frame.body.yaw,
            frame.body.pitch,
            frame.animation[3],
            values[247][0].floor(),
        ];
        if full
            || probe.count != self.meshes.len()
            || probe.last != eye
            || pose != probe.pose
            || probe.quality != self.quality
            || probe.last_update.elapsed().as_millis() >= 500
        {
            probe.remaining = 6;
            probe.last_update = std::time::Instant::now();
            probe.pose = pose;
            probe.quality = self.quality;
        }
        if probe.remaining == 0 {
            return;
        }
        probe.last = eye;
        probe.count = self.meshes.len();
        probe.daylight = self.sky.sun.y;
        self.queue
            .write_buffer(&probe.scratch, BYTES * 7, bytemuck::cast_slice(&values));
        values[4] = eye.extend(220.).into();
        values[38][0] = SIDE as f32;
        values[38][1] = SIDE as f32;
        values[38][2] = 0.;
        // Match paint.wgsl. The three mirrors share one rear-facing
        // rectilinear image updated every frame, independent of cube refresh.
        let updates = if full { 6 } else { 2 };
        probe.remaining -= updates;
        for j in 0..updates + usize::from(frame.animation[3] > 0.5) {
            let (face, target, depth, matrix) = if j == updates {
                let dir = (Mat4::from_rotation_y(-frame.body.yaw)
                    * Mat4::from_rotation_x(frame.body.pitch + frame.suspension[1]))
                .transform_vector3(Vec3::Z);
                values[38][0] = 1536.;
                values[38][1] = 512.;
                (
                    6,
                    &probe.rear,
                    &probe.rear_depth,
                    Mat4::perspective_rh(2. * (0.88_f32 / 3.).atan(), 3., 200., 0.16)
                        * Mat4::look_to_rh(Vec3::ZERO, dir, Vec3::Y),
                )
            } else {
                let face = probe.next;
                probe.next = (face + 1) % 6;
                let dir = [
                    Vec3::X,
                    Vec3::NEG_X,
                    Vec3::Y,
                    Vec3::NEG_Y,
                    Vec3::NEG_Z,
                    Vec3::Z,
                ][face];
                let up = Vec3::new(0., 1. - dir.y.abs(), dir.y);
                (
                    face,
                    &probe.faces[face],
                    &probe.depth,
                    Mat4::perspective_rh(std::f32::consts::FRAC_PI_2, 1., 200., 0.16)
                        * Mat4::look_to_rh(Vec3::ZERO, dir, up),
                )
            };
            values[..4].copy_from_slice(&matrix.to_cols_array_2d());
            values[34..38].copy_from_slice(&matrix.inverse().to_cols_array_2d());
            let offset = face as u64 * BYTES;
            self.queue
                .write_buffer(&probe.scratch, offset, bytemuck::cast_slice(&values));
            encoder.copy_buffer_to_buffer(&probe.scratch, offset, &self.camera, 0, BYTES);
            let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
                label: Some("Street reflection"),
                color_attachments: &[Some(w::RenderPassColorAttachment {
                    view: target,
                    resolve_target: None,
                    ops: w::Operations {
                        load: w::LoadOp::Clear(w::Color::BLACK),
                        store: w::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                    view: depth,
                    depth_ops: Some(w::Operations {
                        load: w::LoadOp::Clear(0.),
                        store: w::StoreOp::Discard,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            let frustum = super::Frustum::new(matrix, 200.);
            pass.set_bind_group(0, &self.scene, &[]);
            pass.set_bind_group(2, &self.paint_group, &[]);
            pass.set_vertex_buffer(1, self.models.identity.slice(..));
            for (id, mesh) in &self.meshes {
                if *id < 0 && *id != super::SKY_ID {
                    continue;
                }
                if let Some(centre) = self.centres.get(id) {
                    let half = self.span * 0.5 + 10.;
                    if !frustum.visible(
                        Vec3::new(centre.x, 175., centre.y) - eye,
                        Vec3::new(half, 430., half),
                    ) {
                        continue;
                    }
                }
                pass.set_pipeline(if *id == super::SKY_ID {
                    &self.sky_pipeline
                } else {
                    &self.pipeline
                });
                pass.set_bind_group(1, &mesh.map, &[]);
                pass.set_vertex_buffer(0, mesh.vertices.slice(..));
                if *id == super::SKY_ID {
                    pass.draw(0..mesh.original, 0..1);
                } else {
                    mesh.draw_city(&mut pass, &frustum, eye, 0..2);
                }
            }
        }
        encoder.copy_buffer_to_buffer(&probe.scratch, 7 * BYTES, &self.camera, 0, BYTES);
    }
}
