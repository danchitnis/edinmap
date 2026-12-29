use super::*;

// Overlapping, texel-aligned sun views. The outer two draw from HZN1,
// independent of street streaming. The city view never follows the camera.
const SIDES: [u32; 4] = [2048, 2048, 4096, 4096];
const WIDTH: [f32; 4] = [256., 2048., 6400., 32000.];
pub(super) const BYTES: usize = 4 * (2 * 2048 * 2048 + 2 * 4096 * 4096);
pub(super) struct Cascade {
    pub view: w::TextureView,
    camera: w::Buffer,
    group: w::BindGroup,
    horizon_group: w::BindGroup,
    cached: Option<Vec3>,
    direction: Vec3,
    settings: [f32; 4],
    projection: Mat4,
}
pub(super) struct Shadows {
    pub layers: [Cascade; 4],
    pub sampler: w::Sampler,
    pub(super) near: w::RenderPipeline,
    distant: w::RenderPipeline,
}
// A small pan should not invalidate every cascade on the next idle
// frame. Snap by a fraction of the coverage, well inside the overlaps.
// Quantisation is deterministic, including when revisiting a saved view.
fn anchor(focus: Vec3, layer: usize) -> Vec3 {
    let step = WIDTH[layer] / 32.;
    (focus / step).round() * step
}
fn projection(i: usize, centre: Vec3, sun: Vec3) -> Mat4 {
    let half = WIDTH[i] * 0.5;
    // At low elevation most of a square light frustum would see empty sky.
    // Fit the ground projection, leaving headroom for the hills and roofs.
    let vertical = (half * sun.y + [55., 135., 320., 650.][i]).min(half);
    let axes = Mat4::look_to_rh(Vec3::ZERO, -sun, Vec3::Y);
    let span = Vec2::new(half, vertical);
    let pitch = 2. * span / SIDES[i] as f32;
    let q = axes.transform_point3(centre);
    let mid = (q.truncate() / pitch).round() * pitch;
    let depth = half * 1.5 + 1200.;
    Mat4::orthographic_rh(
        mid.x - half,
        mid.x + half,
        mid.y - vertical,
        mid.y + vertical,
        -q.z - depth,
        -q.z + depth,
    ) * axes
}
// Include off-camera casters which project into the receiving region.
fn overlaps(matrix: Mat4, centre: Vec3, extent: Vec3) -> bool {
    let q = matrix.transform_point3(centre);
    let r = matrix.x_axis.truncate().abs() * extent.x
        + matrix.y_axis.truncate().abs() * extent.y
        + matrix.z_axis.truncate().abs() * extent.z;
    q.x.abs() <= 1. + r.x && q.y.abs() <= 1. + r.y && q.z + r.z >= 0. && q.z - r.z <= 1.
}
impl Shadows {
    pub fn new(device: &w::Device, shader: &w::ShaderModule) -> Self {
        let sampler = device.create_sampler(&w::SamplerDescriptor {
            compare: Some(w::CompareFunction::LessEqual),
            min_filter: w::FilterMode::Linear,
            mag_filter: w::FilterMode::Linear,
            ..Default::default()
        });
        let attrs = w::vertex_attr_array![0=>Float32x3,1=>Uint32,2=>Float32x2];
        let make = |far: bool| {
            let buffers = [
                w::VertexBufferLayout {
                    array_stride: if far { 16 } else { 24 },
                    step_mode: w::VertexStepMode::Vertex,
                    attributes: &attrs[..if far { 2 } else { 3 }],
                },
                instances::layout(),
            ];
            device.create_render_pipeline(&w::RenderPipelineDescriptor {
                label: Some("Directional shadow depth"),
                layout: None,
                vertex: w::VertexState {
                    module: shader,
                    entry_point: Some(if far { "sun_horizon" } else { "sun_vertex" }),
                    compilation_options: Default::default(),
                    buffers: &buffers[..if far { 1 } else { 2 }],
                },
                primitive: Default::default(),
                depth_stencil: Some(w::DepthStencilState {
                    format: DEPTH,
                    depth_write_enabled: true,
                    depth_compare: w::CompareFunction::Less,
                    stencil: Default::default(),
                    bias: w::DepthBiasState {
                        constant: 2,
                        slope_scale: 1.1,
                        clamp: 0.,
                    },
                }),
                multisample: Default::default(),
                fragment: (!far).then_some(w::FragmentState {
                    module: shader,
                    entry_point: Some("sun_fragment"),
                    compilation_options: Default::default(),
                    targets: &[],
                }),
                multiview: None,
                cache: None,
            })
        };
        let near = make(false);
        let distant = make(true);
        let layers = SIDES.map(|side| {
            let view = device
                .create_texture(&w::TextureDescriptor {
                    label: Some("Shadow cascade"),
                    size: w::Extent3d {
                        width: side,
                        height: side,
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
            let camera = device.create_buffer(&w::BufferDescriptor {
                label: Some("Shadow camera"),
                size: (16 * UNIFORMS) as u64,
                usage: w::BufferUsages::UNIFORM | w::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            });
            let group = |pass: &w::RenderPipeline| {
                device.create_bind_group(&w::BindGroupDescriptor {
                    label: None,
                    layout: &pass.get_bind_group_layout(0),
                    entries: &[w::BindGroupEntry {
                        binding: 0,
                        resource: camera.as_entire_binding(),
                    }],
                })
            };
            Cascade {
                view,
                group: group(&near),
                horizon_group: group(&distant),
                camera,
                cached: None,
                direction: Vec3::ZERO,
                settings: [0.; 4],
                projection: Mat4::IDENTITY,
            }
        });
        Self {
            layers,
            sampler,
            near,
            distant,
        }
    }
}
// Use the same padded cell bounds for drawing and cache invalidation.
fn tile_overlaps(matrix: Mat4, centre: Vec2, span: f32) -> bool {
    let half = span * 0.5 + 85.;
    overlaps(
        matrix,
        Vec3::new(centre.x, 175., centre.y),
        Vec3::new(half, 430., half),
    )
}
impl Renderer {
    pub(super) fn invalidate_shadow(&mut self, id: i32) {
        if let Some(p) = self.centres.get(&id) {
            for layer in &mut self.shadows.layers[..2] {
                if tile_overlaps(layer.projection, *p, self.span) {
                    layer.cached = None;
                }
            }
        }
    }
    pub(super) fn update_shadow(
        &mut self,
        focus: Vec3,
        values: &mut [[f32; 4]; UNIFORMS],
        encoder: &mut w::CommandEncoder,
    ) {
        if !self.shadows_on || values[5][1] <= 0. || (self.sky.sun.y <= 0. && self.sky.phase < 0.08)
        {
            return;
        }
        let sun = Vec3::from_slice(&values[5]);
        let landmarks = self.quality[3] > 1. && self.map[0] < 2. && self.landmarks.bytes > 0;
        let settings = [
            values[29][2],
            values[33][0],
            values[5][3],
            f32::from(landmarks),
        ];
        values[22][3] = 1.;
        let eye = Vec3::from_slice(&values[4]);
        let distance = eye.distance(focus);
        let world = self.transport.area;
        let city = if world[2] > 0. {
            Vec3::new(world[0] + world[2] * 0.5, 100., world[1] + world[3] * 0.5)
        } else {
            Vec3::new(0., 100., 0.)
        };
        for (i, layer) in self.shadows.layers.iter_mut().enumerate() {
            let offset = [23, 232, 236, 240][i];
            if (i == 0 && (distance > 2200. || settings[0] < 2.))
                || (i == 1 && distance > 10500.)
                || (i >= 2 && self.horizon.is_empty())
            {
                continue;
            }
            let centre = if i == 3 { city } else { anchor(focus, i) };
            // Re-anchor once after movement or a manual time change. A
            // later tile refresh should use the very same light projection.
            let exact =
                self.static_view && (layer.cached != Some(centre) || layer.direction != sun);
            let refresh = exact
                || layer
                    .cached
                    .is_none_or(|p| p.distance(centre) > WIDTH[i] * 0.085)
                || sun.distance_squared(layer.direction)
                    > [0.00000009, 0.00000064, 0.000003, 0.000016][i]
                || (i < 2 && settings != layer.settings);
            if refresh {
                layer.direction = sun;
                layer.settings = settings;
                layer.cached = Some(centre);
                layer.projection = projection(i, centre, sun);
            }
            let matrix = layer.projection;
            values[offset..offset + 4].copy_from_slice(&matrix.to_cols_array_2d());
            if !refresh {
                continue;
            }
            let mut uniforms = *values;
            uniforms[23..27].copy_from_slice(&matrix.to_cols_array_2d());
            self.queue
                .write_buffer(&layer.camera, 0, bytemuck::cast_slice(&uniforms));
            let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
                label: Some("Cached directional shadows"),
                color_attachments: &[],
                depth_stencil_attachment: Some(w::RenderPassDepthStencilAttachment {
                    view: &layer.view,
                    depth_ops: Some(w::Operations {
                        load: w::LoadOp::Clear(1.),
                        store: w::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: self.timings.pass([0, 4, 5, 6][i]),
                occlusion_query_set: None,
            });
            pass.set_pipeline(&self.shadows.distant);
            pass.set_bind_group(0, &layer.horizon_group, &[]);
            for mesh in &self.horizon {
                if (i < 2 && self.meshes.contains_key(&mesh.id))
                    || !overlaps(matrix, mesh.centre, mesh.extents)
                {
                    continue;
                }
                pass.set_vertex_buffer(0, mesh.vertices.slice(..));
                pass.set_index_buffer(mesh.indices.slice(..), w::IndexFormat::Uint32);
                pass.draw_indexed(0..mesh.count, 0, 0..1);
            }
            if i >= 2 {
                continue;
            }
            pass.set_pipeline(&self.shadows.near);
            pass.set_bind_group(0, &layer.group, &[]);
            for (&id, mesh) in &self.meshes {
                if id < -1
                    || self
                        .centres
                        .get(&id)
                        .is_some_and(|p| !tile_overlaps(matrix, *p, self.span))
                {
                    continue;
                }
                pass.set_vertex_buffer(0, mesh.vertices.slice(..));
                pass.set_bind_group(1, &mesh.shadow_mask, &[]);
                pass.set_vertex_buffer(1, self.models.identity.slice(..));
                // Cull against the light, including off-camera casters. Only
                // streamed tiles have bounded batches for the original mesh.
                let casts = |p, half| overlaps(matrix, p, half);
                if id < 0 {
                    pass.draw(0..mesh.original, 0..1);
                } else {
                    for (i, base) in [0, mesh.solid].into_iter().enumerate() {
                        super::terrain::visible_where(&mesh.city_runs[i], casts, |r| {
                            pass.draw(base + r.start..base + r.end, 0..1);
                        });
                    }
                }
                if let Some((index, count)) = &mesh.indices {
                    pass.set_index_buffer(index.slice(..), w::IndexFormat::Uint32);
                    if mesh.patches.is_empty() {
                        pass.draw_indexed(0..*count, 0, 0..1);
                    } else {
                        super::terrain::visible_where(&mesh.patches, casts, |r| {
                            pass.draw_indexed(r, 0, 0..1);
                        });
                    }
                }
                if landmarks {
                    self.landmarks
                        .draw(&mut pass, id, |p, extent| overlaps(matrix, p, extent));
                }
                if let Some(items) = &mesh.instances {
                    self.models.draw(
                        &mut pass,
                        items,
                        Vec2::new(centre.x, centre.z),
                        instances::Detail {
                            distance: values[5][3],
                            leaves: false,
                            profiles: false,
                        },
                        casts,
                    );
                }
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shadow_anchor_reuses_small_pans_and_tracks_large_moves() {
        for (i, &width) in WIDTH.iter().take(3).enumerate() {
            assert_eq!(anchor(Vec3::ZERO, i), anchor(Vec3::X, i));
            let p = Vec3::new(2650., 134., -1005.);
            assert!(anchor(p, i).distance(p) < width * 0.03);
            assert_ne!(anchor(p, i), anchor(p + Vec3::X * width, i));
        }
    }
    #[test]
    fn winter_shadow_stays_on_the_same_light_ray_at_all_scales() {
        let sun = crate::daylight::Sky::at(1797854400.).sun;
        let p = Vec3::new(2968., 80., 241.);
        let top = p + Vec3::Y * 10.;
        let end = top - sun * (10. / sun.y);
        assert!((end.distance(p) - 53.).abs() < 1.);
        for i in 0..4 {
            let m = projection(i, p, sun);
            let a = m.transform_point3(top);
            let b = m.transform_point3(end);
            assert!((a.truncate() - b.truncate()).length() < 0.0001);
            assert!(a.z < b.z && a.z > 0. && b.z < 1.);
        }
    }
}
