import { Vector3, type PerspectiveCamera } from 'three';
import { city } from '#city/index.ts';
import {
  checkLibrary,
  groups,
  scheduled,
  type Library,
  type Schedule,
  type Calendar,
  type RecordPoint,
} from '#city/publicData.ts';
import { exaggeration, pivot } from './terrain.ts';

async function read<T>(file: string, hash: string | undefined) {
  if (!hash) throw Error('Missing map inventory');
  const res = await fetch(city.webPath + file, { signal: AbortSignal.timeout(18000) });
  if (!res.ok) throw Error('Missing ' + file);
  const data = await res.arrayBuffer();
  const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (v) =>
    v.toString(16).padStart(2, '0'),
  ).join('');
  if (id !== hash) throw Error('Mismatched map release');
  const response = new Response(data);
  return new Response(
    response.body!.pipeThrough(new DecompressionStream('gzip')),
  ).json() as Promise<T>;
}
export function publicLayers(
  refresh: () => void,
  fly: (x: number, z: number, distance: number, street: boolean) => void,
) {
  const inventory = import.meta.env.PUBLIC_LIBRARY as string | undefined;
  if (!inventory) return;
  const get = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.querySelector<T>('#public-' + id)!;
  const control = document.querySelector('select#public-select');
  if (!(control instanceof HTMLSelectElement)) return;
  const select = control,
    source = get<HTMLAnchorElement>('source'),
    filter = get<HTMLInputElement>('search'),
    list = get('results'),
    status = get('status'),
    detail = get('detail'),
    host = get('layers');
  const canvas = document.createElement('canvas');
  canvas.id = 'public-overlay';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  const pen = canvas.getContext('2d')!;
  const files = JSON.parse(inventory) as Record<string, string>;
  let library: Library | undefined, calendar: Calendar | undefined;
  // A long outline may cross the view while its label is off screen.
  const radii = new WeakMap<RecordPoint, number>();
  let rows: RecordPoint[] = [],
    matches: RecordPoint[] = [],
    selected: RecordPoint | undefined;
  let revision = 0,
    lastX = Infinity,
    lastZ = Infinity,
    anchorX = 0,
    anchorZ = 0,
    clock = 0;
  const unavailable = 'Layer unavailable. Check the matching map release.';
  host.hidden = false;
  for (const [i, [x, z]] of (
    [
      [3077, -1437],
      [3886, -2389],
      [3358, -1255],
    ] as const
  ).entries()) {
    get('pilot-' + i).onclick = () => fly(x, z, 100, true);
  }
  const toggle = get<HTMLInputElement>('toggle');
  const overview = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overview.id = 'public-symbols';
  overview.setAttribute('aria-hidden', 'true');
  const features = [
    [
      'stop',
      'Bus stops',
      3927,
      -2451,
      1100,
      '#1364a4',
      '<rect x="-5" y="-6" width="10" height="10" rx="2" fill="white"/><path d="M-3.5 -2H3.5" stroke="#1364a4" stroke-width="3.6"/><path stroke="white" stroke-width="2" d="M-3 3v3M3 3v3"/>',
    ],
    [
      'signal',
      'Traffic signals',
      3674.68,
      -453.61,
      850,
      '#162939',
      '<circle cy="-5" r="2.1" fill="#ff5d4c"/><circle r="2.1" fill="#ffc539"/><circle cy="5" r="2.1" fill="#26d588"/>',
    ],
    [
      'cycle',
      'Cycle lanes and tracks',
      3680.61,
      -421.58,
      1600,
      '#007264',
      '<g stroke="white" stroke-width="1.25" fill="none"><circle cx="-4.5" cy="2" r="2.9"/><circle cx="4.5" cy="2" r="2.9"/><path d="M-4.5 2L-2 -2H3L0 2H-4.5M0 2L-3 -4M4.5 2L2 -4H4"/></g>',
    ],
    [
      'tower',
      'Electricity pylons',
      500.31,
      4488.46,
      5800,
      '#6f418f',
      '<path d="M-4 6L0 -7L4 6L-2 0M-4 6L2 0M-6 0H6M-4 -3H4" stroke="white" fill="none" stroke-width="1.3"/>',
    ],
  ] as const;
  const groupsByName = new Map<string, { file: string; points: RecordPoint[] }>();
  const hits: [number, number, string, number][] = [];
  const markersByKey = new Map<string, SVGElement>();
  const scene = document.querySelector('main')!;
  scene.insertBefore(overview, document.getElementById('reticle'));
  function clearLayer() {
    select.value = '';
    select.dispatchEvent(new Event('change'));
    refresh();
  }
  toggle.onchange = () => {
    if (toggle.checked) clearLayer();
    refresh();
  };
  for (const [key, , x, z] of features) {
    get(key).onclick = () => {
      clearLayer();
      fly(x, z, key === 'tower' ? 170 : 100, true);
    };
  }
  const load = <T>(name: string) => read<T>(name, files[name]);
  async function open() {
    if (library || select.disabled) return;
    select.disabled = true;
    status.textContent = 'Opening public data…';
    try {
      library = checkLibrary(await load<Library>('layers.dat'));
      for (const [i, label] of groups.entries()) {
        const group = document.createElement('optgroup');
        group.label = label;
        for (const layer of library.layers.filter((l) => l.phase === i))
          group.appendChild(new Option(layer.name, layer.file));
        if (group.children.length) select.appendChild(group);
      }
      status.textContent = library.layers.length + ' layers in this map release';
      const items = library.layers;
      void Promise.allSettled(
        features.map(async ([key, label]) => {
          const layer = items.find((l) => l.name === label);
          if (!layer) return;
          const points = await load<RecordPoint[]>(layer.file);
          if (points.length !== layer.count) throw Error('Wrong layer size');
          groupsByName.set(key, { file: layer.file, points });
        }),
      ).then(() => {
        overview.dataset.ready = String(groupsByName.size);
        refresh();
      });
    } catch {
      status.textContent = unavailable;
    } finally {
      select.disabled = false;
    }
  }
  function reset() {
    clearInterval(clock);
    detail.replaceChildren();
    selected = undefined;
  }
  async function inspect(row: RecordPoint) {
    reset();
    selected = row;
    const [x, z, title, info, paths, id, shard] = row;
    fly(x, z, paths.length ? 800 : 160, false);
    const name = document.createElement('strong'),
      desc = document.createElement('div');
    name.textContent = title;
    desc.textContent = [info, id].filter(Boolean).join(' · ');
    detail.appendChild(name);
    detail.appendChild(desc);
    if (shard === null) {
      if (select.selectedOptions[0]?.text === 'Bus stops')
        desc.append(' · No timetable in this release');
      return;
    }
    const journeys = document.createElement('div');
    detail.appendChild(journeys);
    journeys.textContent = 'Reading scheduled services…';
    try {
      const [cal, data] = await Promise.all([
        calendar ?? load<Calendar>('calendar.dat'),
        load<Record<string, Schedule>>('departures-' + shard + '.dat'),
      ]);
      if (selected !== row) return;
      calendar = cal;
      const update = () => {
        journeys.textContent = [
          'Scheduled · Edinburgh time',
          ...scheduled(cal, data[id]!),
          'DfT BODS · through ' + cal.last,
        ].join('\n');
      };
      update();
      clock = window.setInterval(update, 30000);
    } catch {
      journeys.textContent = 'Timetable unavailable';
    }
  }
  function nearest() {
    lastX = anchorX;
    lastZ = anchorZ;
    const distance = (r: RecordPoint) => (r[0] - lastX) ** 2 + (r[1] - lastZ) ** 2;
    const sorted = matches.slice().sort((a, b) => distance(a) - distance(b));
    list.replaceChildren();
    for (const row of sorted.slice(0, 6)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = [row[2], row[3]].filter(Boolean).join(' · ');
      button.title = button.textContent;
      button.onclick = () => void inspect(row);
      list.appendChild(button);
    }
    if (!matches.length && rows.length) list.textContent = 'No matching records';
  }
  filter.oninput = () => {
    const text = filter.value.toLowerCase().trim().replaceAll('_', ' ');
    matches = text
      ? rows.filter((r) =>
          (r[2] + ' ' + r[3] + ' ' + r[5]).toLowerCase().replaceAll('_', ' ').includes(text),
        )
      : rows;
    reset();
    nearest();
    refresh();
  };
  void open();
  async function choose(index?: number) {
    const request = ++revision;
    reset();
    rows = matches = [];
    canvas.hidden = filter.hidden = source.hidden = true;
    canvas.remove();
    list.replaceChildren();
    filter.value = '';
    const layer = library?.layers.find((l) => l.file === select.value);
    if (!layer) {
      status.textContent = '';
      refresh();
      return;
    }
    status.textContent = 'Loading ' + layer.name + '…';
    try {
      const data = await load<RecordPoint[]>(layer.file);
      if (request !== revision) return;
      if (data.length !== layer.count) throw Error();
      source.textContent = layer.source + ' · ' + layer.licence;
      source.href = layer.url;
      status.textContent =
        layer.count.toLocaleString('en-GB') + ' records · retrieved ' + layer.date;
      for (const item of data) {
        if (layer.name === 'Traffic signals') {
          const [east, north] = city.centre;
          item[2] += ' · E' + Math.round(east! + item[0]) + ' N' + Math.round(north! - item[1]);
          item[3] = item[3]
            .replaceAll('_', ' ')
            .replace('traffic signals:direction ', 'Direction along road · ')
            .replace('traffic signals ', 'Type · ');
        }
        let radius = 0;
        for (const path of item[4])
          for (let i = 0; i < path.length; i += 2)
            radius = Math.max(
              radius,
              Math.abs(path[i]! - item[0]),
              Math.abs(path[i + 1]! - item[1]),
            );
        radii.set(item, radius);
      }
      rows = matches = data;
      filter.hidden = source.hidden = false;
      nearest();
      refresh();
      if (index !== undefined && rows[index]) await inspect(rows[index]);
    } catch {
      if (request === revision) status.textContent = unavailable;
    }
  }
  select.onchange = () => void choose();
  const markers: [number, number, RecordPoint][] = [];
  function pick(x: number, y: number) {
    let hit: RecordPoint | undefined,
      best = 13;
    if (canvas.hidden) {
      for (let i = hits.length - 1; i >= 0; i--) {
        const [u, v, file, index] = hits[i]!;
        if (Math.hypot(x - u, y - v) > 12) continue;
        select.value = file;
        void choose(index);
        return true;
      }
      return false;
    }
    for (const [u, v, r] of markers) {
      const d = Math.hypot(x - u, y - v);
      if (d < best) {
        best = d;
        hit = r;
      }
    }
    if (!hit) return false;
    void inspect(hit);
    return true;
  }
  const pos = new Vector3();
  function draw(
    camera: PerspectiveCamera,
    target: Vector3,
    ground: (x: number, z: number) => number | undefined,
    walk: boolean,
  ) {
    anchorX = target.x;
    anchorZ = target.z;
    const reach = Math.max(160, camera.position.distanceTo(target) * 1.8);
    function project(x: number, z: number) {
      const y = ground(x, z) ?? target.y;
      pos.set(x, pivot.value + (y - pivot.value) * exaggeration.value, z).project(camera);
      pos.x = ((pos.x + 1) * innerWidth) / 2;
      pos.y = ((1 - pos.y) * innerHeight) / 2;
      return Math.abs(pos.z) <= 1;
    }
    hits.length = 0;
    const visible = new Set<string>();
    if (
      !walk &&
      !select.value &&
      toggle.checked &&
      !scene.hasAttribute('data-measuring') &&
      scene.hasAttribute('data-city')
    ) {
      const distance = camera.position.distanceTo(target);
      const occupied = new Set<string>();
      for (const [key, , , , limit, colour, icon] of features) {
        const layer = groupsByName.get(key);
        if (!layer || distance > limit) continue;
        for (const [idx, r] of layer.points.entries()) {
          const [u, v, angle] = r[7] ?? r;
          if (Math.abs(u - target.x) > reach || Math.abs(v - target.z) > reach || !project(u, v))
            continue;
          const { x, y } = pos;
          if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
          const spacing = key === 'cycle' ? 62 : 22;
          const bin = key + '-' + Math.floor(x / spacing) + '-' + Math.floor(y / spacing);
          if (occupied.has(bin)) continue;
          occupied.add(bin);
          const id = key + idx;
          let marker = markersByKey.get(id);
          if (!marker) {
            marker = document.createElementNS(overview.namespaceURI!, 'g') as SVGElement;
            marker.dataset.kind = key;
            if (key === 'stop') marker.dataset.stop = r[5];
            marker.innerHTML =
              '<circle r="10" fill="' + colour + '" stroke="white" stroke-width="1.4"/>' + icon;
            if (typeof angle === 'number') {
              const pointer = document.createElementNS(overview.namespaceURI!, 'path');
              pointer.setAttribute('d', 'M9 -5L18 0L9 5Z');
              pointer.setAttribute('stroke', 'white');
              pointer.setAttribute('stroke-width', '1.4');
              pointer.setAttribute('fill', colour);
              marker.appendChild(pointer);
            }
            overview.appendChild(marker);
            markersByKey.set(id, marker);
          }
          marker.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
          if (
            typeof angle === 'number' &&
            project(u + Math.cos(angle) * 2, v + Math.sin(angle) * 2)
          ) {
            const rotation = (Math.atan2(pos.y - y, pos.x - x) * 180) / Math.PI;
            marker.lastElementChild!.setAttribute('transform', 'rotate(' + rotation + ')');
          }
          visible.add(id);
          hits.push([x, y, layer.file, idx]);
        }
      }
    }
    for (const [key, node] of markersByKey)
      if (!visible.has(key)) {
        node.remove();
        markersByKey.delete(key);
      }
    overview.toggleAttribute(
      'data-centred',
      hits.some(([x, y]) => Math.hypot(x - innerWidth / 2, y - innerHeight / 2) < 16),
    );
    canvas.hidden = !rows.length || walk;
    if (canvas.hidden) {
      if (canvas.isConnected) canvas.remove();
      return;
    }
    if (!canvas.isConnected)
      document.querySelector('main')!.insertBefore(canvas, document.getElementById('reticle'));
    if (Math.hypot(lastX - anchorX, lastZ - anchorZ) > 80 && !host.contains(document.activeElement))
      nearest();
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth;
      canvas.height = innerHeight;
    }
    markers.length = 0;
    pen.clearRect(0, 0, innerWidth, innerHeight);
    const bins = new Set<number>();
    const drawRow = (r: RecordPoint, active: boolean) => {
      const [x, z, , , paths] = r;
      const radius = radii.get(r) ?? 0;
      if (!active && Math.max(Math.abs(x - target.x), Math.abs(z - target.z)) > reach + radius)
        return;
      // At a city overview thousands of bay outlines would occupy a
      // fraction of a pixel each. Keep the selectable markers.
      const lines = active || matches.length < 2000 || radius * innerHeight > reach * 1.4;
      pen.strokeStyle = active ? '#ffd576' : '#61e7eb';
      pen.lineWidth = active ? 4 : 2;
      if (lines && paths.length) {
        pen.beginPath();
        for (const path of paths) {
          let moving = false;
          for (let i = 0; i < path.length; i += 2) {
            if (!project(path[i]!, path[i + 1]!)) {
              moving = false;
              continue;
            }
            if (moving) pen.lineTo(pos.x, pos.y);
            else pen.moveTo(pos.x, pos.y);
            moving = true;
          }
        }
        pen.stroke();
      }
      if (!project(x, z) || pos.x < 0 || pos.y < 0 || pos.x > innerWidth || pos.y > innerHeight)
        return;
      const bin = Math.floor(pos.x / 15) * 10000 + Math.floor(pos.y / 15);
      if (!active && bins.has(bin)) return;
      bins.add(bin);
      markers.push([pos.x, pos.y, r]);
      pen.beginPath();
      pen.arc(pos.x, pos.y, active ? 7 : 3.8, 0, 2 * Math.PI);
      pen.fillStyle = active ? '#ffd576' : '#61e7eb';
      pen.fill();
      pen.strokeStyle = '#0d293c';
      pen.lineWidth = 1.6;
      pen.stroke();
      if (active) {
        pen.font = 'bold 14px sans-serif';
        pen.lineWidth = 4;
        pen.strokeText(r[2], pos.x + 11, pos.y + 4);
        pen.fillText(r[2], pos.x + 11, pos.y + 4);
      }
    };
    for (const r of matches) if (r !== selected) drawRow(r, false);
    if (selected) drawRow(selected, true);
  }
  return { open, draw, pick, hits };
}
