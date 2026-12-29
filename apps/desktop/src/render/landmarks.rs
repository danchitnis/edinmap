//! Blender detail for matching Edinburgh geometry. The streamed tile owns
//! visibility, so a distant proxy never gets a second set of ornaments.
use super::*;

struct Site {
    cell: i32,
    range: std::ops::Range<u32>,
    centre: Vec3,
    half: Vec3,
}

fn word(data: &mut &[u8]) -> Option<[u8; 4]> {
    let (head, tail) = data.split_first_chunk()?;
    *data = tail;
    Some(*head)
}

fn decode(bytes: &[u8], revision: &str) -> Option<(Vec<Site>, Vec<u8>)> {
    let mut data = bytes.strip_prefix(b"ELM1")?;
    let (pack, rest) = data.split_at_checked(64)?;
    // These editions share all buildings. Only transport overlays,
    // street surfaces, trees and furniture differ from the original survey.
    // Any other geometry revision needs its own matching landmark pack.
    const LOCAL: &str = "b411a9e21e45b0da7572de178371bb5bc63810fd48be386bc1ffe506c09d2763";
    const PUBLIC: &str = "ae14aa677365e592ca7bf80df65fd0f31b258274dc1d4c4034d451103d434033";
    const FITTED_LOCAL: &str = "24707d3f2a844027fb3eac25679b1883356138060967911b21a395efb01bfcd3";
    const FITTED_PUBLIC: &str = "8daf7693fb37da4653a2cf8bfc2c76a5852ee2da3ba5656544c653414e3c0470";
    const VERGES_LOCAL: &str = "f5125aa648c7cc2228cc3ad657d0c052220fcfb6e51fa7e812eb5a106beb23c5";
    const KERBSIDES_LOCAL: &str =
        "3b4ffb7286e8e3ac8992495dd4dcf41a5ef573bf0e6f6b888507fb976a15449a";
    const CROWNS_LOCAL: &str = "9342780f00d2896a602e850e18bccfdbd547a56e245f07e9eba8a2ea274edc68";
    let compatible = matches!(
        revision,
        PUBLIC | FITTED_LOCAL | FITTED_PUBLIC | VERGES_LOCAL | KERBSIDES_LOCAL | CROWNS_LOCAL
    );
    if revision.as_bytes() != pack && !(compatible && pack == LOCAL.as_bytes()) {
        return None;
    }
    data = rest;
    let count = u32::from_le_bytes(word(&mut data)?);
    if !(1..=256).contains(&count) {
        return None;
    }
    let mut sites = Vec::new();
    let mut vertices = Vec::with_capacity(data.len());
    for _ in 0..count {
        let cell = i32::from_le_bytes(word(&mut data)?);
        let n = u32::from_le_bytes(word(&mut data)?);
        if cell < 0 || n == 0 || n % 3 != 0 {
            return None;
        }
        let start = (vertices.len() / size_of::<Vertex>()) as u32;
        let (raw, rest) = data.split_at_checked(n as usize * size_of::<Vertex>())?;
        data = rest;
        let mut low = Vec3::splat(f32::INFINITY);
        let mut high = -low;
        for v in raw.as_chunks::<{ size_of::<Vertex>() }>().0 {
            let vertex: Vertex = bytemuck::pod_read_unaligned(v);
            let p = Vec3::from(vertex.xyz);
            if !p.is_finite()
                || p.abs().max_element() > 50000.
                || vertex.uv != [0.; 2]
                || !matches!(vertex.color >> 24, 0 | 238 | 239 | 241 | 251)
            {
                return None;
            }
            low = low.min(p);
            high = high.max(p);
        }
        sites.push(Site {
            cell,
            range: start..start + n,
            centre: (low + high) * 0.5,
            half: (high - low) * 0.5,
        });
        vertices.extend_from_slice(raw);
    }
    data.is_empty().then_some((sites, vertices))
}

#[derive(Default)]
pub(super) struct Library {
    sites: Vec<Site>,
    vertices: Option<w::Buffer>,
    pub bytes: usize,
}

impl Library {
    pub fn new(device: &w::Device, city: &City) -> Self {
        let path = materials::path(city, "landmarks.bin");
        let Some(path) = path.filter(|p| p.is_file()) else {
            return Self::default();
        };
        let Some((sites, data)) = path
            .metadata()
            .ok()
            .filter(|m| m.len() <= 32 << 20)
            .and_then(|_| std::fs::read(&path).ok())
            .and_then(|v| decode(&v, &city.revision))
        else {
            eprintln!(
                "Skipping invalid or mismatched landmark pack {}",
                path.display()
            );
            return Self::default();
        };
        println!(
            "Blender landmarks · {} sites · {} bytes",
            sites.len(),
            data.len()
        );
        let vertices = device.create_buffer_init(&w::util::BufferInitDescriptor {
            label: Some("Blender landmarks"),
            contents: &data,
            usage: w::BufferUsages::VERTEX,
        });
        Self {
            sites,
            vertices: Some(vertices),
            bytes: data.len(),
        }
    }

    pub fn has_cell(&self, id: i32) -> bool {
        self.sites.iter().any(|site| site.cell == id)
    }

    pub fn draw(
        &self,
        pass: &mut w::RenderPass<'_>,
        cell: i32,
        visible: impl Fn(Vec3, Vec3) -> bool,
    ) {
        if let Some(vertices) = &self.vertices {
            for site in &self.sites {
                if site.cell == cell && visible(site.centre, site.half) {
                    pass.set_vertex_buffer(0, vertices.slice(..));
                    pass.draw(site.range.clone(), 0..1);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn require_matching_complete_finite_landmarks() {
        let revision = "a".repeat(64);
        let mut bytes = b"ELM1".to_vec();
        bytes.extend_from_slice(revision.as_bytes());
        for value in [2_u32, 425, 3] {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
        let v = Vertex {
            xyz: [2., 4., 5.],
            ..Default::default()
        };
        bytes.extend_from_slice(bytemuck::cast_slice(&[v; 3]));
        bytes.extend_from_within(72..);
        let (sites, data) = decode(&bytes, &revision).unwrap();
        assert_eq!(data.len(), 144);
        assert_eq!(sites[1].range, 3..6);
        assert_eq!(sites[0].centre, Vec3::from(v.xyz));
        assert!(decode(&bytes, "b").is_none());
        for len in 0..bytes.len() {
            assert!(decode(&bytes[..len], &revision).is_none());
        }
        bytes[80..84].copy_from_slice(&f32::NAN.to_le_bytes());
        assert!(decode(&bytes, &revision).is_none());
    }
}
