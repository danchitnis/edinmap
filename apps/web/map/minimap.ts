import ui from '../../../shared/interface.json' with { type: 'json' };

export type Streets = { names: string[]; cells: Record<string, number[][]> };
type Point = [number, number];
type Label = { name: string; x: number; y: number; score: number };
type Line = { points: Point[]; rank: number; name: string };
const { width, height, markerY, cellSize } = ui.minimap;
const cx = width / 2;
const clamp = (a: number) => Math.max(0, Math.min(1, a));

// Coordinates are east and south, bearing is clockwise from north. Rotate
// the ground under the pointer, leaving labels and the position arrow upright.
export function projectMap(x: number, z: number, yaw: number, ahead: number) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    scale = markerY / ahead;
  const project = (east: number, south: number): Point => [
    cx + ((east - x) * c + (south - z) * s) * scale,
    markerY + ((south - z) * c - (east - x) * s) * scale,
  ];
  const degrees = ((Math.round((yaw * 180) / Math.PI) % 360) + 360) % 360;
  const heading =
    ui.directions[Math.round(degrees / 45) % 8] + ' ' + String(degrees).padStart(3, '0') + '°';
  return { project, scale, heading, north: [-s, -c] as Point };
}

export function mapScene(data: Streets, x: number, z: number, yaw: number, ahead: number) {
  const view = projectMap(x, z, yaw, ahead);
  const { project, scale } = view;
  const lines: Line[] = [];
  const labels = new Map<string, Label>();
  let street = '',
    best = Infinity;
  // The source splits long lines at 100 m and stores each segment once.
  const reach = Math.hypot(cx, markerY) / scale + 51;
  for (
    let col = Math.floor((x - reach) / cellSize);
    col <= Math.floor((x + reach) / cellSize);
    col++
  ) {
    for (
      let row = Math.floor((z - reach) / cellSize);
      row <= Math.floor((z + reach) / cellSize);
      row++
    ) {
      const runs = data.cells[col + ',' + row];
      if (!runs) continue;
      for (const run of runs) {
        const rank = run[0]!,
          name = data.names[run[1]!]!;
        const points: Point[] = [];
        for (let j = 2; j < run.length; j += 2) {
          const p = project(col * cellSize + run[j]! / 10, row * cellSize + run[j + 1]! / 10);
          const a = points.at(-1);
          points.push(p);
          if (!a || !name) continue;
          const dx = p[0] - a[0],
            dy = p[1] - a[1],
            len2 = dx * dx + dy * dy;
          if (!len2) continue;
          const t = clamp(((cx - a[0]) * dx + (markerY - a[1]) * dy) / len2);
          const distance = Math.hypot(cx - a[0] - dx * t, markerY - a[1] - dy * t) / scale;
          // Prefer the street running with us through an intersection.
          const score = distance + (3 * Math.abs(dx)) / Math.sqrt(len2);
          if (distance <= [4, 6, 9, 13, 16][rank]! && score < best) {
            street = name;
            best = score;
          }
          if (rank === 0) continue;
          const u = clamp(((cx - a[0]) * dx + (height * 0.35 - a[1]) * dy) / len2);
          const px = a[0] + dx * u,
            py = a[1] + dy * u;
          if (px < 20 || px > width - 20 || py < 21 || py > markerY - 21) continue;
          const priority = Math.hypot(px - cx, py - height * 0.35) - rank * 6;
          if (priority < (labels.get(name)?.score ?? Infinity))
            labels.set(name, { name, x: px, y: py, score: priority });
        }
        if (
          points.some(
            ([px, py]) =>
              px > -51 * scale &&
              px < width + 51 * scale &&
              py > -51 * scale &&
              py < height + 51 * scale,
          )
        )
          lines.push({ points, rank, name });
      }
    }
  }
  return {
    ...view,
    street,
    lines,
    labels: [...labels.values()].filter((l) => l.name !== street).sort((a, b) => a.score - b.score),
  };
}

export function paintMap(
  ctx: CanvasRenderingContext2D,
  scene: ReturnType<typeof mapScene>,
  route?: Float32Array,
) {
  const {
    lines,
    street,
    north: [nx, ny],
  } = scene;
  const accent = '#76e6ff',
    ink = '#061729';
  const disc = (x: number, y: number, r: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const triangle = (a: Point, b: Point, c: Point, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineTo(...c);
    ctx.closePath();
    ctx.fill();
  };
  ctx.clearRect(0, 0, width, height + 34);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  ctx.fillStyle = 'rgba(6,23,41,' + ui.minimap.tintAlpha / 255 + ')';
  ctx.fillRect(0, 0, width, height);
  ctx.lineJoin = ctx.lineCap = 'round';
  const widths = [1.2, 2.5, 4, 5.5, 7];
  const colours = ['#c2dfe8aa', '#c7e3eccc', '#e3f2f6e6', '#f4fcfff0', '#fff2d1'];
  for (let rank = 0; rank <= 5; rank++) {
    ctx.beginPath();
    for (const line of lines) {
      if (rank === 5 ? !street || line.name !== street || route : line.rank !== rank) continue;
      ctx.moveTo(...line.points[0]!);
      for (let j = 1; j < line.points.length; j++) ctx.lineTo(...line.points[j]!);
    }
    if (rank !== 5) {
      ctx.lineWidth = widths[rank]! + 1.8;
      ctx.strokeStyle = '#02132285';
      ctx.stroke();
    }
    ctx.strokeStyle = colours[rank] ?? accent;
    ctx.lineWidth = widths[rank] ?? 3;
    ctx.stroke();
  }
  if (route) {
    ctx.beginPath();
    let last: Point | undefined;
    let drawing = false;
    for (let j = 0; j < route.length; j += 3) {
      const pt = scene.project(route[j]!, route[j + 1]!);
      // Skip offscreen runs without joining disconnected stretches of the route.
      if (
        last &&
        !(
          Math.max(last[0], pt[0]) < -4 ||
          Math.min(last[0], pt[0]) > width + 4 ||
          Math.max(last[1], pt[1]) < -4 ||
          Math.min(last[1], pt[1]) > height + 4
        )
      ) {
        if (!drawing) ctx.moveTo(...last);
        ctx.lineTo(...pt);
        drawing = true;
      } else drawing = false;
      last = pt;
    }
    ctx.lineWidth = 7;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = accent;
    ctx.stroke();
  }
  // Feather only the streets and their faint tint. Labels and instruments
  // stay legible independently of the scenery underneath.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.scale(cx, height / 2);
  const fade = ctx.createRadialGradient(1, 1, 0, 1, 1, 1);
  fade.addColorStop(ui.minimap.fadeStart, '#000');
  fade.addColorStop(1, 'transparent');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 2, 2);
  ctx.restore();
  ctx.font = '600 11px system-ui';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const used: Point[] = [];
  for (const label of scene.labels) {
    if (used.length >= 2) break;
    const half = ctx.measureText(label.name).width / 2;
    if (half > width * 0.36) continue;
    const y = label.y;
    let x = Math.max(half + 7, Math.min(width - half - 7, label.x));
    // Keep the approach to the next junction visible beside the arrow.
    if (y > markerY - 44 && Math.abs(x - cx) < half + 10) {
      if (half * 2 > cx - 17) continue;
      x = cx + (x < cx ? -1 : 1) * (half + 10);
    }
    if ((x + half > width - 54 && y < 55) || used.some(([, py]) => Math.abs(py - y) < 22)) continue;
    ctx.strokeStyle = '#021322c9';
    ctx.lineWidth = 3;
    ctx.strokeText(label.name, x, y);
    ctx.fillStyle = '#eefaff';
    ctx.fillText(label.name, x, y);
    used.push([x, y]);
  }
  // Position halo and the two-tone north needle.
  disc(cx, markerY, 17, 'rgba(33,197,255,.28)');
  triangle([cx, markerY - 14], [cx - 11, markerY + 10], [cx + 11, markerY + 10], ink);
  triangle([cx, markerY - 11], [cx - 8, markerY + 7], [cx + 8, markerY + 7], accent);
  triangle([cx, markerY - 9], [cx, markerY + 4], [cx - 7, markerY + 7], '#ffffff');
  const ax = width - 27,
    ay = 27;
  disc(ax, ay, 21, '#06172924');
  ctx.strokeStyle = '#d9f7ffaa';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.shadowColor = '#021322';
  ctx.shadowBlur = 4;
  const left: Point = [ax - ny * 3.6, ay + nx * 3.6],
    right: Point = [ax + ny * 3.6, ay - nx * 3.6];
  triangle(left, right, [ax - nx * 13, ay - ny * 13], '#d7eef6');
  triangle(left, right, [ax + nx * 9, ay + ny * 9], '#ff7166');
  ctx.font = 'bold 10px system-ui';
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#021322a0';
  ctx.lineWidth = 2;
  ctx.strokeText('N', ax + nx * 14.5, ay + ny * 14.5);
  ctx.fillText('N', ax + nx * 14.5, ay + ny * 14.5);
  ctx.restore();
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#021322bc';
  ctx.textBaseline = 'middle';
  ctx.font = '600 13px system-ui';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'white';
  ctx.strokeText(street || 'Off street', 10, height + 5, width - 91);
  ctx.fillText(street || 'Off street', 10, height + 5, width - 91);
  ctx.textAlign = 'right';
  ctx.fillStyle = accent;
  ctx.font = 'bold 12px monospace';
  ctx.strokeText(scene.heading, width - 10, height + 5);
  ctx.fillText(scene.heading, width - 10, height + 5);
  ctx.restore();
}
