export type Point = [number, number];
export type Line = { path: Point[]; name: string };
export type Ground = (x: number, z: number) => number | undefined;
export type Selection = { line: Line; start: number; sign: 1 | -1; mapped?: boolean };

// Distances follow the line in horizontal British National Grid metres.
export function along(path: Point[], d: number): Point | undefined {
  if (d < -1e-6) return;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!;
    const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!run) continue;
    if (d <= run + 1e-6)
      return [a[0] + ((b[0] - a[0]) * d) / run, a[1] + ((b[1] - a[1]) * d) / run];
    d -= run;
  }
  return;
}

export function closest(lines: Line[], point: Point, tolerance: number): Selection | undefined {
  let best: Selection | undefined;
  for (const line of lines) {
    let start = 0;
    for (let i = 1; i < line.path.length; i++) {
      const a = line.path[i - 1]!,
        b = line.path[i]!;
      const dx = b[0] - a[0],
        dz = b[1] - a[1],
        run = Math.hypot(dx, dz);
      if (!run) continue;
      const t = Math.min(
        1,
        Math.max(0, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dz) / (run * run)),
      );
      const offset = Math.hypot(point[0] - a[0] - dx * t, point[1] - a[1] - dz * t);
      if (offset < tolerance) {
        const at = start + run * t;
        if (along(line.path, at + 10)) best = { line, start: at, sign: 1, mapped: true };
        else if (at >= 10) best = { line, start: at, sign: -1, mapped: true };
        else {
          start += run;
          continue;
        }
        tolerance = offset;
      }
      start += run;
    }
  }
  return best;
}

export function reverse(s: Selection): Selection {
  return { ...s, start: s.start + 10 * s.sign, sign: s.sign === 1 ? -1 : 1 };
}

export function shift(s: Selection, metres: number): Selection | undefined {
  const start = s.start + metres * s.sign;
  if (!along(s.line.path, start) || !along(s.line.path, start + 10 * s.sign)) return;
  return { ...s, start };
}

export function profile(s: Selection, sample: Ground) {
  const points: Array<{ x: number; z: number; h: number }> = [];
  for (let i = 0; i <= 20; i++) {
    const pos = along(s.line.path, s.start + s.sign * i * 0.5);
    if (!pos) return;
    const h = sample(...pos);
    if (h === undefined || !Number.isFinite(h)) return;
    points.push({ x: pos[0], z: pos[1], h });
  }
  const rise = points[20]!.h - points[0]!.h;
  return { points, rise, grade: rise * 10 };
}
