//! Three small targets shared between the downsample and upsample passes.
use super::*;

pub(super) struct Pyramid {
    pub levels: [w::TextureView; 3],
    pub bytes: usize,
}
impl Pyramid {
    pub fn new(device: &w::Device, size: [u32; 2]) -> Self {
        let mut bytes = 0;
        let levels = [4, 8, 16].map(|scale| {
            let [width, height] = size.map(|v| v.div_ceil(scale));
            bytes += (width * height * 4) as usize;
            device
                .create_texture(&w::TextureDescriptor {
                    label: Some("Bloom"),
                    size: w::Extent3d {
                        width,
                        height,
                        depth_or_array_layers: 1,
                    },
                    mip_level_count: 1,
                    sample_count: 1,
                    dimension: w::TextureDimension::D2,
                    format: COLOR,
                    usage: w::TextureUsages::TEXTURE_BINDING | w::TextureUsages::RENDER_ATTACHMENT,
                    view_formats: &[],
                })
                .create_view(&Default::default())
        });
        Self { levels, bytes }
    }
}

impl Renderer {
    pub(super) fn bloom(
        &mut self,
        encoder: &mut w::CommandEncoder,
        source: &w::TextureView,
        pyramid: &Pyramid,
    ) {
        let [fine, middle, coarse] = &pyramid.levels;
        // Measure the entire chain in the existing effects timing slot.
        let timestamps = self.timings.pass(7);
        let extract = [
            w::BindGroupEntry {
                binding: 0,
                resource: self.camera.as_entire_binding(),
            },
            w::BindGroupEntry {
                binding: 1,
                resource: w::BindingResource::TextureView(source),
            },
        ];
        let filter = |input| {
            [
                w::BindGroupEntry {
                    binding: 3,
                    resource: w::BindingResource::TextureView(input),
                },
                w::BindGroupEntry {
                    binding: 4,
                    resource: w::BindingResource::Sampler(&self.sampler),
                },
            ]
        };
        for (i, (pipeline, entries, target)) in [
            (&self.bright, extract, fine),
            (&self.reduce, filter(fine), middle),
            (&self.reduce, filter(middle), coarse),
            (&self.expand, filter(coarse), middle),
            (&self.expand, filter(middle), fine),
        ]
        .into_iter()
        .enumerate()
        {
            let group = self.device.create_bind_group(&w::BindGroupDescriptor {
                label: Some("Bloom"),
                layout: &pipeline.get_bind_group_layout(0),
                entries: &entries,
            });
            let mut pass = encoder.begin_render_pass(&w::RenderPassDescriptor {
                label: Some("Bloom"),
                color_attachments: &[Some(w::RenderPassColorAttachment {
                    view: target,
                    resolve_target: None,
                    ops: w::Operations {
                        load: if i >= 3 {
                            w::LoadOp::Load
                        } else {
                            w::LoadOp::Clear(w::Color::BLACK)
                        },
                        store: w::StoreOp::Store,
                    },
                })],
                timestamp_writes: timestamps.as_ref().and_then(|t| match i {
                    0 => Some(w::RenderPassTimestampWrites {
                        end_of_pass_write_index: None,
                        ..*t
                    }),
                    4 => Some(w::RenderPassTimestampWrites {
                        beginning_of_pass_write_index: None,
                        ..*t
                    }),
                    _ => None,
                }),
                ..Default::default()
            });
            pass.set_pipeline(pipeline);
            pass.set_bind_group(0, &group, &[]);
            pass.draw(0..3, 0..1);
        }
    }
}

impl Renderer {
    // Exercise the production filters with a small HDR emitter, a just-below-
    // threshold patch and a reflective post, without relying on a map edition.
    pub fn check_bloom(&mut self) -> Result<()> {
        let size = [128, 128];
        let mut pixels = vec![[0u16; 4]; 128 * 128];
        for (i, pixel) in pixels.iter_mut().enumerate() {
            let (x, y) = (i % 128, i / 128);
            // IEEE half values 2.0, 1.0, 0.75 and 0.5.
            if (60..68).contains(&x) && (60..68).contains(&y) {
                *pixel = [0x4000, 0x4000, 0x4000, 0x3c00];
            } else if x < 8 {
                *pixel = [0x4000, 0x4000, 0x4000, 0x3800];
            } else if x >= 120 {
                *pixel = [0x3a00, 0x3a00, 0x3a00, 0x3c00];
            }
        }
        let source = self.device.create_texture_with_data(
            &self.queue,
            &w::TextureDescriptor {
                label: Some("Bloom test lamp"),
                size: w::Extent3d {
                    width: size[0],
                    height: size[1],
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: w::TextureDimension::D2,
                format: HDR,
                usage: w::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
            },
            w::util::TextureDataOrder::LayerMajor,
            bytemuck::cast_slice(&pixels),
        );
        let mut pyramid = Pyramid::new(&self.device, size);
        let out = Frame::new(&self.device, [32, 32]);
        pyramid.levels[0] = out.view.clone();
        let mut camera = [[0f32; 4]; 40];
        camera[38] = [128., 128., 2., 1.];
        self.queue
            .write_buffer(&self.camera, 0, bytemuck::cast_slice(&camera));
        let mut encoder = self.device.create_command_encoder(&Default::default());
        self.bloom(
            &mut encoder,
            &source.create_view(&Default::default()),
            &pyramid,
        );
        self.queue.submit([encoder.finish()]);
        let rgb = self.read_rgb(&out)?;
        let red = |x: usize, y: usize| rgb[(y * 32 + x) * 3];
        anyhow::ensure!(
            red(16, 16) > red(17, 16) && red(18, 16) > 0,
            "Missing bloom falloff"
        );
        for i in 16..31 {
            anyhow::ensure!(
                red(i, 16) >= red(i + 1, 16)
                    && red(16, i) >= red(16, i + 1)
                    && red(i, i) >= red(i + 1, i + 1),
                "Detached bloom at {i}"
            );
        }
        anyhow::ensure!(
            red(0, 16) == 0 && red(31, 16) == 0,
            "Post or dim patch leaked into bloom"
        );
        println!("Bloom falloff, metal and brightness checks passed");
        Ok(())
    }
}
