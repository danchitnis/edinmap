import { CityClock, civil, fromCivil } from '../../../shared/daylight.ts';

export const clock = new CityClock();
export const detailRadius = { value: 310 };
const profiles = {
  Performance: [70, 190, 1, 1, 1, 1, 1, 1, 0],
  Ultra: [100, 310, 2, 2, 2, 2, 2, 2, 2],
  Cinematic: [100, 500, 3, 3, 3, 3, 3, 3, 3],
};
const labels = [
  'Scale',
  'Detail m',
  'Materials',
  'Reflections',
  'Shadows',
  'Foliage',
  'Sky',
  'Lamps',
  'Indirect',
];
const policies = ['Automatic', 'Resolution first', 'Effects first', 'Fixed quality'];
const key = 'edinmap.graphics.v1';
type Stage = 'CPU update' | 'CPU draw' | 'GPU shadows' | 'GPU scene';
const sliders: Record<Stage, number> = {
  'CPU update': 1,
  'CPU draw': 0,
  'GPU shadows': 4,
  'GPU scene': 2,
};

class Meter {
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private samples = new Map<Stage, number>();
  private pending: { name: Stage; query: WebGLQuery | null }[] = [];
  private gl: WebGL2RenderingContext;
  lastShadow = 0;
  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.ext;
  }
  sample(name: Stage, time: number) {
    if (!Number.isFinite(time) || time < 0 || time >= 1000) return;
    const old = this.samples.get(name) ?? time;
    this.samples.set(name, old + 0.09 * (time - old));
    if (name === 'GPU shadows' && time > 0) this.lastShadow = time;
  }
  timed(name: Stage, render: (() => void) | null) {
    const ext = this.ext,
      gl = this.gl;
    if (!ext || this.pending.length >= 12) {
      render?.();
      return;
    }
    const query = render ? gl.createQuery() : null;
    if (!render || query) this.pending.push({ name, query });
    if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    try {
      render?.();
    } finally {
      if (query) gl.endQuery(ext.TIME_ELAPSED_EXT);
    }
  }
  reset() {
    for (const item of this.pending) if (item.query) this.gl.deleteQuery(item.query);
    this.pending = [];
    this.samples.clear();
    this.lastShadow = 0;
  }
  poll() {
    const gl = this.gl;
    if (this.ext && gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
      this.reset();
      return;
    }
    while (this.pending.length) {
      const { name, query } = this.pending[0]!;
      if (query && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      this.sample(name, query ? Number(gl.getQueryParameter(query, gl.QUERY_RESULT)) / 1e6 : 0);
      if (query) gl.deleteQuery(query);
    }
  }
  rows() {
    return [...this.samples.entries()].sort((a, b) => b[1] - a[1]);
  }
}

export function graphics(gl: WebGL2RenderingContext, refresh: () => void) {
  const meter = new Meter(gl);
  const main = document.querySelector('main')!;
  const root = document.createElement('div');
  root.id = 'render-ui';
  root.innerHTML = `
  <section id="clock-panel" class="popover" aria-label="Time settings" hidden>
    <div class="render-line" id="clock-editor">
      <input type="date" aria-label="Edinburgh date" min="2000-01-01" max="2099-12-31">
      <input type="time" aria-label="Edinburgh time">
      <span id="clock-zone"></span>
    </div>
    <div class="render-line">
      <button id="clock-live">Live</button>
      <button id="clock-play" aria-label="Play time">▶</button>
      <button id="clock-speed" aria-label="Playback speed">600×</button>
      <input type="range" min="0" max="1439" aria-label="Time of day">
    </div>
  </section>
  <div id="render-settings" class="popover" hidden>
    <div class="render-line"><select aria-label="Profile"><option>Performance</option><option>Ultra</option><option>Cinematic</option><option disabled>Custom</option></select>
    <button id="render-stats">Stats · F3</button></div>
    <select aria-label="Slow frames">${policies.map((p) => '<option>' + p + '</option>').join('')}</select>
    <div id="render-sliders"></div>
  </div>
  <div id="frame-times" hidden><button id="frame-summary">— FPS</button><div id="frame-rows"></div><div id="frame-slider"></div></div>`;
  main.appendChild(root);
  const get = <T = HTMLElement>(id: string) => root.querySelector(id) as T;
  const live = get('#clock-live'),
    zone = get('#clock-zone'),
    play = get('#clock-play'),
    speed = get('#clock-speed'),
    clockPanel = get('#clock-panel');
  const date = get<HTMLInputElement>('input[type=date]'),
    time = get<HTMLInputElement>('input[type=time]'),
    minutes = get<HTMLInputElement>('#clock-panel input[type=range]');
  const stats = get('#frame-times'),
    rows = get('#frame-rows'),
    pin = get('#frame-slider');
  const profile = get<HTMLSelectElement>('[aria-label=Profile]'),
    policy = get<HTMLSelectElement>('[aria-label="Slow frames"]');
  const heading = get('#frame-summary');
  let chosen = profiles.Ultra.slice(),
    active = chosen.slice(),
    selected: Stage | undefined;
  profile.value = 'Ultra';
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as {
      profile: string;
      policy: string;
      values: number[];
      stats: boolean;
    } | null;
    if (
      saved &&
      [...Object.keys(profiles), 'Custom'].includes(saved.profile) &&
      policies.includes(saved.policy) &&
      Array.isArray(saved.values) &&
      saved.values.length === 9 &&
      saved.values.every(
        (v, i) =>
          Number.isInteger(v) &&
          v >= (i === 0 ? 50 : i === 1 ? 120 : 0) &&
          v <= (i === 0 ? 100 : i === 1 ? 600 : 3),
      )
    ) {
      profile.value = saved.profile;
      policy.value = saved.policy;
      chosen = saved.values;
      stats.hidden = !saved.stats;
    }
  } catch {
    /* Private browsing may disable storage. */
  }
  function persist() {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({
          profile: profile.value,
          policy: policy.value,
          values: chosen,
          stats: !stats.hidden,
        }),
      );
    } catch {
      /* Keep preferences in memory. */
    }
  }
  function displayTime() {
    const utc = clock.instant(),
      local = civil(utc),
      iso = new Date(local * 1000).toISOString(),
      minute = iso.slice(11, 16);
    zone.textContent = local === utc ? 'GMT' : 'BST';
    if (document.activeElement !== date) date.value = iso.slice(0, 10);
    if (document.activeElement !== time) time.value = minute;
    minutes.value = String(+minute.slice(0, 2) * 60 + +minute.slice(3));
    minutes.style.setProperty('--fill', (minutes.valueAsNumber / 1439) * 100 + '%');
    live.setAttribute('aria-pressed', String(clock.rate === 1));
    play.textContent = clock.rate ? 'Ⅱ' : '▶';
    play.setAttribute('aria-label', clock.rate ? 'Pause time' : 'Play time');
    speed.textContent = clock.speed + '×';
  }
  function set(rate: number, utc = clock.instant()) {
    clock.set(rate, utc);
    displayTime();
    refresh();
  }
  live.onclick = () => set(1);
  play.onclick = () => set(clock.rate ? 0 : clock.speed);
  speed.onclick = () => {
    clock.speed = clock.speed === 60 ? 600 : clock.speed === 600 ? 3600 : 60;
    set(clock.rate > 1 ? clock.speed : clock.rate);
  };
  date.oninput = time.oninput = () => {
    const utc = fromCivil(date.value + 'T' + time.value);
    if (date.value && date.validity.valid && time.value && Number.isFinite(utc)) {
      set(0, utc);
      // Reflect Edinburgh's spring clock change even while the time field is focused.
      time.value = new Date(civil(utc) * 1000).toISOString().slice(11, 16);
    }
  };
  minutes.oninput = () => {
    const min = minutes.valueAsNumber;
    time.value =
      String(Math.floor(min / 60)).padStart(2, '0') + ':' + String(min % 60).padStart(2, '0');
    time.dispatchEvent(new Event('input'));
  };
  let cost = 0,
    scale = 100,
    refreshHz = 60,
    last = 0,
    lastUi = 0,
    average = 0,
    frames = 0,
    elapsed = 0;
  function reset() {
    cost = 0;
    scale = chosen[0]!;
    active = chosen.slice();
    persist();
    refresh();
  }
  function slider(i: number) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'range';
    input.dataset.setting = String(i);
    input.min = i === 0 ? '50' : i === 1 ? '120' : '0';
    input.max = i === 0 ? '100' : i === 1 ? '600' : '3';
    input.setAttribute('aria-label', labels[i]!);
    input.value = String(chosen[i]);
    const out = document.createElement('output');
    out.textContent = input.value;
    label.textContent = labels[i]!;
    label.appendChild(input);
    label.appendChild(out);
    input.oninput = () => {
      chosen[i] = input.valueAsNumber;
      profile.value = 'Custom';
      reset();
      sync();
    };
    return label;
  }
  function sync() {
    policy.disabled = profile.value === 'Cinematic';
    get('#render-stats').setAttribute('aria-pressed', String(!stats.hidden));
    root.querySelectorAll<HTMLInputElement>('[data-setting]').forEach((input) => {
      const i = Number(input.dataset.setting);
      input.value = String(chosen[i]);
      input.nextElementSibling!.textContent = String(active[i]);
    });
  }
  labels.forEach((_, i) => get('#render-sliders').appendChild(slider(i)));
  profile.onchange = () => {
    chosen = profiles[profile.value as keyof typeof profiles].slice();
    policy.disabled = profile.value === 'Cinematic';
    reset();
    sync();
  };
  policy.onchange = () => {
    if (profile.value === 'Cinematic' && policy.value !== 'Fixed quality') profile.value = 'Custom';
    reset();
    sync();
  };
  function select(name?: Stage) {
    selected = selected === name ? undefined : name;
    pin.replaceChildren(...(selected ? [slider(sliders[selected])] : []));
    sync();
  }
  function toggle() {
    stats.hidden = !stats.hidden;
    meter.reset();
    persist();
    sync();
    refresh();
  }
  get('#render-stats').onclick = toggle;
  heading.onclick = () => {
    rows.hidden = !rows.hidden;
    pin.hidden = rows.hidden;
  };
  window.addEventListener(
    'keydown',
    (e) => {
      if (main.inert || document.querySelector('dialog[open]')) return;
      if (e.key === 'F3') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat) toggle();
      } else if (e.key === 'Escape' && selected) {
        e.stopImmediatePropagation();
        select();
      } else if (e.target instanceof HTMLInputElement && root.contains(e.target))
        e.stopImmediatePropagation();
    },
    true,
  );
  function show() {
    sync();
    if (stats.hidden) return;
    heading.textContent = average
      ? `${Math.round(1000 / average)} FPS  ${average.toFixed(1)} ms  ${active[0]}%`
      : '— FPS';
    if (rows.hidden) return;
    const sampled = meter.rows();
    const measured = sampled.some(([n]) => n === 'GPU scene')
      ? sampled
      : sampled.filter(([n]) => n.startsWith('CPU'));
    const items = measured.map(([name, ms]) => {
      const b = document.createElement('button'),
        k = (ms * refreshHz) / 1000;
      b.style.setProperty('--cost', k > 0.53 ? '#ff6a5c' : k > 0.21 ? '#ffb84d' : '#70e7b1');
      b.style.setProperty('--width', Math.max(4, Math.min(100, k * 100)) + '%');
      b.innerHTML = name + '<i></i><span>' + ms.toFixed(2) + ' ms</span>';
      if (name === 'GPU shadows') b.title = 'Last update ' + meter.lastShadow.toFixed(2) + ' ms';
      b.onclick = () => {
        select(name);
        b.blur();
      };
      return b;
    });
    if (
      !rows.contains(document.activeElement) &&
      !rows.matches(':active') &&
      !rows.querySelector(':active')
    ) {
      rows.replaceChildren(...items);
      if (!measured.some(([n]) => n === 'GPU scene')) rows.append('GPU timing unavailable');
    }
  }
  // Estimate display cadence from animation callbacks without a render loop
  // while idle. Exclude suspended tabs, review and long gaps between requests.
  let fastest = Infinity;
  function measure(previous = 0, count = 0) {
    requestAnimationFrame((now) => {
      if (previous && now - previous > 3) fastest = Math.min(fastest, now - previous);
      if (count < 24) measure(now, count + 1);
      else if (Number.isFinite(fastest)) refreshHz = Math.round(1000 / fastest);
    });
  }
  measure();
  document.addEventListener('visibilitychange', () => {
    last = 0;
    meter.reset();
    if (!document.hidden) {
      fastest = Infinity;
      measure();
      refresh();
    }
  });
  setInterval(() => {
    if (!document.hidden && clock.rate === 1 && !main.inert) refresh();
  }, 1000);
  scale = chosen[0]!;
  active = chosen.slice();
  sync();
  function begin(now: number, phone: boolean, still: boolean) {
    const delta = now - last;
    last = now;
    if (phone || document.hidden || delta > 300 || delta <= 0) {
      meter.reset();
      frames = elapsed = average = 0;
    } else {
      if (!stats.hidden) meter.poll();
      average = average ? 0.91 * average + 0.09 * delta : delta;
      elapsed += delta;
      frames++;
      if (elapsed > 650 && frames > 5) {
        const ratio = (elapsed * refreshHz) / (1000 * frames);
        if (policy.value !== 'Fixed quality' && profile.value !== 'Cinematic') {
          if (ratio > 1.11) {
            if (policy.value !== 'Resolution first' || scale <= 45) cost = Math.min(3, cost + 1);
            if (policy.value !== 'Effects first' || cost === 3) scale = Math.max(45, scale - 8);
          } else if (ratio < 1.025) {
            if (cost > 0 && (policy.value === 'Resolution first' || scale >= chosen[0]!)) cost--;
            else scale = Math.min(chosen[0]!, scale + 4);
          }
        }
        frames = elapsed = 0;
      }
    }
    active = chosen.map((v, i) => {
      if (phone) return profile.value === 'Ultra' && (i === 3 || i === 8) ? 3 : v;
      if (i === 0) return scale;
      if (i === 1) return cost === 3 ? Math.round(v * 0.7) : v;
      if (!cost && still && profile.value === 'Ultra' && (i === 3 || i === 8)) return 3;
      return Math.max(
        v && [2, 5, 6, 7].includes(i) ? 1 : 0,
        v - Math.max(0, cost - ([3, 8].includes(i) ? 0 : 1)),
      );
    });
    detailRadius.value = active[1]!;
    if (now - lastUi > 220) {
      if (!clockPanel.hidden) displayTime();
      show();
      lastUi = now;
    }
    return active;
  }
  function draw(start: number, shadow: (() => void) | null, scene: () => void) {
    const now = performance.now();
    if (stats.hidden || main.inert) {
      shadow?.();
      scene();
    } else {
      meter.sample('CPU update', now - start);
      meter.timed('GPU shadows', shadow);
      meter.timed('GPU scene', scene);
      meter.sample('CPU draw', performance.now() - now);
    }
    if (!main.inert && (clock.rate > 1 || !stats.hidden)) refresh();
  }
  return { begin, draw, displayTime, sync };
}
