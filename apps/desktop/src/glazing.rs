//! Resolve EDM1 window materials on the loading thread, before either the
//! renderer or the static lighting exporter sees them. No camera-dependent
//! matching, tile ID list or changes to the packed data / collision rings.
use glam::Vec2;

#[repr(C)]
#[derive(Default, Copy, Clone, bytemuck::Pod, bytemuck::Zeroable)]
pub(crate) struct Vertex {
    pub xyz: [f32; 3],
    pub color: u32,
    pub uv: [f32; 2],
}

const BOX: usize = 30; // four sides and a lid, two triangles per face
const WINDOW: usize = 5 * BOX;
const GLASS: u32 = 0x354552;
const GLASS_KIND: u32 = (-11i32 as u32) << 24;
const PUBLIC_GLASS: u32 = (-15i32 as u32) << 24;
const BACKING: u32 = 65 << 24;

fn xz(v: &Vertex) -> Vec2 {
    Vec2::new(v.xyz[0], v.xyz[2])
}
struct Edge {
    start: Vec2,
    axis: Vec2,
    length: f32,
    panes: Vec<usize>,
    bottom: f32,
    top: f32,
    eave: f32,
}
impl Edge {
    fn contains(&self, p: Vec2) -> bool {
        let delta = p - self.start;
        delta.perp_dot(self.axis).abs() < 0.003
            && (-0.003..=self.length + 0.003).contains(&delta.dot(self.axis))
    }
}

fn edges(buildings: &[Vec<Vec<f32>>]) -> Vec<Edge> {
    let mut edges = vec![];
    for ring in buildings.iter().filter_map(|b| b.first()) {
        let points = ring.as_chunks::<2>().0;
        for (a, b) in points.iter().zip(points.iter().cycle().skip(1)) {
            let start = Vec2::from(*a) * 0.1;
            let delta = Vec2::from(*b) * 0.1 - start;
            if delta.length() >= 2.999 {
                edges.push(Edge {
                    start,
                    axis: delta.normalize(),
                    length: delta.length(),
                    panes: vec![],
                    bottom: f32::INFINITY,
                    top: f32::NEG_INFINITY,
                    eave: f32::NEG_INFINITY,
                });
            }
        }
    }
    edges
}

// Exact untyped EDM1 material constants from the Edinburgh model builders.
// Check the entire packed word: a wall, roof or painted trim with a different
// style must not inherit glass from a similar colour.
fn public_glass(packed: u32) -> bool {
    matches!(
        packed,
        0x364653 | 0x405061 | 0x373b40 | 0x35404a // New Town, libraries, Muirhouse, Inveresk
        | 0x344251 | 0x446479 | 0x344953 | 0x373739 // civic buildings and landmarks
        | 0x35383c | 0x445666 | 0x384650 | 0x3e505d // castle, dormers and arches
        | 0x33434c | 0x43515a | 0x304550 | 0x394148 // campus window panels
        | 0x354351 | 0x182837 | 0x465462 // airport curtain wall, doors and ribbons
        | 0x263540 // entrance transoms
    )
}

pub fn prepare(vertices: &mut [Vertex], buildings: &[Vec<Vec<f32>>]) {
    let mut relief = false;
    for tri in vertices.as_chunks_mut::<3>().0 {
        let material = tri[0].color;
        relief |= material == GLASS;
        if public_glass(material)
            && tri.iter().all(|v| v.color == material)
            && tri.iter().any(|v| (v.xyz[1] - tri[0].xyz[1]).abs() > 0.001)
        {
            for v in tri {
                v.color |= PUBLIC_GLASS;
            }
        }
    }
    if relief {
        fit_relief(vertices, buildings);
    }
}

// cities/edinburgh/facades.ts emits five consecutive boxes per opening.
fn fit_relief(vertices: &mut [Vertex], buildings: &[Vec<Vec<f32>>]) {
    let mut edges = edges(buildings);
    // Check the complete relief signature before interpreting a colour as
    // glass. The first and opposite corners straddle the footprint edge.
    let mut start = 0;
    while start + WINDOW <= vertices.len() {
        let window = &vertices[start..start + WINDOW];
        if window[0].color != GLASS
            || window[1].uv != [1.22, 0.]
            || window[BOX].color != 0xd0c1a5
            || window[2 * BOX].color != 0xb29e82
            || window[3 * BOX].color != 0xd6cfbd
            || window[4 * BOX].color != 0xd6cfbd
        {
            start += 3;
            continue;
        }
        let centre = (xz(&window[0]) + xz(&window[12])) * 0.5;
        let along = xz(&window[1]) - xz(&window[0]);
        if let Some(edge) = edges
            .iter_mut()
            .find(|e| e.contains(centre) && e.axis.dot(along) > 1.219)
        {
            edge.panes.push(start);
            edge.bottom = edge.bottom.min(window[BOX].xyz[1]);
            edge.top = edge.top.max(window[2 * BOX + 2].xyz[1]);
        }
        start += WINDOW;
    }
    edges.retain(|e| !e.panes.is_empty());
    // A passage or roof ridge can split the same wall into many quads.
    // Retain its original style for the ground floor. The upper wall must
    // never generate a second set of windows behind the modelled panes.
    for tri in vertices.as_chunks_mut::<3>().0 {
        if !matches!(tri[0].color >> 24, 1..=10 | 21..=30) {
            continue;
        }
        let a = xz(&tri[0]);
        let b = xz(&tri[1]);
        if let Some(edge) = edges
            .iter_mut()
            .find(|e| e.contains(a) && e.contains(b) && e.axis.dot(b - a) > 0.)
        {
            for v in tri {
                edge.eave = edge.eave.max(v.xyz[1]);
                v.color += BACKING;
            }
        }
    }
    for edge in edges {
        if edge.eave <= edge.bottom || edge.top <= edge.bottom {
            continue;
        }
        // The legacy model assumed a two-metre roof. Fit the complete
        // opening and its trim beneath the actual eave, anchoring the sill.
        let fit = ((edge.eave - 0.25 - edge.bottom) / (edge.top - edge.bottom)).clamp(0.8, 1.);
        for first in edge.panes {
            let window = &mut vertices[first..first + WINDOW];
            for v in &mut window[..BOX] {
                v.color |= GLASS_KIND;
            }
            if fit < 1. {
                for v in window {
                    v.xyz[1] = edge.bottom + (v.xyz[1] - edge.bottom) * fit;
                }
            }
        }
    }
}

// Run with --verify so regressions in the pack are caught even for
// façades outside the saved cameras' view frusta.
#[derive(Default)]
pub struct Audit {
    relief_faces: usize,
    public_faces: usize,
    bays: usize,
    backing: usize,
}

impl Audit {
    pub fn add(
        &mut self,
        vertices: &[Vertex],
        instances: &[[f32; 8]],
        id: i32,
    ) -> anyhow::Result<()> {
        self.bays += instances.iter().filter(|v| v[0] == 14.).count();
        for tri in vertices.as_chunks::<3>().0 {
            let packed = tri[0].color;
            anyhow::ensure!(
                packed != GLASS,
                "Unresolved window relief in cell {id} at {:?}",
                tri[0].xyz
            );
            self.relief_faces += usize::from(packed == (GLASS | GLASS_KIND));
            self.public_faces += usize::from(packed >> 24 == PUBLIC_GLASS >> 24);
            self.backing += usize::from(matches!(packed >> 24, 66..=95));
        }
        Ok(())
    }
    pub fn report(&self, models: &[Vec<u8>]) -> anyhow::Result<()> {
        if self.bays > 0 {
            // KIT1 type 14 has a centre pane and two angled returns.
            let faces = models[14]
                .as_chunks::<72>()
                .0
                .iter()
                .filter(|tri| tri[15] == (GLASS_KIND >> 24) as u8)
                .count();
            anyhow::ensure!(faces >= 3 * 2, "Bay model is missing its glass faces");
        }
        println!(
            "Glazing · {} legacy pane triangles, {} backing triangles, {} public glass triangles, {} bay instances",
            self.relief_faces, self.backing, self.public_faces, self.bays
        );
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_untyped_vertical_glass_panels_receive_the_public_material() {
        let mut tri = [Vertex {
            color: 0x364653,
            ..Default::default()
        }; 3];
        tri[1].xyz[0] = 2.;
        tri[2].xyz[2] = 1.;
        prepare(&mut tri, &[]);
        assert_eq!(tri[0].color, 0x364653);
        tri[2].xyz = [0., 1., 0.];
        for color in [GLASS, 0x01364653, 0x364654, 0x364653] {
            for v in &mut tri {
                v.color = color;
            }
            prepare(&mut tri, &[]);
            let expected = if color == 0x364653 {
                PUBLIC_GLASS | color
            } else {
                color
            };
            assert!(tri.iter().all(|v| v.color == expected));
        }
    }

    #[test]
    fn relief_covers_only_its_own_split_wall_and_stays_under_the_roof() {
        let mut mesh = [Vertex::default(); WINDOW + 9];
        for (b, c) in [GLASS, 0xd0c1a5, 0xb29e82, 0xd6cfbd, 0xd6cfbd]
            .into_iter()
            .enumerate()
        {
            for v in &mut mesh[b * BOX..(b + 1) * BOX] {
                v.color = c;
                v.xyz[1] = 4.;
            }
        }
        mesh[0].xyz = [1., 4., -0.08];
        mesh[1].xyz = [2.22, 4., -0.08];
        mesh[1].uv = [1.22, 0.];
        mesh[12].xyz = [2.22, 4., 0.08];
        mesh[2 * BOX + 2].xyz[1] = 9.;
        for (tri, (start, z)) in
            mesh[WINDOW..]
                .as_chunks_mut::<3>()
                .0
                .iter_mut()
                .zip([(0., 0.), (2., 0.), (0., 4.)])
        {
            for v in &mut *tri {
                v.color = 0x01808080;
            }
            tri[0].xyz = [start, 0., z];
            tri[1].xyz = [start + 2., 0., z];
            tri[2].xyz = [start + 2., 8.5, z];
        }
        let buildings = [vec![vec![0., 0., 40., 0., 40., 40., 0., 40.]]];
        prepare(&mut mesh, &buildings);
        assert!(mesh[..BOX].iter().all(|v| v.color == GLASS | GLASS_KIND));
        assert_eq!(mesh[BOX].xyz[1], 4.);
        assert_eq!(mesh[2 * BOX + 2].xyz[1], 8.25);
        assert_eq!(mesh[WINDOW].color >> 24, 66);
        assert_eq!(mesh[WINDOW + 3].color >> 24, 66);
        assert_eq!(mesh[WINDOW + 6].color >> 24, 1);
        let copy = mesh;
        prepare(&mut mesh, &buildings);
        assert_eq!(
            bytemuck::cast_slice::<_, u8>(&copy),
            bytemuck::cast_slice::<_, u8>(&mesh)
        );
    }
}
