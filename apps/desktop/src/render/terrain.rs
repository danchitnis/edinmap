//! Split the ground index buffer into consecutive patches. The original
//! vertices, grid diagonals and shadow pass stay intact.
use super::*;

pub(super) struct Patch {
    centre: Vec3,
    half: Vec3,
    end: u32,
}

pub(super) fn grid(
    vertices: &[Vertex],
    offset: u32,
    cols: u32,
    rows: u32,
) -> (Vec<u32>, Vec<Patch>) {
    debug_assert_eq!(vertices.len(), ((cols + 1) * (rows + 1)) as usize);
    let mut indices = Vec::with_capacity((cols * rows * 6) as usize);
    let mut patches = vec![];
    const STEP: usize = 50;
    for y in (0..rows).step_by(STEP) {
        for x in (0..cols).step_by(STEP) {
            let right = (x + STEP as u32).min(cols);
            let bottom = (y + STEP as u32).min(rows);
            let mut low = Vec3::splat(f32::INFINITY);
            let mut high = -low;
            for row in y..=bottom {
                for col in x..=right {
                    let i = row * (cols + 1) + col;
                    let p = Vec3::from(vertices[i as usize].xyz);
                    low = low.min(p);
                    high = high.max(p);
                    if row < bottom && col < right {
                        let a = offset + i;
                        let b = a + cols + 1;
                        indices.extend_from_slice(&[a, b, a + 1, a + 1, b, b + 1]);
                    }
                }
            }
            patches.push(Patch {
                centre: (low + high) * 0.5,
                half: (high - low) * 0.5 + Vec3::splat(0.1),
                end: indices.len() as u32,
            });
        }
    }
    (indices, patches)
}

// Combine adjacent visible runs into one draw. The map's exaggerated
// vertical scale needs its own bounds, so the caller uses a full draw there.
pub(super) fn visible(
    patches: &[Patch],
    frustum: &Frustum,
    eye: Vec3,
    mut draw: impl FnMut(std::ops::Range<u32>),
) {
    let mut first = 0;
    let mut end = 0;
    for patch in patches {
        if !frustum.visible(patch.centre - eye, patch.half) {
            if first < end {
                draw(first..end);
            }
            first = patch.end;
        }
        end = patch.end;
    }
    if first < end {
        draw(first..end);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn patches_cover_the_same_grid_including_partial_edges() {
        let (cols, rows) = (103, 57);
        let vertices: Vec<_> = (0..=rows)
            .flat_map(|z| {
                (0..=cols).map(move |x| Vertex {
                    xyz: [x as f32, 0., z as f32],
                    ..Default::default()
                })
            })
            .collect();
        let (indices, patches) = grid(&vertices, 17, cols, rows);
        let mut cells = vec![];
        for face in indices.as_chunks::<6>().0 {
            let a = face[0];
            let b = a + cols + 1;
            assert_eq!(*face, [a, b, a + 1, a + 1, b, b + 1]);
            cells.push(a - 17);
        }
        cells.sort_unstable();
        assert!(cells
            .into_iter()
            .eq((0..rows).flat_map(|z| (0..cols).map(move |x| z * (cols + 1) + x))));
        let view = Frustum::new(Mat4::perspective_rh(1.06, 1.6, 13440., 0.14), 12000.);
        let mut runs = vec![];
        visible(&patches, &view, Vec3::new(50., 0., 200.), |r| runs.push(r));
        assert_eq!(runs.len(), 1);
        assert_eq!(runs[0], 0..indices.len() as u32);
        visible(&patches, &view, Vec3::new(50., 0., -5.), |_| {
            panic!("behind camera")
        });
        let mut clipped = vec![];
        visible(&patches, &view, Vec3::new(50., 0., 38.), |r| {
            clipped.push(r)
        });
        // At this angle the narrow final column is off the right edge,
        // and the last seven rows lie behind the eye.
        assert_eq!(clipped.len(), 1);
        assert_eq!(clipped[0], 0..100 * 50 * 6);
        clipped.clear();
        visible(&patches, &view, Vec3::new(60., 0., 48.), |r| {
            clipped.push(r)
        });
        assert_eq!(clipped.len(), 1);
        assert_eq!(clipped[0], 0..cols * 50 * 6);
    }
}
