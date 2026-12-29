//! Split the ground index buffer into consecutive patches. The original
//! vertices and grid diagonals stay intact.
use super::*;

pub(super) struct Patch {
    centre: Vec3,
    half: Vec3,
    end: u32,
}

// Local city batches are already in draw order. Bound runs of complete
// triangles, allowing for signalPoint's expanding lens in the vertex shader.
// Patch ends are relative to the beginning of each material range.
pub(super) fn triangles(vertices: &[Vertex]) -> Vec<Patch> {
    let mut end = 0;
    vertices
        .chunks(384 * 3)
        .map(|batch| {
            let mut low = Vec3::splat(f32::INFINITY);
            let mut high = -low;
            for v in batch {
                let p = Vec3::from(v.xyz);
                low = low.min(p);
                high = high.max(p);
            }
            end += batch.len() as u32;
            Patch {
                centre: (low + high) * 0.5,
                half: (high - low) * 0.5 + Vec3::splat(1.5),
                end,
            }
        })
        .collect()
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
    draw: impl FnMut(std::ops::Range<u32>),
) {
    visible_where(patches, |p, half| frustum.visible(p - eye, half), draw)
}

pub(super) fn visible_where(
    patches: &[Patch],
    visible: impl Fn(Vec3, Vec3) -> bool,
    mut draw: impl FnMut(std::ops::Range<u32>),
) {
    let mut first = 0;
    let mut end = 0;
    for patch in patches {
        if !visible(patch.centre, patch.half) {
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
    fn triangle_runs_keep_partial_batches_and_skip_hidden_faces() {
        let mut points = vec![
            Vertex {
                xyz: [0., 0., -20.],
                ..Default::default()
            };
            384 * 6 + 3
        ];
        for v in &mut points[384 * 3..384 * 6] {
            v.xyz[2] = 20.;
        }
        let view = Frustum::new(Mat4::perspective_rh(1.06, 1.6, 13440., 0.14), 12000.);
        let mut runs = vec![];
        visible(&triangles(&points), &view, Vec3::ZERO, |r| runs.push(r));
        assert_eq!(runs, [0..1152, 2304..2307]);
    }
    #[test]
    fn shadow_batches_merge_adjacent_visible_runs_without_bridging_gaps() {
        let patches: Vec<_> = (0..7)
            .map(|i| Patch {
                centre: Vec3::X * i as f32,
                half: Vec3::ONE,
                end: (i + 1) * 3,
            })
            .collect();
        let mut runs = vec![];
        visible_where(
            &patches,
            |p, _| matches!(p.x as u32, 1 | 2 | 5),
            |range| runs.push(range),
        );
        assert_eq!(runs, [3..9, 15..18]);
    }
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
