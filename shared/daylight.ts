// Edinburgh reference point, British National Grid. UTC seconds, independent
// of the device time zone. Paired with apps/desktop/src/daylight.rs.
import { Vector3 } from 'three';
import ui from './interface.json' with { type: 'json' };
const { sin, cos, PI } = Math,
  rad = PI / 180;
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export function civil(utc: number) {
  const y = new Date(utc * 1000).getUTCFullYear();
  function lastSunday(month: number) {
    const last = Date.UTC(y, month, 0, 1);
    return last / 1000 - new Date(last).getUTCDay() * 86400;
  }
  return utc + (utc >= lastSunday(3) && utc < lastSunday(10) ? 3600 : 0);
}
export function fromCivil(iso: string) {
  const t = Date.parse(iso + 'Z') / 1000;
  return civil(t - 3600) === t ? t - 3600 : t;
}
export function skyAt(utc: number) {
  const t = utc / 86400 - 10957.5,
    d = t + 69 / 86400;
  const lat = 55.93927864 * rad,
    theta = ((280.46061837 + 360.98564736629 * t - 3.24225895) % 360) * rad;
  const eps = (23.43929 - 0.000000356 * d) * rad,
    m = (357.52911 + 0.98560028 * d) * rad;
  const sun = (280.46646 + 0.98564736 * d + 1.9146 * sin(m) + 0.02 * sin(2 * m)) * rad;
  const a = (134.9634 + 13.06499295 * d) * rad,
    f = (93.2721 + 13.22935024 * d) * rad,
    e = (297.8502 + 12.19074912 * d) * 2 * rad;
  const lon =
    (218.31645 +
      13.17639648 * d +
      6.289 * sin(a) +
      1.274 * sin(e - a) +
      0.658 * sin(e) +
      0.214 * sin(2 * a) -
      0.186 * sin(m) -
      0.114 * sin(2 * f) +
      0.059 * sin(e - 2 * a) +
      0.057 * sin(e - m - a) +
      0.053 * sin(e + a) +
      0.046 * sin(e - m) +
      0.041 * sin(a - m) -
      0.035 * sin(e * 0.5) -
      0.031 * sin(a + m) -
      0.015 * sin(2 * f - e) +
      0.011 * sin(a - 2 * e)) *
    rad;
  const b =
    (5.128 * sin(f) +
      0.281 * sin(a + f) +
      0.278 * sin(a - f) +
      0.173 * sin(e - f) +
      0.055 * sin(e + f - a) +
      0.046 * sin(e - f - a) +
      0.033 * sin(e + f) +
      0.017 * sin(2 * a + f)) *
    rad;
  const km = 385001 - 20905 * cos(a) - 3699 * cos(e - a) - 2956 * cos(e) - 570 * cos(2 * a);
  function horizontal(l: number, b: number) {
    const x = cos(b) * cos(l),
      y = cos(b) * sin(l) * cos(eps) - sin(b) * sin(eps),
      z = cos(b) * sin(l) * sin(eps) + sin(b) * cos(eps);
    const r = x * cos(theta) + y * sin(theta),
      east = y * cos(theta) - x * sin(theta),
      north = z * cos(lat) - r * sin(lat),
      g = 1.029193 * rad;
    return new Vector3(
      east * cos(g) + north * sin(g),
      z * sin(lat) + r * cos(lat),
      east * sin(g) - north * cos(g),
    );
  }
  const solar = horizontal(sun, 0),
    geo = horizontal(lon, b);
  const phase =
    (1 -
      geo.dot(
        solar
          .clone()
          .addScaledVector(geo, -km / 149597870)
          .normalize(),
      )) *
    0.5;
  function apparent(p: Vector3) {
    const h = Math.asin(p.y) / rad,
      u = Math.max(-1, h),
      angle =
        (h + (smooth(-1.5, -0.5, h) * 1.02) / 60 / Math.tan((u + 10.3 / (u + 5.11)) * rad)) * rad;
    return new Vector3(p.x, 0, p.z).setLength(cos(angle)).setY(sin(angle));
  }
  const lamps = 1 - smooth(-5, 1, Math.asin(solar.y) / rad),
    h = (civil(utc) % 86400) / 3600;
  const evening = h < 3 ? h + 24 : h;
  const homes =
    lamps *
    (0.055 +
      0.62 * (smooth(15, 19, evening) - smooth(21, 25, evening)) +
      0.23 * (smooth(5, 7, h) - smooth(8, 11, h)));
  geo.y -= 6371 / km;
  // An event is specific to the Edinburgh evening in its dated reference.
  const date = new Date(civil(utc) * 1000);
  const eventDate =
    h >= 12
      ? (date.getUTCFullYear() - 2000) * 10000 + (date.getUTCMonth() + 1) * 100 + date.getUTCDate()
      : -1;
  return {
    sun: apparent(solar),
    moon: apparent(geo.normalize()),
    phase,
    lamps,
    homes,
    theta,
    eventDate,
  };
}

export class CityClock {
  rate = 0;
  speed = 600;
  private epoch = ui.openingTimeUtc;
  private start = performance.now();
  instant(now = performance.now()) {
    if (this.rate === 1) return Date.now() / 1000;
    return Math.min(4102444799, this.epoch + ((now - this.start) * this.rate) / 1000);
  }
  set(rate: number, utc = this.instant(), now = performance.now()) {
    this.epoch = utc;
    this.start = now;
    this.rate = rate;
  }
}
