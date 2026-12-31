// One active mode per WebAssembly instance. All world queries are synchronous.
use crate::*;
use std::cell::RefCell;
#[link(wasm_import_module = "map")]
extern "C" {
    fn road_cover(x: f32, z: f32, height: f32) -> u32;
    fn surface(x: f64, z: f64, y: f64) -> f64;
}
fn floor(p: Vec2, y: f32) -> Option<f32> {
    let v = unsafe { surface(p.x.into(), p.y.into(), y.into()) } as f32;
    v.is_finite().then_some(v)
}
thread_local! {
    static MODE:RefCell<Option<Box<dyn TravelMode>>>=const{RefCell::new(None)};
    static OUTPUT:RefCell<[f32;31]>=const{RefCell::new([0.;31])};
}
#[no_mangle]
pub extern "C" fn start(index: usize) {
    reset_feedback();
    MODE.with(|m| {
        *m.borrow_mut() = ["walk", "drone", "car", "motorbike"]
            .get(index)
            .and_then(|id| enter(id))
    });
}
#[no_mangle]
pub extern "C" fn view() {
    MODE.with(|m| m.borrow_mut().as_mut().unwrap().change_view());
}
#[no_mangle]
pub extern "C" fn shift(direction: i32) {
    MODE.with(|m| {
        if let Some(mode) = m.borrow_mut().as_mut() {
            mode.shift(direction.signum() as i8);
        }
    });
}
#[no_mangle]
pub extern "C" fn vehicle_landing(x: f32, z: f32, yaw: f32, motorcycle: bool) -> *const f32 {
    // NaN requests the top surface before an axle has a reference height.
    let sample = |p, last: Option<f32>| floor(p, last.unwrap_or(f32::NAN));
    let focus = Vec2::new(x, z);
    let pose = if motorcycle {
        motorbike::landing(focus, yaw, sample)
    } else {
        car::landing(focus, yaw, sample)
    };
    let Some(pose) = pose else {
        return std::ptr::null();
    };
    OUTPUT.with(|o| {
        let mut a = o.borrow_mut();
        a[..3].copy_from_slice(&pose.position.to_array());
        a[3] = pose.pitch;
        a.as_ptr()
    })
}
#[no_mangle]
pub extern "C" fn tick(
    x: f32,
    y: f32,
    z: f32,
    yaw: f32,
    pitch: f32,
    dt: f32,
    forward: f32,
    right: f32,
    turn: f32,
    tilt: f32,
    lift: f32,
    fast: i32,
    brake: i32,
    walk_speed: f32,
    wind_speed: f32,
    wind_from: f32,
) -> *const f32 {
    let pose = Pose {
        position: Vec3::new(x, y, z),
        yaw,
        pitch,
    };
    let input = Input {
        dt,
        forward,
        right,
        turn,
        pitch: tilt,
        lift,
        fast: fast != 0,
        brake: brake != 0,
        walk_speed,
        wind: car::wind(wind_speed, wind_from),
    };
    let f = MODE.with(|m| m.borrow_mut().as_mut().unwrap().tick(pose, input, &floor));
    LAST_DRIVE.with(|last| last.set(f));
    export_frame(f)
}
fn export_frame(f: Frame) -> *const f32 {
    OUTPUT.with(|o| {
        let mut a = o.borrow_mut();
        a[..3].copy_from_slice(&f.body.position.to_array());
        a[3] = f.body.yaw;
        a[4] = f.body.pitch;
        a[5..8].copy_from_slice(&f.eye.position.to_array());
        a[8] = f.eye.pitch;
        a[9] = f.speed;
        a[10] = f.grade;
        a[11] = f.blocked as u8 as f32;
        a[12..16].copy_from_slice(&f.animation);
        a[16..18].copy_from_slice(&f.engine);
        a[18] = f.fov_degrees;
        a[19] = f.eye.yaw;
        a[20] = f.gear as f32;
        a[21] = f.rpm;
        a[22..26].copy_from_slice(&f.suspension);
        a[26..30].copy_from_slice(&f.wheels);
        a[30] = f.settling as u8 as f32;
        a.as_ptr()
    })
}
#[no_mangle]
pub extern "C" fn tone(phase: f32) -> f32 {
    car::tone(phase)
}
#[no_mangle]
pub extern "C" fn motorbike_tone(phase: f32) -> f32 {
    motorbike::tone(phase)
}
#[no_mangle]
pub extern "C" fn pace(grade: f64) -> f64 {
    walking::pace(grade)
}

thread_local! {static FLIGHT:RefCell<[f64;5]>=const{RefCell::new([0.;5])};}
#[no_mangle]
pub extern "C" fn flight(
    yaw: f64,
    dt: f32,
    forward: f32,
    right: f32,
    turn: f32,
    pitch: f32,
    lift: f32,
    fast: i32,
) -> *const f64 {
    FLIGHT.with(|out| {
        let mut values = out.borrow_mut();
        *values = drone::movement(
            yaw,
            Input {
                dt,
                forward,
                right,
                turn,
                pitch,
                lift,
                fast: fast != 0,
                ..Default::default()
            },
        );
        values.as_ptr()
    })
}

thread_local! {static PROFILE:RefCell<[f64;22]>=const{RefCell::new([0.;22])};}
#[no_mangle]
pub extern "C" fn survey(x: f64, y: f64, z: f64, dx: f64, dz: f64) -> *const f64 {
    let result = profile(
        glam::DVec3::new(x, y, z),
        glam::DVec2::new(dx, dz),
        |p, last| {
            let h = unsafe { surface(p.x, p.y, last) };
            h.is_finite().then_some(h)
        },
    );
    PROFILE.with(|out| {
        let mut values = out.borrow_mut();
        for (v, h) in values.iter_mut().zip(result.heights) {
            *v = h.unwrap_or(f64::NAN);
        }
        values[21] = result.grade.unwrap_or(f64::NAN);
        values.as_ptr()
    })
}

thread_local! {
    static BIKE: RefCell<cycling::Ride>=RefCell::new(cycling::Ride::default());
    static POINTS:RefCell<Vec<f32>>=const{RefCell::new(Vec::new())};
    static PACKET:RefCell<[u8;128]>=const{RefCell::new([0;128])};
}
#[no_mangle]
pub extern "C" fn bike_street(x: f32, z: f32, u: f32, v: f32, width: f32, path: bool) {
    BIKE.with_borrow_mut(|b| {
        let segment = StreetSegment {
            a: Vec2::new(x, z),
            b: Vec2::new(u, v),
            width,
        };
        if path {
            b.route.pathway(segment)
        } else {
            b.route.street(segment)
        }
    })
}
#[no_mangle]
pub extern "C" fn bike_area_buffer(n: usize) -> *mut f32 {
    POINTS.with_borrow_mut(|out| {
        out.resize(n, 0.);
        out.as_mut_ptr()
    })
}
#[no_mangle]
pub extern "C" fn bike_area(road: bool) {
    POINTS.with_borrow(|data| {
        let mut rings = Vec::new();
        let mut rest = &data[..];
        while let Some((&count, values)) = rest.split_first() {
            let n = count as usize;
            if n > values.len() || n % 2 != 0 {
                return;
            }
            rings.push(
                values[..n]
                    .chunks_exact(2)
                    .map(|v| Vec2::new(v[0], v[1]))
                    .collect(),
            );
            rest = &values[n..];
        }
        BIKE.with_borrow_mut(|b| {
            if road {
                b.route.carriageway(rings)
            } else {
                b.route.pavement(rings)
            }
        });
    });
}
#[no_mangle]
pub extern "C" fn bike_edit(x: f32, z: f32, index: i32) -> bool {
    BIKE.with_borrow_mut(|b| match index {
        -7 => {
            b.route.freehand = x == 0.;
            true
        }
        -6 => {
            b.route.undo();
            true
        }
        -5 => {
            b.route.end_drag(x != 0.);
            true
        }
        -4 => b.route.drag_to(Vec2::new(x, z)),
        -3 => b.route.begin_drag(x as usize),
        -2 => {
            b.route.clear();
            true
        }
        -1 => b.route.add(Vec2::new(x, z)),
        _ => {
            b.route.remove(index as usize);
            true
        }
    })
}
#[no_mangle]
pub extern "C" fn bike_path() -> *const f32 {
    POINTS.with_borrow_mut(|out| {
        BIKE.with_borrow_mut(|b| {
            let r = &mut b.route;
            r.shade(|p, last| floor(p, last.unwrap_or(f32::NAN)));
            out.clear();
            out.extend([
                r.pins().len() as f32,
                r.path.len() as f32,
                r.length(),
                r.valid() as u8 as f32,
                r.can_undo() as u8 as f32,
            ]);
            for p in r.pins() {
                out.extend(p.to_array())
            }
            for (q, &colour) in r.path.iter().zip(&r.colours) {
                out.extend([q.x, q.y, colour as f32])
            }
            out.as_ptr()
        })
    })
}
#[no_mangle]
pub extern "C" fn bike_tick(dt: f32, now: f64, y: f32) -> *const f32 {
    BIKE.with_borrow_mut(|b| {
        b.tick(dt, now, y, &floor)
            .map_or(std::ptr::null(), export_frame)
    })
}
#[no_mangle]
pub extern "C" fn bike_state(now: f64) -> *const f32 {
    POINTS.with_borrow_mut(|out| {
        BIKE.with_borrow(|b| {
            let g = &b.gears;
            let t = &b.trainer;
            let sample = t.sample(now);
            out.clear();
            out.extend([
                b.distance,
                g.watts.unwrap_or(f32::NAN),
                g.rpm,
                g.speed,
                g.pair.0 as f32,
                g.pair.1 as f32,
                g.preset as f32,
                g.coasting as u8 as f32,
                b.paused as u8 as f32,
                b.finished as u8 as f32,
                t.ready() as u8 as f32,
                t.stopping as u8 as f32,
                t.warning as u8 as f32,
                sample.is_some() as u8 as f32,
                b.live as u8 as f32,
                t.active as u8 as f32,
                g.blocked as u8 as f32,
                t.confirmed as f32,
                g.rings().len() as f32,
                g.required,
                g.floor().unwrap_or(f32::NAN),
                g.torque(),
                g.usable as f32,
                t.resistance.map_or(f32::NAN, |r| r as f32),
                b.crank,
                g.automatic as u8 as f32,
                g.erg as u8 as f32,
                g.target as f32,
                t.erg_ready() as u8 as f32,
                t.profile_kg.unwrap_or(f32::NAN),
                g.cogs().len() as f32,
                g.at_minimum as u8 as f32,
                g.can_downshift() as u8 as f32,
                g.minimum_ratio,
                b.chain_phase,
                b.rear_angle,
            ]);
            out.extend(g.rings().iter().chain(g.cogs()).map(|&t| t as f32));
            out.extend(b.profile.map(|h| h.unwrap_or(f32::NAN)));
            out.as_ptr()
        })
    })
}
#[no_mangle]
pub extern "C" fn bike_action(code: u32, x: f64, y: f32, z: f32) -> bool {
    BIKE.with_borrow_mut(|b| {
        match code {
            0 => b.confirm(),
            1 => return b.resume(y != 0., x),
            2 => b.pause(),
            3 => b.gears.shift(x as i8),
            4 => b.gears.select(x as usize, y as u8, z as u8),
            5 => b.demo_rpm = (x as f32).clamp(0., 150.),
            6 if b.paused => {
                b.gears.mass = (x as f32).clamp(35., 200.);
                b.gears.wheel = y.clamp(1., 3.);
                b.gears.inertia = z != 0.;
            }
            7 => {
                b.trainer.lost();
                if b.live {
                    b.pause()
                }
            }
            8 => {
                b.trainer = Default::default();
            }
            9 if b.paused => {
                b.gears.environment = cycling::Environment {
                    wind: (x as f32).clamp(-30., 30.),
                    rolling: y.clamp(0., 0.0255),
                    drag: z.clamp(0., 2.55),
                };
            }
            12 => return b.set_erg(x != 0.),
            11 => b.gears.set_automatic(x != 0.),
            10 if b.paused && (9..=12).contains(&(x as usize)) => {
                return PACKET.with_borrow(|buf| {
                    let n = b.gears.rings().len();
                    b.gears
                        .customize(buf[..n].to_vec(), buf[n..n + x as usize].to_vec())
                })
            }
            _ => return false,
        };
        true
    })
}
#[no_mangle]
pub extern "C" fn bike_buffer() -> *mut u8 {
    PACKET.with_borrow_mut(|p| p.as_mut_ptr())
}
#[no_mangle]
pub extern "C" fn bike_packet(id: u16, len: usize, now: f64) {
    if len <= 128 {
        PACKET.with_borrow(|p| BIKE.with_borrow_mut(|b| b.trainer.packet(id, &p[..len], now)))
    }
}
#[no_mangle]
pub extern "C" fn bike_poll(now: f64) -> usize {
    BIKE.with_borrow_mut(|b| {
        if let Some(cmd) = b.trainer.poll(now) {
            PACKET.with_borrow_mut(|p| p[..cmd.len()].copy_from_slice(&cmd));
            cmd.len()
        } else {
            0
        }
    })
}

// Keep the physics frame inside WASM. Return two percentages and a u16 duration.
thread_local! {
    static LAST_DRIVE:std::cell::Cell<Frame>=std::cell::Cell::new(Default::default());
    static FEEDBACK:RefCell<haptics::Feedback>=RefCell::new(Default::default());
}
fn effect(f: impl FnOnce(&mut haptics::Feedback) -> Option<haptics::Output>) -> u32 {
    FEEDBACK.with(|state| {
        f(&mut state.borrow_mut()).map_or(0, |p| {
            if p.ms == 0 {
                u32::MAX
            } else {
                u32::from(p.strong) | (u32::from(p.weak) << 8) | (u32::from(p.ms) << 16)
            }
        })
    })
}
#[no_mangle]
pub extern "C" fn reset_feedback() {
    FEEDBACK.with(|state| *state.borrow_mut() = Default::default());
}
#[no_mangle]
pub extern "C" fn drive_feedback(dt: f32, controlling: bool) -> u32 {
    LAST_DRIVE.with(|last| {
        effect(|f| {
            f.drive(dt, &last.get(), controlling, |p, h| unsafe {
                road_cover(p.x, p.y, h) as u8
            })
        })
    })
}
#[no_mangle]
pub extern "C" fn walk_feedback(dt: f32, distance: f32, blocked: bool, running: bool) -> u32 {
    effect(|f| f.walk(dt, distance, blocked, running))
}
#[no_mangle]
pub extern "C" fn fly_feedback(dt: f32, speed: f32) -> u32 {
    effect(|f| f.fly(dt, speed))
}
