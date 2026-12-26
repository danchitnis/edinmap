//! Inferred linings for adjoining Royal Mile closes. EDM1 cuts the openings
//! out of the wall but leaves the space between the front and rear faces empty.
//! Match the original footprint and passage axis before adding any detail.
use super::{Vec2, Vertex};

// Path endpoints and wall corners are in the packed city's decimetres.
// The visible cut widths come from the metre subdivisions in mesh.ts.
// Where a cut bisects a procedural window, extend that side's stone return.
struct Close {
    path: [f32; 4],
    corner: [f32; 2],
    front: Vec2,
    rear: Vec2,
    crown: f32,
    radius: f32,
    trim: [f32; 2],
}

const CLOSES: [Close; 6] = [
    Close {
        path: [33529., -11472., 33536., -11427.],
        corner: [33544., -11428.],
        front: Vec2::new(3353.91, -1142.7),
        rear: Vec2::new(3351.82, -1156.25),
        crown: 84.62,
        radius: 1.34,
        trim: [0.81, 0.14],
    },
    Close {
        path: [33616., -11480., 33623., -11444.],
        corner: [33631., -11446.],
        front: Vec2::new(3362.67, -1144.51),
        rear: Vec2::new(3360.71, -1154.48),
        crown: 84.24,
        radius: 1.34,
        trim: [0.23, 0.99],
    },
    Close {
        path: [33290., -11075., 33281., -11114.],
        corner: [33358., -11132.],
        front: Vec2::new(3328.02, -1111.35),
        rear: Vec2::new(3330., -1103.6),
        crown: 86.71,
        radius: 0.98,
        trim: [0.19, 0.19],
    },
    Close {
        path: [33425., -11148., 33435., -11105.],
        corner: [33434., -11150.],
        front: Vec2::new(3342.61, -1114.81),
        rear: Vec2::new(3344.6, -1106.2),
        crown: 84.77,
        radius: 1.12,
        trim: [0.69, 0.21],
    },
    Close {
        path: [33499., -11166., 33508., -11133.],
        corner: [33506., -11167.],
        front: Vec2::new(3349.86, -1116.53),
        rear: Vec2::new(3352.5, -1106.7),
        crown: 84.76,
        radius: 1.18,
        trim: [0.94, 0.41],
    },
    Close {
        path: [33610., -11153., 33601., -11190.],
        corner: [33608., -11191.],
        front: Vec2::new(3360.04, -1118.92),
        rear: Vec2::new(3362.7, -1108.2),
        crown: 84.13,
        radius: 1.16,
        trim: [0.37, 0.76],
    },
];

pub(super) fn line(bytes: &mut Vec<u8>, rings: &[Vec<Vec<f32>>], paths: &[Vec<f32>]) {
    let mut mesh = Vec::new();
    for close in &CLOSES {
        if paths.iter().any(|p| p.starts_with(&close.path))
            && rings.iter().any(|r| {
                r.first()
                    .is_some_and(|outer| outer.as_chunks::<2>().0.contains(&close.corner))
            })
        {
            vault(&mut mesh, close);
        }
    }
    bytes.extend_from_slice(bytemuck::cast_slice(&mesh));
}

fn vault(mesh: &mut Vec<Vertex>, close: &Close) {
    let Close {
        front,
        rear,
        crown,
        radius,
        trim,
        ..
    } = *close;
    let lateral = if rear.y < front.y {
        Vec2::new(8.7, -1.8)
    } else {
        Vec2::new(-7.6, 1.8)
    }
    .normalize();
    let axis = (rear - front).normalize();
    let depth = front.distance(rear);
    let stone = 0x41a29583;
    let soffit = 0x41473e36;
    let spring = crown - 0.44;
    let point = |x: f32, y: f32, d: f32| {
        let p = front + x * lateral + d * axis;
        [p.x, y, p.y]
    };
    let mut quad = |a: [f32; 3], b, c, d, color| {
        let w = glam::Vec3::from(a).distance(glam::Vec3::from(b));
        let h = glam::Vec3::from(a).distance(glam::Vec3::from(d));
        for (xyz, uv) in [
            (a, [0., 0.]),
            (b, [w, 0.]),
            (c, [w, h]),
            (a, [0., 0.]),
            (c, [w, h]),
            (d, [0., h]),
        ] {
            // Continuous stone courses across the arch segments and the vault.
            let local = Vec2::new(xyz[0], xyz[2]) - front;
            let uv = if color == stone {
                [local.dot(lateral) + 3., xyz[1] - crown + 3.]
            } else if color == soffit {
                [local.dot(axis), local.dot(lateral) + 2.]
            } else {
                uv
            };
            mesh.push(Vertex { xyz, color, uv });
        }
    };
    for (sign, width) in [(-1., trim[0]), (1., trim[1])] {
        let x = sign * radius;
        let edge = x + sign * width;
        quad(
            point(x, 77., -0.17),
            point(x, 77., depth),
            point(x, spring, depth),
            point(x, spring, -0.17),
            0x4153483d,
        );
        quad(
            point(x, 77., -0.14),
            point(edge, 77., -0.14),
            point(edge, crown + 0.77, -0.14),
            point(x, crown + 0.77, -0.14),
            stone,
        );
        quad(
            point(edge, 77., -0.14),
            point(edge, 77., 0.13),
            point(edge, crown + 0.77, 0.13),
            point(edge, crown + 0.77, -0.14),
            stone,
        );
        for i in 0..13 {
            let y = spring - i as f32 * 0.34;
            let w = width.min(if i == 0 { 0.29 } else { 0.19 });
            let d = if i == 0 { -0.23 } else { -0.17 };
            let e = x + sign * w;
            let color = if i % 2 == 0 { 0xb7a386 } else { 0xa8957d };
            quad(
                point(x, y - 0.334, d),
                point(e, y - 0.334, d),
                point(e, y, d),
                point(x, y, d),
                color,
            );
            quad(
                point(e, y - 0.334, d),
                point(e, y - 0.334, 0.),
                point(e, y, 0.),
                point(e, y, d),
                color,
            );
        }
    }
    // Cap the projecting return so it reads correctly from roofs and oblique views.
    let a = -radius - trim[0];
    let b = radius + trim[1];
    let top = crown + 0.77;
    quad(
        point(a, top, -0.14),
        point(b, top, -0.14),
        point(b, top, 0.13),
        point(a, top, 0.13),
        0x9d896f,
    );
    quad(
        point(a, top, -0.2),
        point(b, top, -0.2),
        point(b, top + 0.097, -0.2),
        point(a, top + 0.097, -0.2),
        0xbba98b,
    );
    for y in [top, top + 0.097] {
        quad(
            point(a, y, -0.2),
            point(b, y, -0.2),
            point(b, y, 0.),
            point(a, y, 0.),
            0x9b8a73,
        );
    }
    for i in 0..17 {
        let curve = |j: f32| {
            let t = j / 8.5 - 1.;
            (radius * t, spring + 0.44 * (1. - t * t))
        };
        let (x, y) = curve(i as f32);
        let (u, v) = curve(i as f32 + 1.);
        quad(
            point(x, y, -0.17),
            point(u, v, -0.17),
            point(u, v, depth),
            point(x, y, depth),
            soffit,
        );
        quad(
            point(x, y, -0.14),
            point(u, v, -0.14),
            point(u, crown + 0.77, -0.14),
            point(x, crown + 0.77, -0.14),
            stone,
        );
        // Slightly projecting arch stones and central key.
        let h = if i == 8 { 0.42 } else { 0.29 };
        let c = [0xb19e85, 0xbba98f, 0xa6937c, 0xc2ae91][i % 4];
        quad(
            point(x, y, -0.17),
            point(u, v, -0.17),
            point(u * 1.13, v + h, -0.17),
            point(x * 1.13, y + h, -0.17),
            c,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn requires_matching_path_and_wall() {
        let mut bytes = Vec::new();
        let paths = [CLOSES[0].path.to_vec()];
        let rings = [vec![CLOSES[0].corner.to_vec()]];
        line(&mut bytes, &rings, &[CLOSES[1].path.to_vec()]);
        line(&mut bytes, &[], &paths);
        assert!(bytes.is_empty());
        line(&mut bytes, &rings, &paths);
        assert!(!bytes.is_empty() && bytes.len() % 72 == 0);
        for tri in bytemuck::cast_slice::<u8, Vertex>(&bytes)
            .as_chunks::<3>()
            .0
        {
            let [a, b, c] = [0, 1, 2].map(|i| glam::Vec3::from(tri[i].xyz));
            assert!((b - a).cross(c - a).length() > 0.0001);
        }
    }
}
