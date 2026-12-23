// Reproject one bounded storey to a flat strip. Only the instructor's wall
// coordinates are needed at inference. Test labels stay outside the detector.
export type Point = [number, number];
export function rectify(corners: Point[]) {
  const [a, b, c, d] = corners as [Point, Point, Point, Point];
  const i = b[0] - c[0],
    j = d[0] - c[0],
    k = b[1] - c[1],
    l = d[1] - c[1];
  const x = a[0] - b[0] + c[0] - d[0],
    y = a[1] - b[1] + c[1] - d[1];
  const det = i * l - j * k;
  if (!Number.isFinite(det) || Math.abs(det) < 0.001) throw Error('Invalid wall projection');
  const g = (x * l - y * j) / det,
    h = (y * i - x * k) / det;
  return (u: number, v: number): Point => {
    const at = (n: 0 | 1) =>
      ((b[n] * (g + 1) - a[n]) * u + (d[n] * (h + 1) - a[n]) * v + a[n]) / (1 + g * u + h * v);
    return [at(0), at(1)];
  };
}
const size = 15;
function features(row: number[], i: number, w: number) {
  const v = Array.from({ length: size }, (_, j) => row[Math.round(i + ((j - 7) * w) / 8)]!);
  const avg = v.reduce((s, n) => s + n, 0) / size;
  const stdev = Math.sqrt(v.reduce((s, n) => s + (n - avg) ** 2, 0) / size);
  const z = v.map((n) => (n - avg) / (stdev + 5));
  return [
    ...z.map(Math.abs),
    ...z.slice(1).map((n, j) => Math.abs(n - z[j]!)),
    Math.min(1, stdev / 18),
    1,
  ];
}
// Fit a small logistic classifier on deterministic synthetic strips. It sees
// paired jambs of both contrast polarities and hard negatives (a single edge,
// displaced openings, masonry seams and noise). No photographs enter training.
function fit() {
  const weights = features(Array<number>(size).fill(0), 7, 8).map(() => 0);
  let seed = 571;
  function random() {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 8000; i++) {
    const contrast = (random() < 0.5 ? -1 : 1) * (18 + 95 * random()),
      kind = i % 6;
    const width = 3 + random() * 2,
      shift = (random() - 0.5) * 1.4 + (kind === 3 ? 3 : 0);
    const strip = Array.from({ length: size }, (_, j) => {
      const delta = j - 7 - shift,
        inside = kind === 2 ? delta < 0 : kind === 4 ? false : Math.abs(delta) < width;
      return (
        120 +
        (random() - 0.5) * 24 +
        (inside ? contrast : 0) +
        (kind === 5 && j === 7 ? -contrast * 0.8 : 0)
      );
    });
    const label = Number(kind < 2 || kind === 5);
    const v = features(strip, 7, 8);
    const err = label - 1 / (1 + Math.exp(-weights.reduce((a, w, k) => a + w * v[k]!, 0)));
    for (let k = 0; k < weights.length; k++) weights[k] = weights[k]! + 0.013 * err * v[k]!;
  }
  return (v: number[]) => 1 / (1 + Math.exp(-weights.reduce((a, w, k) => a + w * v[k]!, 0)));
}
const probability = fit();
export function openings(signal: number[], metres: number, method: 'gradient' | 'classifier') {
  const unit = signal.length / metres;
  const candidates: { u: number; score: number }[] = [];
  for (const width of [0.78, 1.04, 1.28]) {
    const w = Math.max(4, Math.round((unit * width) / 2)),
      dx = Math.max(1, Math.round(w * 0.18));
    for (let i = 2 * w; i < signal.length - 2 * w; i++) {
      const delta = (j: number) => signal[j + dx]! - signal[j - dx]!;
      const left = delta(i - w),
        right = delta(i + w);
      const score =
        method === 'gradient'
          ? left * right < 0
            ? Math.min(Math.abs(left), Math.abs(right)) / 64
            : 0
          : probability(features(signal, i, w * 2));
      if (score > (method === 'gradient' ? 0.28 : 0.78))
        candidates.push({ u: i / signal.length, score });
    }
  }
  const hits: number[] = [];
  for (const { u } of candidates.sort((a, b) => b.score - a.score))
    if (!hits.some((v) => Math.abs(v - u) * metres < 1.58)) hits.push(u);
  return hits.sort((a, b) => a - b);
}
export function compare(hits: number[], truth: number[], length: number) {
  const remaining = new Set(hits),
    errors: number[] = [];
  for (const actual of truth) {
    const best = [...remaining].sort((a, b) => Math.abs(a - actual) - Math.abs(b - actual))[0];
    if (best === undefined || Math.abs(best - actual) * length > 0.75) continue;
    remaining.delete(best);
    errors.push(Math.abs(best - actual) * length);
  }
  return {
    matched: errors.length,
    missing: truth.length - errors.length,
    extra: remaining.size,
    meanErrorMetres: errors.length
      ? Number((errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(3))
      : null,
  };
}
