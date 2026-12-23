use super::*;

// Cache the local sun view. Camera rotation does not invalidate it.
const SIDE: u32 = 2048;
const HALF: f32 = 245.;
pub(super) const BYTES: usize = (SIDE * SIDE * 4) as usize;
pub(super) struct Shadows {
    pub view: w::TextureView,
    pub sampler: w::Sampler,
    pipeline: w::RenderPipeline,
    group: w::BindGroup,
    pub(super) cached: Option<Vec3>,
}
impl Shadows {
    pub fn new(device: &w::Device, shader: &w::ShaderModule, camera: &w::Buffer) -> Self {
        let view = device
            .create_texture(&w::TextureDescriptor {
                label: Some("Sun depth"),
                size: w::Extent3d {
                    width: SIDE,
                    height: SIDE,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: w::TextureDimension::D2,
                format: DEPTH,
                usage: w::TextureUsages::RENDER_ATTACHMENT | w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            })
            .create_view(&Default::default());
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            compare: Some(w::CompareFunction::LessEqual),
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let pipeline = device.create_render_pipeline(&w::RenderPipelineDescriptor {
            label: Some("Local shadows"),
            layout: None,
            vertex: w::VertexState {
                module: shader,
                entry_point: Some("sun_vertex"),
                compilation_options: Default::default(),
                buffers: &[
                    w::VertexBufferLayout {
                        array_stride: 24,
                        step_mode: w::VertexStepMode::Vertex,
                        attributes: &w::vertex_attr_array![0=>Float32x3],
                    },
                    instances::layout(),
                ],
            },
            primitive: Default::default(),
            depth_stencil: Some(w::DepthStencilState {
                format: DEPTH,
                depth_write_enabled: true,
                depth_compare: w::CompareFunction::Less,
                stencil: Default::default(),
                bias: w::DepthBiasState {
                    constant: 2,
                    slope_scale: 1.5,
                    clamp: 0.,
                },
            }),
            multisample: Default::default(),
            fragment: None,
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
        Self {
            view,
            sampler,
            pipeline,
            group,
            cached: None,
        }
    }
}
impl Renderer {
    pub(super) fn invalidate_shadow(&mut self, id: i32) {
        if let (Some(origin), Some(centre)) = (self.shadows.cached, self.centres.get(&id)) {
            if centre.distance(Vec2::new(origin.x, origin.z)) < self.span * 0.708 + 500. {
                self.shadows.cached = None;
            }
        }
    }
    pub(super) fn update_shadow(
        &mut self,
        eye: Vec3,
        values: &mut [[f32; 4]; 30],
        encoder: &mut w::CommandEncoder,
    ) {
        if !self.shadows_on {
            return;
        }
        let cache = &mut self.shadows.cached;
        let refresh = cache.is_none_or(|p| p.distance(eye) > 32.);
        if refresh {
            *cache = Some(eye);
        }
        let centre = cache.unwrap();
        let sun = Vec3::from_slice(&values[5]).normalize();
        let matrix = Mat4::orthographic_rh(-HALF, HALF, -HALF, HALF, 1., 1200.)
            * Mat4::look_at_rh(centre + 600. * sun, centre, Vec3::Y);
        values[23..27].copy_from_slice(&matrix.to_cols_array_2d());
        values[22][3] = 1.;
        if !refresh {
            return;
        }
        let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
            label: Some("Local building shadows"),
            color_attachments: &[],
            depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                view: &self.shadows.view,
                depth_ops: Some(w::Operations {
                    load: w::LoadOp::Clear(1.),
                    store: w::StoreOp::Store,
                }),
                stencil_ops: None,
            }),
            timestamp_writes: None,
            occlusion_query_set: None,
        });
        pass.set_pipeline(&self.shadows.pipeline);
        pass.set_bind_group(0, &self.shadows.group, &[]);
        for (&id, mesh) in &self.meshes {
            if id < -1
                || self.centres.get(&id).is_some_and(|p| {
                    p.distance(Vec2::new(centre.x, centre.z)) >= self.span * 0.708 + 500.
                })
            {
                continue;
            }
            // The non-indexed prefix contains buildings and bridge structures.
            pass.set_vertex_buffer(0, mesh.vertices.slice(..));
            pass.set_vertex_buffer(1, self.models.identity.slice(..));
            pass.draw(0..mesh.count, 0..1);
            if let Some(instances) = &mesh.instances {
                self.models.draw(
                    &mut pass,
                    instances,
                    Vec2::new(centre.x, centre.z),
                    values[5][3],
                );
            }
        }
    }
}
