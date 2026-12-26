// All tiles share one immutable model buffer. Each placement needs 32 bytes.
// Cluster architectural trim locally so a whole district is never submitted
// just to see the sills and balconies on the nearest street.
use super::*;
use std::ops::Range;
pub(super) const ATTRS: [w::VertexAttribute; 2] = w::vertex_attr_array![3=>Float32x4,4=>Float32x4];
pub(super) fn layout() -> w::VertexBufferLayout<'static> {
    w::VertexBufferLayout {
        array_stride: 32,
        step_mode: w::VertexStepMode::Instance,
        attributes: &ATTRS,
    }
}
fn buffer(device: &w::Device, bytes: &[u8]) -> w::Buffer {
    device.create_buffer_init(&w::util::BufferInitDescriptor {
        label: Some("District geometry"),
        contents: bytes,
        usage: w::BufferUsages::VERTEX,
    })
}
pub(super) struct Library {
    pub identity: w::Buffer,
    vertices: Option<w::Buffer>,
    ranges: Vec<Range<u32>>,
    trees: [u32; 3],
    pub sections: Option<usize>,
}
impl Library {
    pub fn new(
        device: &w::Device,
        models: &[Vec<u8>],
        street_detail: bool,
        sections: &[Vec<u8>],
    ) -> Self {
        let mut data = Vec::new();
        let mut ranges = vec![];
        let mut trees = [0; 3];
        for model in models.iter().chain(sections) {
            let start = data.len() as u32 / 24;
            data.extend_from_slice(model);
            if street_detail && ranges.len() < 3 {
                streetscape::model_crown(&mut data, ranges.len());
                trees[ranges.len()] = data.len() as u32 / 24;
            }
            ranges.push(start..start + model.len() as u32 / 24);
        }
        let origin = [0f32, 0., 0., 1., 1., 1., 1., 0.];
        Self {
            identity: buffer(device, bytemuck::cast_slice(&origin)),
            vertices: (!data.is_empty()).then(|| buffer(device, &data)),
            ranges,
            trees,
            sections: (!sections.is_empty()).then_some(models.len()),
        }
    }
    pub fn draw(
        &self,
        pass: &mut w::RenderPass,
        instances: &Instances,
        centre: Vec2,
        detail: f32,
        leaves: bool,
        profiles: bool,
    ) {
        let Some(vertices) = &self.vertices else {
            return;
        };
        pass.set_vertex_buffer(0, vertices.slice(..));
        pass.set_vertex_buffer(1, instances.transforms.slice(..));
        for group in &instances.groups {
            let section = self.sections.is_some_and(|base| group.model >= base);
            if section && !profiles {
                continue;
            }
            let range = match group.model {
                _ if section => detail.clamp(75., 135.),
                0..=2 => 1450.,
                12..=17 | 24 => detail.clamp(85., 350.),
                _ => 650.,
            };
            if group.centre.distance_squared(centre) < (range + group.radius).powi(2) {
                let mut vertices = self.ranges[group.model].clone();
                if leaves
                    && group.model < 3
                    && self.trees[group.model] > 0
                    && group.centre.distance_squared(centre) < (210. + group.radius).powi(2)
                {
                    vertices.end = self.trees[group.model];
                }
                pass.draw(vertices, group.range.clone());
            }
        }
    }
}
struct Group {
    model: usize,
    centre: Vec2,
    radius: f32,
    range: Range<u32>,
}
pub(super) struct Instances {
    transforms: w::Buffer,
    groups: Vec<Group>,
}
fn transform([_, x, y, z, angle, w, h, d]: [f32; 8]) -> [f32; 8] {
    let (sin, cos) = angle.sin_cos();
    [x, y, z, cos, w, h, d, sin]
}
// KIT1 keeps façade trim in slots 12–17 and 24.
fn cluster_size(model: usize) -> f32 {
    if matches!(model, 12..=17 | 24..) {
        125.
    } else {
        625.
    }
}
impl Instances {
    pub fn new(device: &w::Device, mut items: Vec<[f32; 8]>) -> Option<Self> {
        if items.is_empty() {
            return None;
        }
        let key = |q: &[f32; 8]| {
            let step = cluster_size(q[0] as usize);
            (
                q[0] as usize,
                (q[1] / step).floor() as i32,
                (q[3] / step).floor() as i32,
            )
        };
        items.sort_unstable_by_key(key);
        let mut start = 0;
        let mut groups = vec![];
        for batch in items.chunk_by(|a, b| key(a) == key(b)) {
            let (model, x, z) = key(&batch[0]);
            let scale = cluster_size(model);
            let end = start + batch.len() as u32;
            groups.push(Group {
                model,
                centre: Vec2::new(x as f32 + 0.5, z as f32 + 0.5) * scale,
                radius: scale * 0.708,
                range: start..end,
            });
            start = end;
        }
        for item in &mut items {
            *item = transform(*item)
        }
        Some(Self {
            transforms: buffer(device, bytemuck::cast_slice(&items)),
            groups,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rotation_and_non_uniform_scale() {
        let a = transform([4., 8., 7., -9., std::f32::consts::FRAC_PI_2, 2., 3., 4.]);
        assert_eq!(&a[..3], &[8., 7., -9.]);
        assert_eq!(&a[4..7], &[2., 3., 4.]);
        assert!(a[3].abs() < 1e-5 && (a[7] - 1.).abs() < 1e-5);
    }
}
