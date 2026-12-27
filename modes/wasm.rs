// One active mode per WebAssembly instance. All world queries are synchronous.
use crate::*;
use std::cell::RefCell;
#[link(wasm_import_module = "map")]
extern "C" {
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
    MODE.with(|m| *m.borrow_mut() = ["walk", "drone", "car"].get(index).and_then(|id| enter(id)));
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
pub extern "C" fn car_landing(x: f32, z: f32, yaw: f32) -> *const f32 {
    // NaN requests the top surface before an axle has a reference height.
    let Some(pose) = car::landing(Vec2::new(x, z), yaw, |p, last| {
        floor(p, last.unwrap_or(f32::NAN))
    }) else {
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
