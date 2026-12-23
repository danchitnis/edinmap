// Sample an annotated patch of uninterrupted masonry. Coordinates are in
// thousandths of the image extent so editors can work on scaled previews.
export function wallSample(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  point: number[],
) {
  if (
    point.length !== 2 ||
    !point.every((v) => Number.isInteger(v) && v >= 20 && v <= 980) ||
    pixels.length !== width * height * 4 ||
    width < 100 ||
    height < 100
  )
    throw Error('Invalid material sample');
  const u = Math.round((point[0]! * (width - 1)) / 1000),
    v = Math.round((point[1]! * (height - 1)) / 1000);
  const r = Math.max(2, Math.round(Math.min(width, height) * 0.009));
  const channels = [0, 1, 2].map((c) => {
    const samples: number[] = [];
    for (let y = v - r; y <= v + r; y++)
      for (let x = u - r; x <= u + r; x++) samples.push(pixels[(y * width + x) * 4 + c]!);
    samples.sort((a, b) => a - b);
    return samples[Math.floor(samples.length / 2)]!;
  });
  return (channels[0]! << 16) | (channels[1]! << 8) | channels[2]!;
}

// Retain some of the original shading difference but bound the effects
// of overcast skies and deep shade. These are display colours, not albedo.
export function paletteFit(samples: number[], prior: number, weight: number) {
  if (!samples.length || weight < 0 || weight > 1) throw Error('Missing colour reference');
  const channel = (rgb: number, n: number) => (rgb >> n) & 255;
  const value = (rgb: number) => (channel(rgb, 16) + 2 * channel(rgb, 8) + channel(rgb, 0)) / 4;
  const ref = value(prior);
  return [16, 8, 0].reduce((rgb, n) => {
    const values = samples
      .map((s) => {
        const l = value(s);
        const target = Math.max(ref - 43, Math.min(ref + 43, l * 0.68 + ref * 0.32));
        return target + (channel(s, n) - l) * Math.min(1.35, target / Math.max(1, l));
      })
      .sort((a, b) => a - b);
    const median =
      (values[Math.floor((values.length - 1) / 2)]! + values[Math.floor(values.length / 2)]!) / 2;
    return (
      rgb |
      (Math.round(Math.max(0, Math.min(255, median * weight + channel(prior, n) * (1 - weight)))) <<
        n)
    );
  }, 0);
}
