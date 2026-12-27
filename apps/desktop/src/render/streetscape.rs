//! Optional detail fitted to existing EDM1 geometry at upload time. Original
//! geometry remains the collision and sun-shadow proxy. No map data is edited.
use super::{Vec3, Vertex};
use std::f32::consts::TAU;

const LEAVES: u32 = 0xf0000000; // style -16
const IRON: u32 = 0xef263739;
const BRASS: u32 = 0xeeb48445;

fn quad(out: &mut Vec<u8>, p: [Vec3; 4], color: u32) {
    let uv = [[0., 0.], [1., 0.], [1., 1.], [0., 1.]];
    for i in [0, 1, 2, 0, 2, 3] {
        out.extend_from_slice(bytemuck::bytes_of(&Vertex {
            xyz: p[i].into(),
            color,
            uv: uv[i],
        }));
    }
}

// Each spray is a square in metres. Spread and height only affect where
// the sprays are placed. Two staggered whorls surround a denser centre.
fn sprays(seed: f32, pine: bool, mut add: impl FnMut(Vec3, f32, f32)) {
    for i in 0..18 {
        let angle = seed + i as f32 * 2.3999631;
        let (s, c) = angle.sin_cos();
        let jitter = (angle * 4.31).sin();
        let (distance, height, radius, tilt) = match i {
            0..=2 => (0.09, 0.13 * jitter, 0.80, 0.22 * jitter),
            3..=9 => (0.60, -0.23 + 0.17 * jitter, 0.55, -0.34 + 0.30 * jitter),
            10..=15 => (0.49, 0.34 + 0.14 * jitter, 0.52, 0.48 + 0.30 * jitter),
            16 => (0.09, 0.60, 0.50, 0.93),
            _ => (0.13, -0.49, 0.55, -1.30),
        };
        let taper = if pine { 0.87 - 0.64 * height } else { 1. };
        add(
            Vec3::new(c * distance * taper, height, s * distance * taper),
            radius * taper * (1. + 0.105 * jitter),
            tilt,
        );
    }
}

// Model-space trees are scaled per instance. Pass the centre and two signed
// parameters to the vertex shader, where the world scale is finally known.
// Signs identify the four corners, magnitudes store the size and slope.
pub(super) fn model_crown(out: &mut Vec<u8>, model: usize) {
    // Tapered forks connect the trunk to the lower whorl. The original
    // tree remains the shadow caster and the distant representation.
    for i in 0..5 {
        let (sin, cos) = (model as f32 * 1.35 + i as f32 * TAU / 5.).sin_cos();
        let root = Vec3::Y * (0.12 + 0.021 * i as f32);
        let tip = Vec3::new(0.71 * cos, 0.44 + 0.08 * sin, 0.71 * sin);
        let bend = root.lerp(tip, 0.45) + Vec3::new(0.07 * sin, 0.037 * cos, -0.09 * cos);
        for side in [Vec3::X, Vec3::Z] {
            let [a, b, c, d] = [
                root - 0.034 * side,
                root + 0.034 * side,
                bend + 0.019 * side,
                bend - 0.019 * side,
            ];
            for point in [a, b, c, a, c, d, d, c, tip] {
                out.extend_from_slice(bytemuck::bytes_of(&Vertex {
                    xyz: point.into(),
                    color: 0x584232,
                    uv: [0.; 2],
                }));
            }
        }
    }
    let color = LEAVES | [0x869c4a, 0x507541, 0x37563d][model];
    sprays(model as f32 * 1.35, model == 2, |centre, radius, slope| {
        // Weeping lower boughs, an irregular shoulder and a high leader.
        // Keep the original lobe layout for EDM1 trees and conifers.
        let mut centre = centre;
        if model != 2 {
            if centre.y < -0.13 {
                centre.y -= 0.13;
                centre.x *= 1.12;
                centre.z *= 1.12;
            } else if centre.y > 0.55 {
                centre.y += 0.12;
            }
        }
        let h = 4. + slope;
        let uv = [[-radius, -h], [radius, -h], [radius, h], [-radius, h]];
        for i in [0, 1, 2, 0, 2, 3] {
            out.extend_from_slice(bytemuck::bytes_of(&Vertex {
                xyz: centre.into(),
                color,
                uv: uv[i],
            }));
        }
    });
}

// EDM1 lobes are already in world space. Construct orthonormal axes before
// multiplying by a single radius, including for the inclined outer leaves.
fn crown(out: &mut Vec<u8>, foliage: &[Vertex]) {
    let mut low = Vec3::splat(f32::INFINITY);
    let mut high = -low;
    for v in foliage {
        let p = Vec3::from(v.xyz);
        low = low.min(p);
        high = high.max(p);
    }
    let size = (high - low) * 0.5;
    let centre = (high + low) * 0.5;
    let color = LEAVES | (foliage[foliage.len() / 2].color & 0xffffff);
    let seed = (centre.x * 0.754 + centre.z * 0.681).fract() * TAU;
    let radius = ((size.x + size.y + size.z) / 3.).min(1.42 * size.y);
    if radius < 0.01 {
        return;
    }
    let spread = size.clamp(Vec3::splat(radius * 0.72), Vec3::splat(radius * 1.36));
    sprays(seed, false, |offset, scale, slope| {
        let p = centre + offset * spread;
        let radial = Vec3::new(offset.x, 0., offset.z).normalize();
        let r = radius * scale;
        let u = radial.cross(Vec3::Y) * r;
        let v = (Vec3::Y - radial * slope).normalize() * r;
        quad(out, [p - u - v, p + u - v, p + u + v, p - u + v], color);
    });
}

fn turned(out: &mut Vec<u8>, base: Vec3, profile: &[(f32, f32, u32)]) {
    for pair in profile.windows(2) {
        let point = |end: usize, i: usize| {
            let (height, r, _) = pair[end];
            let (s, c) = (i as f32 * TAU / 10.).sin_cos();
            base + Vec3::new(r * c, height, r * s)
        };
        for i in 0..10 {
            quad(
                out,
                [point(0, i), point(0, i + 1), point(1, i + 1), point(1, i)],
                pair[1].2,
            );
        }
    }
}

fn rail(out: &mut Vec<u8>, p: Vec3, q: Vec3, radius: f32, color: u32) {
    let axis = (q - p).normalize();
    let u = axis.any_orthonormal_vector() * radius;
    let v = axis.cross(u);
    for (a, b) in [(u, v), (v, -u), (-u, -v), (-v, u)] {
        quad(out, [p + a + b, p + a - b, q + a - b, q + a + b], color);
    }
}

fn bench(out: &mut Vec<u8>, v: &[Vertex]) {
    let a = Vec3::from(v[0].xyz);
    let b = Vec3::from(v[1].xyz);
    let u = (b - a) / 1.7;
    let back = u.cross(Vec3::Y);
    for sign in [-1., 1.] {
        let p = (a + b) * 0.5 + u * (sign * 0.64) + Vec3::Y * 0.06;
        let front = p + back * 0.055;
        let rear = p + back * 0.45;
        rail(out, front, front + Vec3::Y * 0.19, 0.022, IRON);
        rail(out, rear, rear + Vec3::Y * 0.36, 0.022, IRON);
        rail(
            out,
            front + Vec3::Y * 0.19,
            rear + Vec3::Y * 0.22,
            0.027,
            IRON,
        );
        rail(
            out,
            front + Vec3::Y * 0.213,
            rear + Vec3::Y * 0.243,
            0.009,
            BRASS,
        );
    }
}

// Fit a hood and raised bezel to each twelve-sector signal lens.
fn visor(out: &mut Vec<u8>, lens: &[Vertex]) {
    let centre = Vec3::from(lens[0].xyz);
    let u = (Vec3::from(lens[1].xyz) - centre).normalize();
    let front = u.cross(Vec3::Y);
    let edge = |i: usize| Vec3::from(lens[3 * (i % 12) + 1].xyz) - centre;
    for i in 0..12 {
        let a = edge(i);
        let b = edge(i + 1);
        let ring = |r: Vec3| centre + r * 1.13 + front * 0.024;
        quad(out, [centre + a, centre + b, ring(b), ring(a)], IRON);
        if i < 6 {
            let lip = |r: Vec3| ring(r) + front * (0.056 + r.y * 0.64);
            quad(out, [ring(a), ring(b), lip(b), lip(a)], IRON);
        }
    }
}

// Recognise whole runs, never individual triangles of a matching colour.
// KIT1 vegetation lives in model space and is transformed by the GPU.
pub(super) fn detail(data: &mut Vec<u8>, sections: Option<usize>, items: &mut Vec<[f32; 8]>) {
    // Open water can have no EDM1 triangles. An empty byte vector's
    // dangling pointer need not meet the alignment of Vertex.
    if data.is_empty() {
        return;
    }
    let vertices: &[Vertex] = bytemuck::cast_slice(data);
    let mut out = Vec::new();
    let mut i = 0;
    while i + 3 <= vertices.len() {
        let v = &vertices[i..];
        let color = v[0].color;
        if let Some(first) = sections {
            if matches!(color >> 24, 1..=95) {
                super::sections::place(v, first, items);
            }
        }
        if color >> 24 == 255 {
            let n = v.iter().take_while(|p| p.color >> 24 == 255).count();
            crown(&mut out, &v[..n]);
            i += n;
            continue;
        }
        if matches!(color, 0x34434a | 0x323738 | 0x942e2d | 0x374744)
            && v.len() >= 72
            && v[8].uv == [0.; 2]
            && v[..72].iter().all(|p| p.color == color)
        {
            // Eight sectors with two triangles on the post and one on its lid.
            let [x, y, z] = v[8].xyz;
            let h = y - v[0].xyz[1];
            let base = Vec3::new(x, y - h, z);
            let r = v[0].xyz[0] - x;
            if (r - 0.09).abs() < 0.001 && (h - 0.92).abs() < 0.001 {
                turned(
                    &mut out,
                    base,
                    &[
                        (0., 0.122, IRON),
                        (0.065, 0.122, IRON),
                        (0.085, 0.107, IRON),
                        (0.16, 0.105, IRON),
                        (0.20, 0.086, IRON),
                    ],
                );
                turned(
                    &mut out,
                    base,
                    &[
                        (0.69, 0.075, IRON),
                        (0.715, 0.098, IRON),
                        (0.734, 0.098, BRASS),
                    ],
                );
                turned(
                    &mut out,
                    base,
                    &[
                        (0.79, 0.094, IRON),
                        (0.81, 0.098, BRASS),
                        (0.84, 0.08, IRON),
                        (0.875, 0.105, IRON),
                        (0.914, 0.099, IRON),
                        (0.951, 0.066, IRON),
                        (0.966, 0., IRON),
                    ],
                );
            } else if h > 3. && (0.07..0.09).contains(&r) {
                turned(
                    &mut out,
                    base,
                    &[
                        (0., 0.153, IRON),
                        (0.09, 0.15, IRON),
                        (0.13, 0.121, IRON),
                        (0.68, 0.11, IRON),
                        (0.72, 0.123, IRON),
                        (0.75, 0.123, BRASS),
                        (0.81, 0.073, IRON),
                    ],
                );
            } else if color == 0x942e2d || color == 0x374744 {
                let paint = 0xef000000 | color;
                turned(
                    &mut out,
                    base,
                    &[
                        (h - 0.105, r * 0.8, IRON),
                        (h - 0.076, r, BRASS),
                        (h - 0.026, r * 1.06, paint),
                        (h + 0.03, r, paint),
                        (h + 0.078, 0., paint),
                    ],
                );
            }
            i += 72;
        } else if matches!(color & 0xffffff, 0xad3731 | 0xc4862f | 0x25715f)
            && v.len() >= 36
            && v[..36]
                .as_chunks::<3>()
                .0
                .iter()
                .all(|t| t[0].xyz == v[0].xyz && t[0].color == color)
            && (Vec3::from(v[0].xyz).distance(Vec3::from(v[1].xyz)) - 0.132).abs() < 0.001
        {
            visor(&mut out, v);
            i += 36;
        } else if color == 0x8f6648
            && v.len() >= 120
            && v[..120].iter().all(|p| p.color == color)
            && (v[1].uv[0] - 1.7).abs() < 0.001
        {
            bench(&mut out, v);
            i += 120;
        } else {
            i += 3;
        }
    }
    data.extend_from_slice(&out);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn empty_sea_tile_has_no_street_detail() {
        let mut bytes = Vec::new();
        detail(&mut bytes, None, &mut vec![]);
        assert!(bytes.is_empty());
    }
    #[test]
    fn crown_keeps_original_vertices_and_adds_only_leaf_sprays() {
        let original = [
            Vertex {
                xyz: [1., 1., 1.],
                color: 0xff71813a,
                ..Default::default()
            },
            Vertex {
                xyz: [-1., -1., -1.],
                color: 0xff71813a,
                ..Default::default()
            },
            Vertex {
                color: 0xff71813a,
                ..Default::default()
            },
        ];
        let mut data = bytemuck::cast_slice(&original).to_vec();
        detail(&mut data, None, &mut vec![]);
        assert_eq!(&data[..72], bytemuck::cast_slice::<Vertex, u8>(&original));
        let extra: &[Vertex] = bytemuck::cast_slice(&data[72..]);
        assert_eq!(extra.len(), 18 * 6);
        assert!(extra
            .iter()
            .all(|v| v.color == 0xf071813a && Vec3::from(v.xyz).is_finite()));
    }
    fn assert_square(points: &[Vec3]) {
        let u = points[1] - points[0];
        let v = points[5] - points[0];
        assert!(u.length() > 0.001);
        assert!((u.length() / v.length() - 1.).abs() < 0.001);
        assert!(u.normalize().dot(v.normalize()).abs() < 0.001);
    }

    #[test]
    fn leaf_sprays_keep_their_aspect_on_tall_and_flat_trees() {
        for size in [
            Vec3::new(1., 5., 1.),
            Vec3::new(6., 1.8, 5.),
            Vec3::new(1., 2., 4.),
        ] {
            let mut bytes = Vec::new();
            crown(
                &mut bytes,
                &[
                    Vertex {
                        xyz: (-size).into(),
                        ..Default::default()
                    },
                    Vertex {
                        xyz: size.into(),
                        ..Default::default()
                    },
                ],
            );
            let verts: &[Vertex] = bytemuck::cast_slice(&bytes);
            assert_eq!(verts.len(), 18 * 6);
            for face in verts.as_chunks::<6>().0 {
                assert_square(&face.iter().map(|v| Vec3::from(v.xyz)).collect::<Vec<_>>());
            }
            for model in 0..3 {
                let mut bytes = Vec::new();
                model_crown(&mut bytes, model);
                let verts: &[Vertex] = bytemuck::cast_slice(&bytes);
                let leaves: Vec<_> = verts
                    .iter()
                    .filter(|v| v.color >> 24 == LEAVES >> 24)
                    .collect();
                assert_eq!(leaves.len(), 18 * 6);
                for face in leaves.as_chunks::<6>().0 {
                    let points = face
                        .iter()
                        .map(|v| {
                            let p = Vec3::from(v.xyz);
                            let [x, y] = v.uv;
                            assert!(y.abs() > 1.);
                            let radial = Vec3::new(p.x, 0., p.z).normalize();
                            let rise = (Vec3::Y - radial * (y.abs() - 4.)).normalize();
                            p * size + radial.cross(Vec3::Y) * x + rise * y.signum() * x.abs()
                        })
                        .collect::<Vec<_>>();
                    assert_square(&points);
                }
            }
        }
    }

    #[test]
    fn deciduous_canopy_has_low_forks_and_a_high_leader() {
        for model in 0..2 {
            let mut bytes = Vec::new();
            model_crown(&mut bytes, model);
            let verts: &[Vertex] = bytemuck::cast_slice(&bytes);
            let branches = verts.iter().take_while(|v| v.color >> 24 == 0);
            assert!(branches.clone().any(|v| v.xyz[1] <= 0.14));
            let leaves = &verts[branches.count()..];
            assert!(leaves.iter().filter(|v| v.xyz[1] < -0.3).count() >= 3 * 6);
            assert!(leaves.iter().any(|v| v.xyz[1] > 0.7));
        }
    }

    #[test]
    fn repeated_fixture_colours_require_a_matching_shape() {
        let mut lens = [Vertex {
            color: 0xad3731,
            ..Default::default()
        }; 36];
        let mut data = bytemuck::cast_slice(&lens).to_vec();
        detail(&mut data, None, &mut vec![]);
        assert_eq!(data.len(), 36 * 24);
        for i in 0..12 {
            let (s, c) = (i as f32 * TAU / 12.).sin_cos();
            lens[3 * i + 1].xyz = [0.132 * c, 0.132 * s, 0.];
        }
        let mut data = bytemuck::cast_slice(&lens).to_vec();
        detail(&mut data, None, &mut vec![]);
        assert_eq!(data.len(), (36 + 18 * 6) * 24);
    }
    #[test]
    fn truncated_furniture_is_untouched() {
        let mut data = bytemuck::cast_slice(
            &[Vertex {
                color: 0x34434a,
                ..Default::default()
            }; 69],
        )
        .to_vec();
        let before = data.clone();
        detail(&mut data, None, &mut vec![]);
        assert_eq!(data, before);
    }
}
