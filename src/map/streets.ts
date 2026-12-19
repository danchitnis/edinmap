import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import proj4 from 'proj4';
import { CanvasTexture, Vector3, type PerspectiveCamera } from 'three';
import { streetMap, streetArea, pivot, exaggeration, slopes } from './terrain.ts';
import { along, closest, type Point, type Line } from './slope.ts';

// EPSG:27700, OSGB36 to WGS84 seven-parameter transformation.
const bng = proj4(
  'EPSG:4326',
  '+proj=tmerc +lat_0=49 +lon_0=-2 +k=0.9996012717 +x_0=400000 +y_0=-100000 +ellps=airy +towgs84=446.448,-125.157,542.06,0.150,0.247,0.842,-20.489 +units=m',
);
type Road = { path: Point[]; rank: number };
type Label = { path: Point[]; name: string; rank: number };
type Data = { roads: Road[]; labels: Label[] };
const classes = new Map(
  ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'path'].map(
    (c, i) => [c, i],
  ),
);
const degrees = 180 / Math.PI;
function tileAt(x: number, z: number, zoom: number) {
  const [lon, lat] = bng.inverse<Point>([322500 + x, 672500 - z]);
  return [
    Math.floor(((lon + 180) / 360) * 2 ** zoom),
    Math.floor((1 - Math.asinh(Math.tan(lat / degrees)) / Math.PI) * 2 ** (zoom - 1)),
  ] as const;
}

export function localPoint(lon: number, lat: number): Point {
  const [x, y] = bng.forward<Point>([lon, lat]);
  return [x - 322500, 672500 - y];
}

async function getTemplate() {
  const response = await fetch('https://tiles.openfreemap.org/planet', {
    cache: 'no-store',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('Street index unavailable');
  const metadata: unknown = await response.json();
  if (
    metadata &&
    typeof metadata === 'object' &&
    'tiles' in metadata &&
    Array.isArray(metadata.tiles)
  ) {
    const template: unknown = metadata.tiles[0];
    if (
      typeof template === 'string' &&
      template.startsWith('https://tiles.openfreemap.org/planet/')
    )
      return template;
  }
  throw new Error('Invalid street index');
}

async function decode(template: string, x: number, y: number, zoom: number): Promise<Data> {
  const url = template
    .replace('{x}', String(x))
    .replace('{y}', String(y))
    .replace('{z}', String(zoom));
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Street tile unavailable');
  const tile = new VectorTile(new PbfReader(await response.arrayBuffer()));
  const roads: Road[] = [];
  const labels: Label[] = [];
  for (const key of ['transportation', 'transportation_name', 'place']) {
    const layer = tile.layers[key];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const feature = layer.feature(i);
      const props = feature.properties;
      const kind = String(props.class);
      const rank = key === 'place' ? -1 : classes.get(kind);
      if (rank === undefined || feature.type === 3) continue;
      if (rank === -1 && !['town', 'village', 'suburb', 'neighbourhood', 'quarter'].includes(kind))
        continue;
      if (rank >= 5 && zoom < 13) continue;
      if (rank >= 6 && zoom < 14) continue;
      const name = props.name ?? props.ref;
      for (const part of feature.loadGeometry()) {
        const path = part.map((pt) => {
          const lon = ((x + pt.x / feature.extent) / 2 ** zoom) * 360 - 180;
          const lat =
            Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + pt.y / feature.extent)) / 2 ** zoom))) *
            degrees;
          return localPoint(lon, lat);
        });
        if (key === 'transportation') roads.push({ path, rank });
        else if (typeof name === 'string' && name.length && (rank === -1 || path.length > 1))
          labels.push({ path, name, rank });
      }
    }
  }
  return { roads, labels };
}

export function streets(refresh: () => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Street rendering unavailable');
  const ctx = context;
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  const text = document.createElement('div');
  text.id = 'street-names';
  document.querySelector('main')?.prepend(text);
  const cache = new Map<string, Data>();
  let template: string | undefined;
  let labels: Label[] = [];
  let streetPaths: Line[] = [];
  let selection = '';
  let active = false;
  let loading = false;
  let issue = false;
  const toggle = document.querySelector<HTMLButtonElement>('#streets')!;
  const notice = document.querySelector<HTMLElement>('#street-notice')!;

  async function paint(cx: number, cz: number, size: number, zoom: number, id: string) {
    loading = true;
    toggle.setAttribute('aria-busy', 'true');
    try {
      template ??= await getTemplate();
      const west = Math.max(-12500, cx - size / 2),
        east = Math.min(12500, cx + size / 2);
      const north = Math.max(-7500, cz - size / 2),
        south = Math.min(7500, cz + size / 2);
      const corners = [west, east].flatMap((x) => [north, south].map((z) => tileAt(x, z, zoom)));
      const xs = corners.map((c) => c[0]),
        ys = corners.map((c) => c[1]);
      const tasks: Array<() => Promise<Data>> = [];
      for (let x = Math.min(...xs); x <= Math.max(...xs); x++) {
        for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
          const key = [zoom, x, y].join('/');
          const source = template;
          tasks.push(async () => {
            const data = cache.get(key) ?? (await decode(source, x, y, zoom));
            cache.delete(key);
            cache.set(key, data);
            if (cache.size > 80) cache.delete(cache.keys().next().value ?? '');
            return data;
          });
        }
      }
      const tiles: Data[] = [];
      for (let i = 0; i < tasks.length; i += 4) {
        if (!active || id !== selection) return;
        tiles.push(...(await Promise.all(tasks.slice(i, i + 4).map((load) => load()))));
      }
      if (!active || id !== selection) return;
      streetPaths = tiles.flatMap((t) =>
        t.roads.map((road) => ({ name: road.rank === 7 ? 'Path' : 'Road', path: road.path })),
      );
      const scale = canvas.width / size;
      const left = cx - size / 2,
        top = cz - size / 2;
      const paths = Array.from({ length: 8 }, () => new Path2D());
      for (const { roads } of tiles)
        for (const { path, rank } of roads) {
          const line = paths[rank];
          if (!line) continue;
          path.forEach(([x, z], index) => {
            const u = (x - left) * scale,
              v = (z - top) * scale;
            if (index === 0) line.moveTo(u, v);
            else line.lineTo(u, v);
          });
        }
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const casing of [true, false]) {
        for (let rank = 7; rank >= 0; rank--) {
          const path = paths[rank];
          if (!path) continue;
          const width = Math.max(1.5, 4.8 - rank * 0.53) * Math.max(1, Math.min(3, scale * 2));
          ctx.strokeStyle = slopes.value
            ? casing
              ? 'rgba(11,26,41,.85)'
              : 'rgba(255,255,255,.98)'
            : casing
              ? 'rgba(12,32,48,.84)'
              : rank < 3
                ? '#fff1af'
                : '#ffffff';
          ctx.lineWidth = slopes.value ? width * (casing ? 1.25 : 1) : width * (casing ? 1.75 : 1);
          ctx.stroke(path);
        }
      }
      labels = tiles.flatMap((t) => t.labels).sort((a, b) => a.rank - b.rank);
      streetArea.value.set(left, top, size);
      texture.needsUpdate = true;
      streetMap.value = texture;
    } catch {
      template = undefined;
      issue = true;
      notice.hidden = !active;
    } finally {
      loading = false;
      toggle.removeAttribute('aria-busy');
      refresh();
    }
  }

  function update(
    camera: PerspectiveCamera,
    target: Vector3,
    moving: boolean,
    sample: (x: number, z: number) => number | undefined,
  ) {
    if (!active) return;
    const distance = camera.position.distanceTo(target);
    const span = Math.max(1, camera.aspect) * distance;
    const size = Math.min(32768, Math.max(512, 2 ** Math.ceil(Math.log2(span))));
    const zoom = size > 8192 ? 12 : size > 4096 ? 13 : 14;
    const snap = (value: number) =>
      size === 32768 ? 0 : (Math.round(value / (size / 8)) * size) / 8;
    const cx = snap(target.x),
      cz = snap(target.z);
    const id = [cx, cz, size, slopes.value].join('/');
    if (!moving && !issue && !loading && id !== selection) {
      selection = id;
      void paint(cx, cz, size, zoom, id);
    }
    text.replaceChildren();
    if (moving) return;
    const boxes = Array.from(
      document.querySelectorAll<HTMLElement>(
        '.marker:not([hidden]),.panel,nav,.brand,#status,.endpoint',
      ),
    )
      .filter((el) => el.offsetWidth)
      .map((el) => el.getBoundingClientRect());
    const used = new Set<string>();
    const point = new Vector3();
    for (const label of labels) {
      if (used.has(label.name)) continue;
      const place = label.rank === -1;
      if (place && (distance < 1600 || ['Dalkeith', 'Leith'].includes(label.name))) continue;
      // Long straight roads can cross the entire close-up between two OSM vertices.
      // Add label candidates only along segments near the viewport.
      const path =
        distance < 250
          ? label.path.flatMap((a, i) => {
              const b = label.path[i + 1];
              if (
                !b ||
                Math.min(a[0], b[0]) > target.x + span ||
                Math.max(a[0], b[0]) < target.x - span ||
                Math.min(a[1], b[1]) > target.z + span ||
                Math.max(a[1], b[1]) < target.z - span
              )
                return [a];
              const n = Math.max(1, Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1]) / 12));
              return Array.from({ length: n }, (_, j): Point => [
                a[0] + ((b[0] - a[0]) * j) / n,
                a[1] + ((b[1] - a[1]) * j) / n,
              ]);
            })
          : label.path;
      const middle = Math.floor(path.length / 2);
      for (
        let j = 0;
        j < path.length;
        j += distance < 250 ? 1 : Math.max(1, Math.floor(path.length / 6))
      ) {
        const anchor = path[(middle + j) % path.length];
        if (!anchor) continue;
        const [x, z] = anchor;
        if (Math.abs(x - target.x) > span || Math.abs(z - target.z) > span) continue;
        const h = sample(x, z);
        if (h === undefined) continue;
        point.set(x, pivot.value + (h - pivot.value) * exaggeration.value, z).project(camera);
        const left = ((point.x + 1) * innerWidth) / 2,
          top = ((1 - point.y) * innerHeight) / 2;
        const w = label.name.length * (place ? 4.6 : 3.6) + 6;
        if (slopes.value && distance < 240 && Math.hypot(x - target.x, z - target.z) < 10) continue;
        if (
          point.z > 1 ||
          point.z < -1 ||
          left < w ||
          left > innerWidth - w ||
          top < 65 ||
          top > innerHeight - 60
        )
          continue;
        const padding = place ? 45 : 28;
        if (
          boxes.some(
            (r) =>
              r.left < left + w + 10 &&
              r.right > left - w - 10 &&
              r.top < top + padding &&
              r.bottom > top - padding,
          )
        )
          continue;
        boxes.push(new DOMRect(left - w, top - 9, w * 2, 18));
        const node = document.createElement('span');
        node.textContent = label.name;
        node.className = place ? 'district' : 'road';
        node.style.left = left + 'px';
        node.style.top = top + 'px';
        text.append(node);
        used.add(label.name);
        break;
      }
      if (used.size >= 42) break;
    }
  }

  function enable(value: boolean) {
    active = value;
    issue = false;
    notice.hidden = true;
    selection = '';
    text.replaceChildren();
    streetMap.value = null;
    streetArea.value.z = 0;
    refresh();
  }
  function nearest(point: Point) {
    if (!active || issue || loading || !selection) return;
    const named = closest(
      labels.filter((l) => l.rank >= 0),
      point,
      7,
    );
    const other = closest(streetPaths, point, 5);
    // Prefer a closer footway to a parallel named vehicle road.
    if (named && other) {
      const road = along(named.line.path, named.start);
      const path = along(other.line.path, other.start);
      if (
        road &&
        path &&
        Math.hypot(point[0] - path[0], point[1] - path[1]) + 1.5 <
          Math.hypot(point[0] - road[0], point[1] - road[1])
      )
        return other;
    }
    return named ?? other;
  }
  return { enable, update, nearest };
}
