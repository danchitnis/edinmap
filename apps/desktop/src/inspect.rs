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
    let survey = mode == "--lighting-views";
    let cold = survey && std::env::var_os("EDINMAP_HORIZON_ONLY").is_some();
    let unshadowed = survey && std::env::var_os("EDINMAP_NO_SHADOWS").is_some();
    let label = if survey {
        Some("Marchmont".to_string())
    } else if batch {
        None
    } else {
        args.next()
    };
    let km = args
        .next()
        .map(|a| a.parse::<f32>())
        .transpose()?
        .unwrap_or_else(default_visibility_km);
    anyhow::ensure!((2.0..=30.).contains(&km), "View distance must be 2–30 km");
    let low = profile && args.next().as_deref() == Some("low");
    let mut settings = Settings::default();
    let profile_name = std::env::var("EDINMAP_PROFILE").unwrap_or_else(|_| "ultra".into());
    graphics::Preset::parse(&profile_name)
        .context("Invalid EDINMAP_PROFILE")?
        .apply(&mut settings);
    if unshadowed {
        settings.levels[2] = 0;
    }
    let utc = if label.as_deref() == Some("Alnwickhill path") {
        1797883200.
    } else {
        daylight::Clock::default().utc
    };
    println!(
        "Clock {utc} UTC seconds · {profile_name} · {:?}",
        settings.levels
    );
    let (size, radius, detail) = if low {
        ([1534, 988], 500., 80. * 0.65)
    } else if profile && std::env::var_os("EDINMAP_PROFILE_4K").is_some() {
        ([3840, 2400], settings.range, settings.detail)
    } else {
        ([1280, 800], settings.range, settings.detail)
    };
    let instance = wgpu::Instance::default();
    let adapter = adapter(&instance, None)?;
    let mut renderer = pollster::block_on(Renderer::new(&adapter, city))?;
    if cold {
        anyhow::ensure!(
            renderer.has_city_lighting(),
            "Cold flight needs a matching light field"
        );
    }
    renderer.sky = daylight::Sky::at(utc);
    renderer.atmosphere = settings.atmosphere;
    renderer.configure(settings.levels);
    renderer.shadows_on = settings.levels[2] > 0 && !low;
    if low {
        renderer.effects = [0.; 4];
    }
    let frame = Frame::with_output(
        &renderer.device,
        size,
        settings.profile.hdr() && !low,
        false,
    );
    println!("Rendering on {} · {}×{}", renderer.gpu, size[0], size[1]);
    if batch {
        std::fs::create_dir(file.as_ref().unwrap())?;
    }
    let mut matched = false;
    let mut loaded = HashMap::new();
    // Fixed review poses. Do not add these to saved views or the batch of
    // survey cameras. Heights come from the existing half-metre terrain.
    let review = match label.as_deref() {
        // Council lamp sites 44131 (bracket) and 38779 (walled pavement).
        Some("William Street bracket") => Some(([1940.464, 63.494, -1126.134], -1.4324, 0.38)),
        Some("India Place column") => Some(([2229.48, 28.164, -1957.272], -1.2972, 0.045)),
        Some("Alnwickhill markings") => Some(([4333., 135.8, 3831.9], -1.747, -0.135)),
        Some("Alnwickhill hump") => Some(([4308.5, 136.5, 3835.7], -1.747, -0.255)),
        Some("Alnwickhill path") => Some(([4371.8, 134.7, 3740.05], -1.75, -0.18)),
        Some("Car North Bridge") => Some(([3370.9275, 67.89, -1429.5247], -0.253822, 0.)),
        Some("Car Liberton") => Some(([4866.5, 106., 3017.], 2.82, 0.)),
        Some("Car downhill") => Some(([3280.596, 35.178, -2125.237], -0.575, 0.)),
        Some("Car chase" | "Car driver") => {
            let start = edinmap_travel::demo("car").unwrap();
            Some((start.position.to_array(), start.yaw, start.pitch))
        }
        Some("Castle map") => Some(([2650., 134., -1005.], 0.1, 0.)),
        Some("Elder map") => Some(([3255., 0., -1825.], 0., 0.)),
        Some("Gordon map") => Some(([4685., 0., 1538.], 0., 0.)),
        Some("Liberton map") => Some(([4635.5, 0., 2344.5], 0., 0.)),
        Some("Nicolson map") => Some(([3674.68, 0., -453.61], 0., 0.)),
        Some("Leith map") => Some(([3927., 0., -2451.], 0., 0.)),
        Some("Pylon map") => Some(([500.31, 0., 4488.46], 0., 0.)),
        Some("Royal Mile setts") => Some(([3357., 82., -1135.55], 0.19, -0.43)),
        Some("Princes Street paving") => Some(([3065., 66.8, -1434.], 1.14, -0.31)),
        Some("Garden bench") => Some(([2520.1, 48.75, -1169.4], 0.19, -0.42)),
        Some("Leith Walk asphalt") => Some(([3886., 29.8, -2389.], 2.43, -0.29)),
        Some("Nicolson signal") => Some(([3674.68, 0., -453.61], -1.77, 0.21)),
        Some("Shrubhill NE") => Some(([3932.28, 0., -2456.2], -0.92, -0.04)),
        Some("Shrubhill SW") => Some(([3929.67, 0., -2436.01], 2.22, -0.04)),
        Some("Princes Street crossing") => Some(([3065., 66.8, -1434.], 1.29, 0.14)),
        Some("Leith Walk crossing") => Some(([3886., 29.8, -2389.], 2.43, 0.16)),
        Some("Fleshmarket Close") => Some(([3358., 62.6, -1255.], -0.26, 0.33)),
        Some("Royal Mile windows") => Some(([3320., 83.9, -1126.], 2.51, 0.36)),
        Some("Royal Mile roofs") => Some(([3320., 119., -1126.], 2.51, -0.85)),
        Some("Royal Mile west") => Some(([3331., 83.25, -1127.], 2.95, 0.35)),
        Some("Royal Mile closes") => Some(([3357., 82., -1133.], -0.14, 0.06)),
        Some("Royal Mile passage") => Some(([3352.9, 81.7, -1147.2], 2.97, 0.0)),
        Some("Royal Mile north") => Some(([3357., 82., -1133.], -0.14, 0.43)),
        Some("Castle north") => Some(([2580., 80., -1290.], 3.03, 0.14)),
        Some("Castle south") => Some(([2598., 110., -703.], 0.14, 0.07)),
        Some("Parliament lights") => Some(([4313., 42., -1370.], -1.8, 0.01)),
        Some("Crossing lights") => Some(([-10200., 55., -7330.], -1.05, 0.14)),
        Some("Forth reflection") => Some(([-9538., 27., -6830.], 1.16, -0.028)),
        Some("Usher lights") => Some(([2286., 72., -872.], 2.08, 0.19)),
        Some("Mound lights") => Some(([3080., 76., -1295.], 3., 0.125)),
        Some("Hub lights") => Some(([2845., 116., -990.], 1.42, 0.06)),
        Some("Castle gate") => Some(([2815., 113., -993.], -1.705, 0.09)),
        Some("Castle air") => Some(([2670., 1340., -87.], -0.06, -0.94)),
        Some("Monument lights") => Some(([3066., 74., -1320.], 0.245, 0.19)),
        Some("Cathedral lights") => Some(([3145., 103., -1075.], 1.52, 0.12)),
        Some("Clock lights") => Some(([3220., 87., -1490.], 1.94, 0.12)),
        Some("Academy lights") => Some(([2872., 68., -1408.], 2.86, 0.06)),
        Some("Ross Fountain") => Some(([2471., 50.13, -1140.], 0., 0.12)),
        Some("Meadow Walk") => Some(([3176.9, 0., -228.6], 0.16, 0.105)),
        Some("EFI") => Some(([3086., 0., -600.], 2.95, 0.35)),
        Some("Surgeons Hall") => Some(([3544., 0., -754.], 1.63, 0.36)),
        Some("Old College") => Some(([3517., 0., -868.], -2.24, 0.61)),
        Some("McEwan Hall") => Some(([3362., 85., -608.], -1.46, 0.28)),
        Some("National Gallery") => Some(([2975., 85., -1160.], -0.43, -0.16)),
        Some("Castle keep") => Some(([2757., 167., -869.], -0.74, -0.29)),
        Some("St Marys") => Some(([1580., 103., -1092.], 2.56, 0.1)),
        Some("Calton Observatory") => Some(([3726., 115., -1677.], -1.32, -0.1)),
        Some("Stewart") => Some(([3659., 100., -1614.], -0.79, 0.03)),
        Some("Nelson") => Some(([3723., 109., -1579.], 0.76, 0.33)),
        Some("National Monument") => Some(([3772., 108., -1642.], 1.18, 0.05)),
        Some("Murrayfield") => Some(([226., 121., -174.], -0.83, -0.26)),
        Some("Waverley") => Some(([3440., 130., -1272.], -0.52, -0.57)),
        Some("College dome") => Some(([3537., 101., -896.], -2.32, -0.04)),
        Some("Usher dome") => Some(([2279., 95., -876.], 1.99, -0.04)),
        Some("Bristo Square") => Some(([3375., 105., -586.], -1.2, -0.06)),
        Some("Lauriston Place") => Some(([3080., 114., -630.], 2.94, -0.16)),
        Some("Palace forecourt") => Some(([4350., 46., -1411.], 1.44, 0.02)),
        Some("Wooded path") => Some(([2530., 48.75, -1180.], -1.3, 0.07)),
        _ => None,
    }
    .map(|(pos, yaw, pitch)| city::View {
        label: label.clone().unwrap(),
        aliases: vec![],
        pos,
        yaw,
        pitch,
        walk: true,
    });
    for (index, view) in city.views.iter().chain(review.iter()).enumerate() {
        if label
            .as_ref()
            .is_some_and(|l| l != "all" && *l != view.label && !(l == "walk" && view.walk))
        {
            continue;
        }
        matched = true;
        let mut cam = Camera::at(view);
        let near = if cold {
            vec![]
        } else {
            nearby(city, cam.pos.xz(), radius, &HashSet::new())
        };
        loaded.retain(|id, _| near.iter().any(|(other, _)| other == id));
        renderer.retain(&loaded);
        for &(id, _) in &near {
            if let std::collections::hash_map::Entry::Vacant(entry) = loaded.entry(id) {
                renderer.add(city, id, entry.insert(city.load(id)?));
            }
        }
        if review.is_some() && view.pos[1] == 0. {
            let p = cam.pos.xz();
            let id = city.grid.tile(p).context("Missing review cell")?;
            cam.pos.y = loaded
                .get(&id)
                .context("Missing review terrain")?
                .height_at(p);
        }
        if review.is_some() && view.label.ends_with(" map") {
            let orbit = atlas::Orbit {
                focus: cam.pos,
                distance: if view.label == "Castle map" {
                    360.
                } else {
                    170.
                },
                tilt: if view.label == "Castle map" {
                    1.02
                } else if view.label == "Pylon map" {
                    0.88
                } else {
                    0.36
                },
                yaw: view.yaw,
                flat: false,
            };
            renderer.map = [1., 1., cam.pos.y, 1.];
            if streets::available(city) {
                let width =
                    streets::map_span(orbit.distance, size[0] as f32 / size[1] as f32, orbit.tilt);
                renderer.paint(streets::raster_at(
                    &renderer.device,
                    city,
                    cam.pos.xz(),
                    width,
                )?);
            }
            cam.pos = orbit.eye();
            cam.pitch = orbit.tilt - std::f32::consts::FRAC_PI_2;
            cam.fly = true;
        } else if !cold && streets::available(city) {
            renderer.paint(streets::raster_at(
                &renderer.device,
                city,
                cam.pos.xz(),
                streets::SPAN,
            )?);
        }
        if survey {
            let out = file.as_ref().unwrap();
            std::fs::create_dir_all(out)?;
            let pivot = cam.pos;
            let poses = [
                ("street", 0., 0.),
                ("block", 120., 0.56),
                ("district", 650., 0.56),
                ("map", 2400., 0.56),
                ("city", 8500., 0.56),
                ("flight", 1800., 0.96),
                ("plane", 5600., 0.91),
                ("region", 24000., 0.12),
            ];
            for (name, distance, tilt) in poses {
                let aerial = matches!(name, "flight" | "plane");
                if cold && !aerial && name != "region" {
                    continue;
                }
                let map = !aerial && distance > 0.;
                renderer.map = [f32::from(map), 1., pivot.y, 1.];
                let dir = if distance == 0. {
                    cam.direction()
                } else {
                    Vec3::new(0., -f32::cos(tilt), -f32::sin(tilt))
                };
                let eye = if distance == 0. {
                    cam.eye()
                } else if aerial {
                    pivot + Vec3::Y * distance
                } else {
                    pivot - dir * distance
                };
                if map && distance > 6500. {
                    loaded.retain(|id, _| near.iter().any(|(key, r)| id == key && *r < 400.));
                    renderer.retain(&loaded);
                }
                let times = if cold {
                    // No movement or street tiles. Revisiting the same instant must reproduce frame one.
                    &[
                        ("night", 1797883200.),
                        ("noon", 1797854400.),
                        ("repeat", 1797883200.),
                    ][..]
                } else if unshadowed {
                    &[("noon", 1797854400.)][..]
                } else {
                    &[
                        ("noon", 1797854400.),
                        ("night", 1797883200.),
                        ("dusk", 1797867600.),
                        ("late", 1797908400.),
                        ("summer", 1782043200.),
                    ][..]
                };
                for &(time, t) in times {
                    renderer.sky = daylight::Sky::at(t);
                    let mut encoder = renderer.device.create_command_encoder(&Default::default());
                    let n = renderer.draw(
                        &frame,
                        eye,
                        dir,
                        (distance * 2.1).max(km * 1000.),
                        detail,
                        &mut encoder,
                    );
                    renderer.queue.submit([encoder.finish()]);
                    println!(
                        "{name} {time} · eye {eye:.1} · {n} far · Sun {:.2}°",
                        renderer.sky.sun.y.asin().to_degrees()
                    );
                    let path = format!("{out}/{name}-{time}.ppm");
                    snapshot(&renderer, &frame, &path)?;
                    if time == "repeat" {
                        anyhow::ensure!(
                            std::fs::read(path)?
                                == std::fs::read(format!("{out}/{name}-night.ppm"))?,
                            "First frame changed for {name}"
                        );
                    }
                }
            }
            return Ok(());
        }
        if matches!(
            view.label.as_str(),
            "Car chase" | "Car driver" | "Car downhill" | "Car Liberton" | "Car North Bridge"
        ) {
            let mut car = edinmap_travel::car::Car::default();
            let cabin = matches!(view.label.as_str(), "Car driver" | "Car Liberton");
            if cabin {
                car.change_view();
            }
            let start = edinmap_travel::car::landing(cam.pos.xz(), cam.yaw, |p, last| {
                city.floor(&loaded, p, last)
            })
            .context("Car start is obstructed")?;
            anyhow::ensure!(
                start.position.xz() == cam.pos.xz() && start.yaw == cam.yaw,
                "Car moved off the selected map pose"
            );
            let floor = |p, y| city.floor(&loaded, p, Some(y));
            let f = car.tick(
                start,
                Input {
                    dt: 0.016,
                    ..Default::default()
                },
                &floor,
            );
            anyhow::ensure!(!f.blocked, "Car does not fit at the start");
            cam.pos = f.eye.position;
            cam.pitch = f.eye.pitch;
            cam.yaw = f.eye.yaw;
            cam.fly = true;
            renderer.vehicle_frame = Some(f);
            renderer.travel_fov = f.fov_degrees.to_radians();
            let mut pose = f.body;
            for _ in 0..120 {
                let next = car.tick(
                    pose,
                    Input {
                        dt: 1. / 60.,
                        forward: 1.,
                        ..Default::default()
                    },
                    &floor,
                );
                anyhow::ensure!(!next.blocked, "Demo drive blocked at {:?}", pose.position);
                pose = next.body;
            }
            let travelled = pose.position.xz() - start.position.xz();
            anyhow::ensure!(
                travelled
                    .normalize()
                    .dot(edinmap_travel::direction(start.yaw))
                    > 0.999,
                "Car left its initial bearing"
            );
            println!(
                "Start grade {:.2}%, after 2 seconds {:?}",
                f.grade * 100.,
                pose.position
            );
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
