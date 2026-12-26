//! Fit the six Blender profiles to EDM1 walls, before the renderer sorts
//! triangles by material. All placement is wall-local, with no district list.
use super::*;

pub(super) const COUNT: usize = 6;
const CORNICE: usize = 0;
const GUTTER: usize = 1;
const COPING: usize = 2;
const BAND: usize = 3;
const SILL: usize = 4;
const PIPE: usize = 5;

// Batch.quad emits ABC ACD. Require the UV rectangle and two vertical
// jambs. A triangle cut by a ridge or the side of a portal is not a wall.
pub(super) fn place(v: &[Vertex], start: usize, items: &mut Vec<[f32; 8]>) {
    let Some([a, b, c, d, e, f]) = v.first_chunk::<6>() else {
        return;
    };
    if a.xyz != d.xyz
        || c.xyz != e.xyz
        || a.uv != d.uv
        || c.uv != e.uv
        || a.xyz[1] != b.xyz[1]
        || f.xyz[1] != c.xyz[1]
        || a.uv[1] != b.uv[1]
        || f.uv[1] != c.uv[1]
        || a.uv[0] != f.uv[0]
        || b.uv[0] != c.uv[0]
        || v[..6].iter().any(|p| p.color != a.color)
    {
        return;
    }
    let point = |p: &Vertex| Vec2::new(p.xyz[0], p.xyz[2]);
    if point(a) != point(f) || point(b) != point(c) {
        return;
    }
    let edge = point(b) - point(a);
    let len = edge.length();
    let du = b.uv[0] - a.uv[0];
    let dv = c.uv[1] - b.uv[1];
    let height = c.xyz[1] - b.xyz[1];
    let top = c.xyz[1];
    if !(1.25..=128.).contains(&len)
        || !(0.4..=2.5).contains(&(du / len))
        || !(0.5..=2.).contains(&(dv / height))
        || height < 2.4
        || c.uv[1] < 2.45
    {
        return;
    }
    let style = (a.color >> 24) as usize;
    let family = if style > 65 {
        (style - 65) % 20
    } else {
        style % 20
    };
    let stone = matches!(family, 1 | 2 | 9 | 11 | 12 | 19) || style == 65;
    let metal = matches!(family, 4 | 8 | 10 | 16 | 17);
    let angle = edge.y.atan2(edge.x);
    let mut add = |slot: usize, t: f32, y: f32, w: f32, h: f32| {
        let p = point(a) + edge * t;
        items.push([(start + slot) as f32, p.x, y, p.y, angle, w, h, 1.]);
    };
    let trim = if metal {
        COPING
    } else if stone {
        CORNICE
    } else {
        GUTTER
    };
    add(trim, 0.5, top, len, 1.);
    let floor = a.xyz[1] - a.uv[1] * height / dv;
    let rise = top - floor;
    if stone && rise > 6. && a.uv[1] <= 0. && style != 65 {
        let first = if family >= 11 {
            3.2
        } else if family > 5 {
            3.95
        } else {
            3.25
        };
        let y = floor + first * height / dv;
        if y < top - 0.6 {
            add(BAND, 0.5, y, len, 1.);
        }
    }
    // Keep pipes away from split sections, open passages and shop fronts.
    if len >= 5.
        && a.uv[0].abs() < 0.4
        && a.uv[1] <= 0.
        && (3.2..=30.).contains(&rise)
        && !metal
        && style < 51
    {
        add(PIPE, 0.19 / len, floor, 1., rise - 0.12);
    }
    // District walls already have KIT1 trim. Legacy relief also has its
    // own upper windows. Match only complete procedural bays in facade().
    if style > 30 || !matches!(family, 1..=3 | 6 | 7) {
        return;
    }
    let pitch = if family > 2 { 3.45 } else { 2.9 };
    let storey = if family > 5 { 3.95 } else { 3.25 };
    let left = a.uv[0];
    let right = b.uv[0];
    if left < 0. || right > 256. || c.uv[1] > 100. {
        return;
    }
    for bay in (left / pitch).floor() as i32..=(right / pitch).floor() as i32 {
        let u = (bay as f32 + 0.5) * pitch;
        let width = pitch * 0.502;
        if u - width * 0.5 < left || u + width * 0.5 > right {
            continue;
        }
        for row in 0..=(c.uv[1] / storey).floor() as i32 {
            if row == 0 && style < 20 && bay % 5 == 1 {
                continue;
            }
            let low = (row as f32 + 0.237) * storey;
            if low < a.uv[1] + 0.19 || low + 0.57 * storey > c.uv[1] {
                continue;
            }
            add(
                SILL,
                (u - left) / du,
                floor + low * height / dv,
                width * len / du,
                1.,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wall() -> [Vertex; 6] {
        [
            (0., -20.),
            (5.8, -20.),
            (5.8, 6.5),
            (0., -20.),
            (5.8, 6.5),
            (0., 6.5),
        ]
        .map(|(u, v)| Vertex {
            xyz: [128., 42. + v, -800. + u],
            color: 0x01aa9988,
            uv: [u, v],
        })
    }

    #[test]
    fn only_complete_windows_receive_sills() {
        let mut items = Vec::new();
        place(&wall(), 25, &mut items);
        let sills: Vec<_> = items.iter().filter(|v| v[0] == 29.).collect();
        assert_eq!(sills.len(), 3);
        assert!(sills.iter().all(|v| v[2] > 42. && v[2] < 48.5));
        assert!(sills
            .iter()
            .all(|v| (v[4] - std::f32::consts::FRAC_PI_2).abs() < 0.001));
        assert_eq!(items[0][0], 25.);
        assert_eq!(items[0][2], 48.5);
        assert!(items.iter().any(|v| v[0] == 30. && v[2] == 42.));
    }

    #[test]
    fn ignore_partial_or_mixed_faces() {
        let mut items = Vec::new();
        let mut v = wall();
        place(&v[..3], 25, &mut items);
        v[5].xyz[0] += 1.;
        place(&v, 25, &mut items);
        v = wall();
        v[2].color = 0;
        place(&v, 25, &mut items);
        assert!(items.is_empty());
    }

    // Exercise the real renderer preparation path across a complete installed city.
    #[test]
    #[ignore = "requires EDINMAP_TEST_CITY pointing to the extracted Edinburgh edition"]
    fn check_city_coverage() -> Result<()> {
        let root = std::env::var_os("EDINMAP_TEST_CITY").context("Missing city")?;
        let city = City::open(std::path::Path::new(&root))?;
        assert_eq!(city.city, "edinburgh");
        let mut totals = [0usize; COUNT];
        let mut covered = 0;
        let mut empty = 0;
        let mut peak = 0;
        let count = city.grid.rows * city.grid.cols;
        for id in 0..count {
            let mut tile = city.load(id)?;
            let mut items = vec![];
            empty += usize::from(tile.vertices.is_empty());
            assert!(!tile.texture.is_empty());
            let original = tile.vertices.len();
            streetscape::detail(&mut tile.vertices, Some(city.models.len()), &mut items);
            assert!(tile.vertices.len() >= original && tile.vertices.len().is_multiple_of(72));
            covered += usize::from(!items.is_empty());
            peak = peak.max(items.len());
            for item in &items {
                assert!(
                    item.iter().all(|n| n.is_finite())
                        && item[5..].iter().all(|n| *n > 0. && *n <= 128.),
                    "invalid section {id} {item:?}"
                );
                totals[item[0] as usize - city.models.len()] += 1;
            }
            println!("tile {id} sections {}", items.len());
        }
        assert!(totals.iter().all(|n| *n > 0));
        println!("{count} tiles · {empty} empty meshes · {covered} with profiles · {totals:?} · peak {peak}");
        Ok(())
    }
}
