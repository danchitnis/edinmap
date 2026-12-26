//! City materials and architectural profiles from tools/bake-city.py.
//! Layer-major RGBA8, each tile followed by all mip levels down to 1x1.
use super::*;
use std::path::PathBuf;

const SIDE: u32 = 512;
const CITY: u32 = 28;
const LEVELS: u32 = SIDE.ilog2() + 1;
const TILE_BYTES: usize = ((4 * SIDE * SIDE - 1) / 3 * 4) as usize;

struct Pack<'a> {
    tiles: &'a [u8],
    sections: Vec<Vec<u8>>,
}

fn payload(bytes: &[u8]) -> Option<Pack<'_>> {
    let data = bytes.strip_prefix(b"EMT5")?;
    let (tiles, extra) = data.split_at_checked(CITY as usize * TILE_BYTES)?;
    if extra.len() > 128 * 1024 {
        return None;
    }
    let models = crate::city::decode_models(extra).ok()?;
    if models.len() != sections::COUNT
        || models.iter().any(|m| {
            m.as_chunks::<24>().0.iter().any(|raw| {
                let v: Vertex = bytemuck::pod_read_unaligned(raw);
                v.color >> 24 != 0 || v.xyz.iter().any(|n| n.abs() > 1.) || v.uv != [0.; 2]
            })
        })
    {
        return None;
    }
    Some(Pack {
        tiles,
        sections: models,
    })
}

// Finder builds are self-contained. A command-line build can use the
// checkout's shared bakes or the sibling folder in a desktop release.
pub(super) fn path(city: &City, file: &str) -> Option<PathBuf> {
    if city.city != "edinburgh" {
        return None;
    }
    let exe = std::env::current_exe().ok()?;
    let parent = exe.parent()?;
    if parent.ends_with("Contents/MacOS") {
        return Some(parent.parent()?.join("Resources").join(file));
    }
    let shared = PathBuf::from("data/edinburgh/blender").join(file);
    if shared.is_file() {
        return Some(shared);
    }
    Some(city.root.parent()?.join("blender").join(file))
}

pub(super) fn upload(
    device: &w::Device,
    queue: &w::Queue,
    city: &City,
) -> (w::TextureView, w::Sampler, usize, Vec<Vec<u8>>) {
    let file = path(city, "materials.bin").and_then(|p| {
        let len = p.metadata().ok()?.len();
        if len > (CITY as usize * TILE_BYTES + 4 + 128 * 1024) as u64 {
            return None;
        }
        std::fs::read(p).ok()
    });
    let (side, levels, layers, bytes, sections) = match file.as_deref().and_then(payload) {
        Some(Pack {
            tiles: bytes,
            sections,
        }) => {
            let layers = (bytes.len() / TILE_BYTES) as u32;
            println!(
                "Material tiles · {layers} × {SIDE}² · {} bytes",
                bytes.len()
            );
            (SIDE, LEVELS, layers, bytes, sections)
        }
        // A one-pixel array selects the original shader path.
        None => {
            if file.is_some() {
                eprintln!("Invalid materials. Using procedural surfaces.");
            }
            (1, 1, CITY, &[128u8; 4 * CITY as usize][..], vec![])
        }
    };
    let texture = device.create_texture_with_data(
        queue,
        &w::TextureDescriptor {
            label: Some("Surface materials"),
            size: w::Extent3d {
                width: side,
                height: side,
                depth_or_array_layers: layers,
            },
            mip_level_count: levels,
            sample_count: 1,
            dimension: w::TextureDimension::D2,
            format: COLOR,
            usage: w::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
        },
        w::util::TextureDataOrder::LayerMajor,
        bytes,
    );
    let sampler = device.create_sampler(&w::SamplerDescriptor {
        address_mode_u: w::AddressMode::Repeat,
        address_mode_v: w::AddressMode::Repeat,
        mag_filter: w::FilterMode::Linear,
        min_filter: w::FilterMode::Linear,
        mipmap_filter: w::FilterMode::Linear,
        ..Default::default()
    });
    (
        texture.create_view(&Default::default()),
        sampler,
        bytes.len() + sections.iter().map(Vec::len).sum::<usize>(),
        sections,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_header_layers_and_all_mips() {
        let mut pack = b"EMT5".to_vec();
        assert!(payload(&[]).is_none());
        pack.resize(4 + CITY as usize * TILE_BYTES, 0);
        assert!(payload(&pack).is_none());
        pack.extend_from_slice(b"KIT1");
        for _ in 0..sections::COUNT {
            pack.extend_from_slice(&72u32.to_le_bytes());
            pack.extend_from_slice(&[0; 72]);
        }
        assert_eq!(payload(&pack).unwrap().sections.len(), sections::COUNT);
        pack[0] = b'X';
        assert!(payload(&pack).is_none());
        pack[0] = b'E';
        pack.pop();
        assert!(payload(&pack).is_none());
    }
}
