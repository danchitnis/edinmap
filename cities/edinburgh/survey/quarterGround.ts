// Follow the underlying height field across the three entrances.
export function quarterPaint(ctx: CanvasRenderingContext2D, x: number, z: number, size: number) {
  if (x > 3426 || z > -1590 || x + size < 3280 || z + size < -1752) return;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(3282, -1738);
  ctx.lineTo(3376, -1742);
  ctx.lineTo(3386, -1729);
  ctx.lineTo(3416, -1750);
  ctx.lineTo(3428, -1738);
  ctx.lineTo(3404, -1706);
  ctx.lineTo(3424, -1650);
  ctx.lineTo(3406, -1592);
  ctx.lineTo(3384, -1593);
  ctx.lineTo(3382, -1650);
  ctx.lineTo(3358, -1650);
  ctx.lineTo(3339, -1631);
  ctx.lineTo(3304, -1667);
  ctx.lineTo(3340, -1702);
  ctx.lineTo(3286, -1718);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = '#bcb7ab';
  ctx.fillRect(3280, -1754, 150, 180);
  ctx.translate(3356, -1682);
  ctx.rotate(-0.78);
  ctx.fillStyle = '#928b7e';
  for (let i = -120; i <= 120; i += 6) ctx.fillRect(i, -120, 0.45, 240);
  ctx.strokeStyle = '#8d8981';
  ctx.lineWidth = 0.85;
  for (const r of [25, 30, 36]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}
