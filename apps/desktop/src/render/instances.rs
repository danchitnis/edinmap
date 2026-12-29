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
pub(super) struct Detail {
    pub distance: f32,
    pub leaves: bool,
    pub profiles: bool,
}
pub(super) struct Library {
    pub identity: w::Buffer,
    vertices: Option<w::Buffer>,
    ranges: Vec<Range<u32>>,
    pub extents: std::sync::Arc<[Vec3]>,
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
        let mut extents = vec![];
        let mut trees = [0; 3];
        for model in models.iter().chain(sections) {
            let start = data.len() as u32 / 24;
            data.extend_from_slice(model);
            if street_detail && ranges.len() < 3 {
                streetscape::model_crown(&mut data, ranges.len());
                trees[ranges.len()] = data.len() as u32 / 24;
            }
            let mut extent = Vec3::ZERO;
            for v in bytemuck::cast_slice::<_, Vertex>(&data[start as usize * 24..]) {
                extent = extent.max(Vec3::from(v.xyz).abs());
            }
            extents.push(extent);
            ranges.push(start..start + model.len() as u32 / 24);
        }
        let origin = [0f32, 0., 0., 1., 1., 1., 1., 0.];
        Self {
            identity: buffer(device, bytemuck::cast_slice(&origin)),
            vertices: (!data.is_empty()).then(|| buffer(device, &data)),
            ranges,
            extents: extents.into(),
            trees,
            sections: (!sections.is_empty()).then_some(models.len()),
        }
    }
    pub fn draw(
        &self,
        pass: &mut w::RenderPass,
        instances: &Instances,
        centre: Vec2,
        detail: Detail,
        visible: impl Fn(Vec3, Vec3) -> bool,
    ) {
        let Some(vertices) = &self.vertices else {
            return;
        };
        pass.set_vertex_buffer(0, vertices.slice(..));
        pass.set_vertex_buffer(1, instances.transforms.slice(..));
        for group in &instances.groups {
            let section = self.sections.is_some_and(|base| group.model >= base);
            if section && !detail.profiles {
                continue;
            }
            let range = match group.model {
                _ if section => detail.distance.clamp(75., 135.),
                0..=2 => 1450.,
                12..=17 | 24 => detail.distance.clamp(85., 350.),
                _ => 650.,
            };
            if group.centre.distance_squared(centre) < (range + group.radius).powi(2) {
                if !visible(group.origin, group.half) {
                    continue;
                }
                let mut vertices = self.ranges[group.model].clone();
                if detail.leaves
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
    origin: Vec3,
    half: Vec3,
    range: Range<u32>,
}
// Bound every placement under any yaw. Keep the existing distance
// thresholds separate from the actual bounds used by each camera.
fn bounds(batch: &[[f32; 8]], model: Vec3, tree: bool) -> (Vec3, Vec3) {
    let mut low = Vec3::splat(f32::INFINITY);
    let mut high = -low;
    let mut largest = Vec3::ZERO;
    for item in batch {
        let p = Vec3::from_slice(&item[1..4]);
        low = low.min(p);
        high = high.max(p);
        largest = largest.max(Vec3::from_slice(&item[5..8]).abs());
    }
    let size = model * largest;
    let radius = size.x.hypot(size.z);
    let mut extent = Vec3::new(radius, size.y, radius);
    if tree {
        // model_vertex can triple trunk width and sprayPoint sizes
        // the crown from height, even on very narrow street trees.
        extent = (extent * 3.).max(Vec3::splat(3. * largest.max_element()));
    }
    (
        (low + high) * 0.5,
        (high - low) * 0.5 + extent + Vec3::splat(1.5),
    )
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
    pub fn new(device: &w::Device, mut items: Vec<[f32; 8]>, extents: &[Vec3]) -> Option<Self> {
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
            let (origin, half) = bounds(batch, extents[model], model < 3);
            groups.push(Group {
                origin,
                half,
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
    fn placement_bounds_include_rotated_corners_and_narrow_tree_crowns() {
        let items = [
            [4., -12., 7., -9., 0., 2., 3., 4.],
            [4., 8., 26., 12., std::f32::consts::FRAC_PI_4, 2., 3., 4.],
        ];
        let (centre, half) = bounds(&items, Vec3::new(2., 3., 1.), false);
        for item in items {
            let [x, y, z, c, w, h, d, s] = transform(item);
            let corner = Vec3::new(x + 2. * w * c + d * s, y + 3. * h, z + 2. * w * s - d * c);
            assert!((corner - centre).abs().cmple(half).all());
        }
        let tree = [[0., 0., 0., 0., 0., 1., 20., 1.]];
        let (_, half) = bounds(&tree, Vec3::ONE, true);
        assert!(half.x >= 10. && half.z >= 10.);
    }
    #[test]
    fn rotation_and_non_uniform_scale() {
        let a = transform([4., 8., 7., -9., std::f32::consts::FRAC_PI_2, 2., 3., 4.]);
        assert_eq!(&a[..3], &[8., 7., -9.]);
        assert_eq!(&a[4..7], &[2., 3., 4.]);
        assert!(a[3].abs() < 1e-5 && (a[7] - 1.).abs() < 1e-5);
    }
}
