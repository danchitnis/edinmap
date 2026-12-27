// Resample the Rust mode's periodic waveform without creating audio nodes per frame.
export function engineAudio(tone: (phase: number) => number) {
  const ctx = new AudioContext();
  const source = ctx.createBufferSource(),
    gain = ctx.createGain();
  const wave = ctx.createBuffer(1, 2048, ctx.sampleRate);
  const samples = wave.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = tone(i / samples.length);
  source.buffer = wave;
  source.loop = true;
  gain.gain.value = 0;
  source.connect(gain).connect(ctx.destination);
  source.start();
  return {
    update(hz: number, volume: number) {
      source.playbackRate.setTargetAtTime(hz * wave.duration, ctx.currentTime, 0.065);
      gain.gain.setTargetAtTime(volume, ctx.currentTime, 0.055);
    },
    resume() {
      if (ctx.state === 'suspended') void ctx.resume();
    },
    close() {
      source.stop();
      void ctx.close();
    },
  };
}
