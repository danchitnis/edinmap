// The audio thread owns its phase. Publish targets without locking the render thread.
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{
    atomic::{AtomicU32, Ordering::Relaxed},
    Arc,
};

pub struct Engine {
    targets: Arc<[AtomicU32; 2]>,
    _stream: cpal::Stream,
}
impl Engine {
    pub fn start(motorbike: bool) -> anyhow::Result<Self> {
        let tone = if motorbike {
            edinmap_travel::motorbike::tone
        } else {
            edinmap_travel::car::tone
        };
        let device = cpal::default_host()
            .default_output_device()
            .ok_or_else(|| anyhow::anyhow!("No output device"))?;
        let config: cpal::StreamConfig = device.default_output_config()?.into();
        let channels = config.channels as usize;
        let rate = config.sample_rate.0 as f32;
        let targets = Arc::new([AtomicU32::new(32f32.to_bits()), AtomicU32::new(0)]);
        let controls = targets.clone();
        let (mut phase, mut hz, mut gain) = (0f32, 32f32, 0f32);
        let stream = device.build_output_stream(
            &config,
            move |data: &mut [f32], _| {
                let [pitch, volume] = controls.each_ref().map(|p| f32::from_bits(p.load(Relaxed)));
                for frame in data.chunks_exact_mut(channels) {
                    hz += (pitch - hz) * 16. / rate;
                    gain += (volume - gain) * 20. / rate;
                    phase = (phase + hz / rate).fract();
                    frame.fill(gain * tone(phase));
                }
            },
            |err| eprintln!("Engine audio: {err}"),
            None,
        )?;
        stream.play()?;
        Ok(Self {
            targets,
            _stream: stream,
        })
    }
    pub fn update(&self, params: [f32; 2]) {
        for (p, v) in self.targets.iter().zip(params) {
            p.store(v.to_bits(), Relaxed)
        }
    }
}
