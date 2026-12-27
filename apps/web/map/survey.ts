import { city, streetGroup } from '#city/index.ts';
import type { CameraPhoto as Photo } from '#city/survey/register.ts';
import districts from '#city/district-views.json' with { type: 'json' };
import type { Street } from '#city/data.ts';
import { waterSample } from './water.ts';
import '../styles/survey.css';

export async function survey(dialog: HTMLDialogElement, jump: (x: number, z: number) => void) {
  const response = await fetch('/photo-survey.json');
  if (!response.ok) throw Error('Photo survey unavailable');
  const all = ((await response.json()) as Photo[]).sort((a, b) => a.title.localeCompare(b.title));
  const root = document.createElement('section');
  root.id = 'photo-survey';
  root.innerHTML = `<button id="survey-back">← Map information</button><h2>Photo survey</h2>
 <div class="survey-controls"><select aria-label="Evidence type"><option>All</option><option>Landmarks</option><option>Buildings</option><option>Roads</option><option>Trees</option><option>Lamps</option><option>Furniture</option></select>
 <span>Camera locations</span><button id="survey-fit">Fit city</button><button id="survey-out" aria-label="Zoom survey out">−</button><button id="survey-in" aria-label="Zoom survey in">+</button></div>
 <div class="survey-grid"><div><canvas tabindex="0" aria-label="Survey map. Drag to pan or use arrow keys. Use plus or minus to zoom."></canvas>
 <small><b>● Landmarks</b> <strong>● Buildings</strong> <em>● Streets</em> · © OpenStreetMap contributors</small></div>
 <aside><input type="search" placeholder="Place or photographer" aria-label="Search photographs"><small aria-live="polite"></small><article></article><div id="survey-results"></div></aside></div>
 <small>Pins show approximate camera locations. Photos without a known viewpoint appear only in the list. Links open online.</small>`;
  dialog.appendChild(root);
  const get = <T = HTMLDivElement>(q: string) => root.querySelector(q) as T;
  const canvas = get<HTMLCanvasElement>('canvas'),
    ctx = canvas.getContext('2d')!;
  const search = get<HTMLInputElement>('[type=search]'),
    filter = get<HTMLSelectElement>('select');
  let rows = all,
    selected: Photo | undefined;
  const { west, north, cols, rows: count, span } = city.grid,
    W = cols * span,
    H = count * span;
  let x = west + W / 2,
    z = north + H / 2,
    zoom = 1,
    w = 0,
    h = 0,
    k = 1;
  const land = document.createElement('canvas');
  land.width = 1250;
  land.height = Math.round((1250 * H) / W);
  const coast = land.getContext('2d')!;
  coast.fillStyle = '#122b3a';
  coast.fillRect(0, 0, land.width, land.height);
  coast.fillStyle = '#071926';
  for (let i = 0; i < land.width; i++)
    for (let j = 0; j < land.height; j++)
      if (waterSample(west + (i * W) / land.width, north + (j * H) / land.height) >= 64)
        coast.fillRect(i, j, 1, 1);
  const roads = new Map<number, Path2D>();
  // Load only nearby street groups on demand. Source pins and credits work
  // independently of the optional detailed street layer.
  function streets() {
    const cell = city.grid.tileAt(x, z);
    if (cell < 0 || cell >= cols * count) return;
    const group = streetGroup(cell);
    if (roads.has(group)) return;
    const path = new Path2D();
    roads.set(group, path);
    void fetch(city.webPath + 'streets-' + group + '.dat')
      .then(async (res) => {
        if (!res.ok || !res.body) return;
        const tile = (await new Response(
          res.body.pipeThrough(new DecompressionStream('gzip')),
        ).json()) as Record<string, Street[]>;
        for (const s of Object.entries(tile).flatMap(([id, paths]) =>
          id === 'fixtures' ? [] : paths,
        ))
          if (s[0] === 'carriageway')
            for (const r of s[4]) {
              path.moveTo(r[0]! / 10, r[1]! / 10);
              for (let i = 2; i < r.length; i += 2) path.lineTo(r[i]! / 10, r[i + 1]! / 10);
            }
        draw();
      })
      .catch(() => {
        roads.delete(group);
      });
  }
  function xy(q: number[]) {
    return [(q[0]! - x) * k + w / 2, (q[1]! - z) * k + h / 2] as const;
  }
  function draw() {
    if (root.hidden || !dialog.open) return;
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.scale(ratio, ratio);
    k = Math.min(w / W, h / H) * zoom;
    ctx.fillStyle = '#071926';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2 - x * k, h / 2 - z * k);
    ctx.scale(k, k);
    ctx.drawImage(land, west, north, W, H);
    if (zoom > 5) {
      streets();
      ctx.fillStyle = '#34505c';
      for (const path of roads.values()) ctx.fill(path, 'evenodd');
    }
    ctx.restore();
    ctx.fillStyle = '#9fb4bd';
    ctx.font = '11px system-ui';
    for (const view of districts) {
      const [a, b] = xy([view.pos[0]!, view.pos[2]!]);
      ctx.fillText(view.label, a + 5, b - 9);
    }
    for (const p of rows) {
      if (!p.camera) continue;
      const [a, b] = xy(p.camera);
      ctx.beginPath();
      ctx.arc(a, b, 3.4, 0, 2 * Math.PI);
      ctx.fillStyle =
        p.tags[0] === 'Landmarks' ? '#ffba61' : p.tags[0] === 'Buildings' ? '#8cb7ff' : '#71e5c8';
      ctx.fill();
    }
    if (selected?.camera) {
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(...xy(selected.camera), 8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  function choose(p?: Photo) {
    selected = p;
    const card = get('article');
    card.replaceChildren();
    if (p) {
      const title = document.createElement('strong'),
        desc = document.createElement('p'),
        link = document.createElement('a'),
        button = document.createElement('button');
      title.textContent = p.title;
      desc.textContent = p.detail + (p.camera ? '' : ' · Camera location unavailable');
      link.textContent = p.author + ' · ' + p.license + ' ↗';
      link.href = p.page;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.replaceChildren(title, desc, link);
      if (p.camera) {
        const [u, v] = p.camera;
        button.textContent = 'Explore camera location';
        button.onclick = () => jump(u!, v!);
        card.appendChild(button);
        x = u!;
        z = v!;
        zoom = Math.max(zoom, 18);
      }
    } else card.textContent = 'Select a dot or title for the source, photographer and licence.';
    draw();
  }
  function list() {
    const q = search.value.trim().toLowerCase();
    rows = all.filter(
      (p) =>
        (filter.value === 'All' || p.tags.includes(filter.value)) &&
        [p.title, p.detail, p.author].some((s) => s.toLowerCase().includes(q)),
    );
    get('aside small').textContent =
      rows.length + ' sources · ' + rows.filter((p) => p.camera).length + ' cameras';
    get('#survey-results').replaceChildren(
      ...rows.map((p) => {
        const b = document.createElement('button');
        b.textContent = p.title;
        b.onclick = () => choose(p);
        return b;
      }),
    );
    choose();
  }
  filter.onchange = list;
  search.oninput = list;
  function magnify(f: number, a = w / 2, b = h / 2) {
    const old = zoom;
    zoom = Math.max(1, Math.min(200, f * zoom));
    x += ((a - w / 2) * (1 - old / zoom)) / k;
    z += ((b - h / 2) * (1 - old / zoom)) / k;
    draw();
  }
  get('#survey-in').onclick = () => magnify(2);
  get('#survey-out').onclick = () => magnify(0.5);
  get('#survey-fit').onclick = () => {
    x = west + W / 2;
    z = north + H / 2;
    zoom = 1;
    choose();
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    magnify(Math.exp(-e.deltaY * 0.004), e.offsetX, e.offsetY);
  };
  const touches = new Map<number, [number, number]>();
  let moved = false;
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, [e.offsetX, e.offsetY]);
    moved = touches.size > 1;
  };
  canvas.onpointermove = (e) => {
    const prev = touches.get(e.pointerId);
    if (!prev) return;
    const a = e.offsetX,
      b = e.offsetY;
    const other = Array.from(touches.entries()).find(([id]) => id !== e.pointerId)?.[1];
    const dx = a - prev[0],
      dy = b - prev[1];
    if (!moved && Math.hypot(dx, dy) < 4) return;
    moved = true;
    touches.set(e.pointerId, [a, b]);
    if (other)
      magnify(
        Math.hypot(a - other[0], b - other[1]) /
          Math.max(1, Math.hypot(prev[0] - other[0], prev[1] - other[1])),
        ...other,
      );
    else {
      x = Math.max(west, Math.min(west + W, x - dx / k));
      z = Math.max(north, Math.min(north + H, z - dy / k));
      draw();
    }
  };
  canvas.onpointercancel = (e) => touches.delete(e.pointerId);
  canvas.onpointerup = (e) => {
    touches.delete(e.pointerId);
    if (moved) return;
    const dist = (p: Photo) => {
      if (!p.camera) return Infinity;
      const [a, b] = xy(p.camera);
      return Math.hypot(a - e.offsetX, b - e.offsetY);
    };
    const hits = rows.filter((p) => dist(p) < 11).sort((a, b) => dist(a) - dist(b));
    if (hits.length) choose(hits[(hits.findIndex((p) => p === selected) + 1) % hits.length]);
  };
  canvas.onkeydown = (e) => {
    if (e.key === '+' || e.key === '=') magnify(2);
    if (e.key === '-') magnify(0.5);
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      x += (80 * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'))) / k;
      z += (80 * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'))) / k;
      draw();
    }
  };
  const observer = new ResizeObserver(draw);
  observer.observe(canvas);
  function hide() {
    root.hidden = true;
    dialog.classList.remove('survey-open');
    dialog.setAttribute('aria-labelledby', 'about-title');
  }
  get('#survey-back').onclick = () => {
    hide();
    dialog.querySelector<HTMLButtonElement>('#open-survey')!.focus();
  };
  dialog.addEventListener('close', hide);
  get('h2').id = 'survey-title';
  list();
  return () => {
    dialog.classList.add('survey-open');
    dialog.setAttribute('aria-labelledby', 'survey-title');
    root.hidden = false;
    draw();
    search.focus();
  };
}
