// Reproducible GPU checks independent of focus, display refresh and vsync.
use super::*;

pub fn run(city: &City, mode: &str, mut args: impl Iterator<Item = String>) -> Result<()> {
    let profile = mode == "--profile";
    let batch = mode == "--snapshots";
    let file = if profile {
        None
    } else {
        Some(
            args.next()
                .context("Pass a .ppm file or new output directory")?,
        )
    };
    let label = if batch { None } else { args.next() };
    let km = args
        .next()
        .map(|a| a.parse::<f32>())
        .transpose()?
        .unwrap_or_else(default_visibility_km);
    anyhow::ensure!((2.0..=30.).contains(&km), "View distance must be 2–30 km");
    let low = profile && args.next().as_deref() == Some("low");
    let settings = Settings::default();
    let (size, radius, detail) = if low {
        ([1534, 988], 500., 80. * 0.65)
    } else {
        ([1280, 800], settings.range, settings.detail)
    };
    let instance = wgpu::Instance::default();
    let adapter = adapter(&instance, None)?;
    let mut renderer = pollster::block_on(Renderer::new(&adapter, city))?;
    renderer.shadows_on = !low;
    if low {
        renderer.effects = [0.; 4];
    }
    let frame = Frame::new(&renderer.device, size);
    println!("Rendering on {} · {}×{}", renderer.gpu, size[0], size[1]);
    if batch {
        std::fs::create_dir(file.as_ref().unwrap())?;
    }
    let mut matched = false;
    let mut loaded = HashMap::new();
    for (index, view) in city.views.iter().enumerate() {
        if label
            .as_ref()
            .is_some_and(|l| l != "all" && *l != view.label && !(l == "walk" && view.walk))
        {
            continue;
        }
        matched = true;
        let mut cam = Camera::at(view);
        let near = nearby(city, cam.pos.xz(), radius, &HashSet::new());
        loaded.retain(|id, _| near.iter().any(|(other, _)| other == id));
        renderer.retain(&loaded);
        for &(id, _) in &near {
            if let std::collections::hash_map::Entry::Vacant(entry) = loaded.entry(id) {
                renderer.add(city, id, entry.insert(city.load(id)?));
            }
        }
        if streets::available(city) {
            renderer.paint(streets::raster(city, cam.pos.xz())?);
        }
        let mut samples = Vec::new();
        let mut distant = 0;
        for i in 0..if profile { 140 } else { 1 } {
            if profile {
                cam.yaw = view.yaw + 0.16 * (i as f32 * 0.05).sin();
            }
            let start = Instant::now();
            let mut encoder = renderer.device.create_command_encoder(&Default::default());
            distant = renderer.draw(
                &frame,
                cam.eye(),
                cam.direction(),
                km * 1000.,
                detail,
                &mut encoder,
            );
            renderer.queue.submit([encoder.finish()]);
            renderer.device.poll(wgpu::Maintain::Wait);
            if i >= 20 {
                samples.push(start.elapsed().as_secs_f32() * 1000.);
            }
        }
        println!(
            "{} · {km} km · {} near · {distant} distant · {} MiB",
            view.label,
            near.len(),
            renderer.memory(&frame) >> 20
        );
        if let Some(path) = &file {
            if !batch {
                return snapshot(&renderer, &frame, path);
            }
            snapshot(&renderer, &frame, &format!("{path}/{index}.ppm"))?;
        } else {
            samples.sort_by(f32::total_cmp);
            println!(
                "120 loaded frames · median {:.2} ms · p95 {:.2} ms",
                samples[59], samples[113]
            );
        }
    }
    anyhow::ensure!(matched, "Unknown viewpoint");
    Ok(())
}

// Render the same full-screen egui image as the window, without controls.
// Reading only the scene would miss an incorrect transfer function in egui.
fn snapshot(renderer: &Renderer, frame: &Frame, path: &str) -> Result<()> {
    let [width, height] = frame.size;
    let target = Frame::new(&renderer.device, frame.size);
    let mut paint = egui_wgpu::Renderer::new(
        &renderer.device,
        wgpu::TextureFormat::Rgba8Unorm,
        None,
        1,
        false,
    );
    let tex =
        paint.register_native_texture(&renderer.device, &frame.display, wgpu::FilterMode::Linear);
    let screen = egui_wgpu::ScreenDescriptor {
        size_in_pixels: frame.size,
        pixels_per_point: 1.,
    };
    let rect = egui::Rect::from_min_size(egui::Pos2::ZERO, egui::vec2(width as f32, height as f32));
    let uv = egui::Rect::from_min_max(egui::Pos2::ZERO, egui::pos2(1., 1.));
    let mut mesh = egui::Mesh::with_texture(tex);
    mesh.add_rect_with_uv(rect, uv, egui::Color32::WHITE);
    let jobs = [egui::ClippedPrimitive {
        clip_rect: rect,
        primitive: egui::epaint::Primitive::Mesh(mesh),
    }];
    let mut encoder = renderer.device.create_command_encoder(&Default::default());
    let commands = paint.update_buffers(
        &renderer.device,
        &renderer.queue,
        &mut encoder,
        &jobs,
        &screen,
    );
    let view = target.color.create_view(&Default::default());
    let pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
        color_attachments: &[Some(wgpu::RenderPassColorAttachment {
            view: &view,
            resolve_target: None,
            ops: wgpu::Operations {
                load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                store: wgpu::StoreOp::Store,
            },
        })],
        ..Default::default()
    });
    paint.render(&mut pass.forget_lifetime(), &jobs, &screen);
    renderer
        .queue
        .submit(commands.into_iter().chain([encoder.finish()]));
    let source = renderer.read_rgb(frame)?;
    let rgb = renderer.read_rgb(&target)?;
    let mut data = format!("P6\n{width} {height}\n255\n").into_bytes();
    data.extend_from_slice(&rgb);
    std::fs::write(path, data)?;
    let error = source
        .iter()
        .zip(&rgb)
        .map(|(a, b)| a.abs_diff(*b))
        .max()
        .unwrap_or(0);
    println!("Maximum display colour error {error}/255");
    anyhow::ensure!(
        error <= 2,
        "Unexpected colour conversion during presentation"
    );
    Ok(())
}
