use super::*;
// Whole passes only. Map a free slot after submission and consume completed
// slots on subsequent redraws. Timer pressure must never stall presentation.
struct Slot {
    buffer: w::Buffer,
    ready: Option<std::sync::mpsc::Receiver<bool>>,
    active: u32,
}
pub struct Timings {
    set: Option<w::QuerySet>,
    resolve: w::Buffer,
    slots: Vec<Slot>,
    index: Option<usize>,
    period: f32,
    pub ms: Option<[f32; 4]>,
    pub last_shadow: f32,
}
impl Timings {
    pub fn new(device: &w::Device, queue: &w::Queue) -> Self {
        let supported = device.features().contains(w::Features::TIMESTAMP_QUERY);
        let buffer = |usage| {
            device.create_buffer(&w::BufferDescriptor {
                label: Some("Time samples"),
                size: 256,
                usage,
                mapped_at_creation: false,
            })
        };
        Self {
            set: supported.then(|| {
                device.create_query_set(&w::QuerySetDescriptor {
                    label: None,
                    ty: w::QueryType::Timestamp,
                    count: 16,
                })
            }),
            resolve: buffer(w::BufferUsages::QUERY_RESOLVE | w::BufferUsages::COPY_SRC),
            slots: (0..4)
                .map(|_| Slot {
                    buffer: buffer(w::BufferUsages::MAP_READ | w::BufferUsages::COPY_DST),
                    ready: None,
                    active: 0,
                })
                .collect(),
            period: queue.get_timestamp_period() / 1e6,
            index: None,
            ms: None,
            last_shadow: 0.,
        }
    }
    pub fn begin(&mut self, device: &w::Device, enabled: bool) {
        if self.set.is_none() {
            return;
        }
        if !enabled && self.ms.is_none() && self.slots.iter().all(|s| s.ready.is_none()) {
            return;
        }
        device.poll(w::Maintain::Poll);
        for slot in &mut self.slots {
            let Some(ok) = slot.ready.as_ref().and_then(|r| r.try_recv().ok()) else {
                continue;
            };
            slot.ready = None;
            if !ok {
                self.ms = None;
                continue;
            }
            if enabled && slot.active != 0 {
                let data = slot.buffer.slice(..128).get_mapped_range();
                let ticks: &[u64] = bytemuck::cast_slice(&data);
                let mut sample: [f32; 8] = std::array::from_fn(|i| {
                    if slot.active & (1 << i) != 0 {
                        ticks[2 * i + 1].saturating_sub(ticks[2 * i]) as f32 * self.period
                    } else {
                        0.
                    }
                });
                sample[2] += sample[7];
                sample[0] += sample[4] + sample[5] + sample[6];
                let sample: [f32; 4] = sample[..4].try_into().unwrap();
                if sample[1] > 0. && sample.iter().all(|&v| v < 1000.) {
                    if sample[0] > 0. {
                        self.last_shadow = sample[0];
                    }
                    let avg = self.ms.get_or_insert(sample);
                    for (a, v) in avg.iter_mut().zip(sample) {
                        *a += 0.09 * (v - *a);
                    }
                } else {
                    self.ms = None;
                }
            }
            slot.buffer.unmap();
        }
        if !enabled {
            self.ms = None;
            for s in &mut self.slots {
                s.active = 0;
            }
            return;
        }
        self.index = self.slots.iter().position(|s| s.ready.is_none());
        if let Some(i) = self.index {
            self.slots[i].active = 0;
        }
    }
    pub fn pass(&mut self, n: u32) -> Option<w::RenderPassTimestampWrites<'_>> {
        self.slots[self.index?].active |= 1 << n;
        Some(w::RenderPassTimestampWrites {
            query_set: self.set.as_ref()?,
            beginning_of_pass_write_index: Some(n * 2),
            end_of_pass_write_index: Some(n * 2 + 1),
        })
    }
    pub fn resolve(&self, enc: &mut w::CommandEncoder) {
        if let Some(i) = self.index {
            enc.resolve_query_set(self.set.as_ref().unwrap(), 0..16, &self.resolve, 0);
            enc.copy_buffer_to_buffer(&self.resolve, 0, &self.slots[i].buffer, 0, 128);
        }
    }
    pub fn submitted(&mut self) {
        if let Some(i) = self.index.take() {
            let (tx, rx) = std::sync::mpsc::channel();
            self.slots[i].ready = Some(rx);
            self.slots[i]
                .buffer
                .slice(..)
                .map_async(w::MapMode::Read, move |r| {
                    let _ = tx.send(r.is_ok());
                });
        }
    }
}
