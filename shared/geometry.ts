// Use typed storage to limit peak worker memory in dense woods. One attribute
// tuple per vertex holds the height anchor, packed sRGB, style and façade UV
// (or the crown centre for foliage). Negative styles are reserved for these surfaces.
export const foliageStyle = -1;
export const roofStyle = -2;
export const deckStyle = -3;
export const flatRoofStyle = -4;
export const masonryStyle = -5;
export const pavingStyle = -6;
export const underpassStyle = -7;
export const timberStyle = -8;
export const ballastStyle = -9;
export const settStyle = -10;
// -11 is reserved for glass in the packed desktop streetscape.
export const cragStyle = -12;
export const weatheredStoneStyle = -13;
export type V = [number, number, number];
export class Batch {
  private positions = new Float32Array(9 * 256);
  private attributes = new Float32Array(15 * 256);
  private count = 0;
  anchor = 0;
  followElevation = false;
  tri(a: V, b: V, c: V, color: number, style = 0, uv = [0, 0, 0, 0, 0, 0]) {
    if (this.count * 9 === this.positions.length) {
      const p = new Float32Array(this.positions.length * 2);
      const params = new Float32Array(this.attributes.length * 2);
      p.set(this.positions);
      params.set(this.attributes);
      this.positions = p;
      this.attributes = params;
    }
    const offset = this.count * 9;
    this.positions.set(a, offset);
    this.positions.set(b, offset + 3);
    this.positions.set(c, offset + 6);
    let k = this.count * 15;
    for (let i = 0; i < 6; i += 2) {
      this.attributes[k++] = this.followElevation
        ? (i === 0 ? a : i === 2 ? b : c)[1]
        : this.anchor;
      this.attributes[k++] = color;
      this.attributes[k++] = style;
      this.attributes[k++] = uv[i]!;
      this.attributes[k++] = uv[i + 1]!;
    }
    this.count++;
  }
  quad(a: V, b: V, c: V, d: V, color: number, style = 0, w = 0, h = 0, bottom = 0, start = 0) {
    w += start;
    this.tri(a, b, c, color, style, [start, bottom, w, bottom, w, h]);
    this.tri(a, c, d, color, style, [start, bottom, w, h, start, h]);
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    col: number,
    angle = 0,
    style = 0,
  ) {
    const cs = Math.cos(angle),
      sn = Math.sin(angle);
    const corner = (n: number, v: number): V => {
      const u = (n === 0 || n === 3 ? -0.5 : 0.5) * w,
        t = (n < 2 ? -0.5 : 0.5) * d;
      return [x + u * cs - t * sn, v, z + u * sn + t * cs];
    };
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.quad(
        corner(i, y),
        corner(j, y),
        corner(j, y + h),
        corner(i, y + h),
        col,
        style,
        i % 2 ? d : w,
        h,
      );
    }
    this.quad(corner(0, y + h), corner(1, y + h), corner(2, y + h), corner(3, y + h), col);
  }
  tower(
    x: number,
    y: number,
    z: number,
    r: number,
    top: number,
    h: number,
    col: number,
    n = 10,
    style = 0,
  ) {
    const centre = style === foliageStyle ? [x, z, x, z, x, z] : undefined;
    const p = (i: number, radius: number, dy: number): V => [
      x + Math.cos((i * 2 * Math.PI) / n) * radius,
      y + dy,
      z + Math.sin((i * 2 * Math.PI) / n) * radius,
    ];
    for (let i = 0; i < n; i++) {
      this.tri(p(i, r, 0), p(i + 1, r, 0), p(i, top, h), col, style, centre);
      if (top > 0) {
        this.tri(p(i + 1, r, 0), p(i + 1, top, h), p(i, top, h), col);
        this.tri(p(i, top, h), p(i + 1, top, h), [x, y + h, z], col);
      }
    }
  }
  finish() {
    return {
      positions: this.positions.slice(0, this.count * 9),
      attributes: this.attributes.slice(0, this.count * 15),
    };
  }
}
export type Buffers = ReturnType<Batch['finish']>;
