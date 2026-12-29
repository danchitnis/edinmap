import type { Cycling } from './runtime.ts';
import { bluetooth } from './bluetooth.ts';
import './ride.css';

type Point = [number, number];
type Host = {
  visibility: (slot?: HTMLElement) => void;
  refresh: () => void;
  pickGround: (x: number, y: number) => Point | undefined;
  profile: (slot: HTMLElement, heights: Float32Array, grade: number, speed: number) => void;
  streets: (p: Point) => boolean;
  project: (x: number, z: number) => Point | undefined;
  start: (x: number, z: number) => void;
  exit: () => void;
};
export function cyclingPanel(bike: Cycling, host: Host) {
  const panel = document.createElement('section');
  panel.id = 'cycling';
  panel.hidden = true;
  panel.innerHTML = `
 <svg class="course" aria-hidden="true"><g class="grades" /></svg>
 <div class="ride-panel editor">
   <strong>Bike route</strong>
   <p>Click to add a point. Drag to move it. Shift-click to remove.</p>
   <label class="snap"><input type="checkbox" id="bike-snap" checked> Snap to roads and paths</label>
   <p id="snap-help">Includes cycle lanes, pavements and off-road paths.</p>
   <div class="grade-key"><span>Downhill</span><span>Flat</span><span>Uphill</span></div>
   <div id="route-visibility"></div>
   <p class="length" role="status"></p>
   <div class="row"><button id="bike-confirm" class="primary">Confirm route</button>
   <button id="bike-undo">Undo</button><button id="bike-cancel">Cancel</button></div>
 </div>
 <div class="ride-panel dashboard">
   <div class="stats">
     <span><small id="power-label">Power</small><b id="power">—</b> W</span>
     <span><small>Speed</small><b id="velocity">0.0</b> km/h</span>
     <span><small>Cadence</small><b id="cadence">—</b> rpm</span>
   </div>
   <div class="drivetrain">
     <span><small>Gear ratio</small><b id="gear-ratio"></b></span>
     <svg viewBox="0 0 194 66" role="img" aria-label="Virtual drivetrain" fill="none" stroke="#8ce8fe">
       <circle id="rear-gear" cx="37" cy="33" stroke-width="3" />
       <circle id="front-gear" cx="157" cy="33" stroke-width="3" />
       <path id="rear-spokes" stroke-width="1.4" opacity=".75"/>
       <path id="chain" stroke="white" stroke-width="2" stroke-dasharray="3.8 2.2" />
       <circle cx="37" cy="33" r="2.5" fill="#8ce8fe" />
       <circle cx="157" cy="33" r="4" fill="#8ce8fe" />
       <path id="crank" d="M157 9V57 M151 9H163 M151 57H163" stroke-width="3.5" stroke-linecap="round" />
     </svg>
   </div>
   <div id="bike-profile"></div>
   <div id="ride-visibility"></div>
   <div class="row"><span id="progress"></span><span id="slope"></span><span id="motion"></span></div>
   <div class="row">
   <button id="bike-virtual" aria-pressed="false">Virtual shifting</button>
   <button id="bike-erg" aria-pressed="true">ERG</button>
   </div>
   <div class="row">
   <button id="gear-down" aria-label="Shift down">−</button>
   <strong id="erg-target" hidden></strong>
   <button id="gear" title="Gearing and ride settings" aria-expanded="false"></button>
   <button id="gear-up" aria-label="Shift up">+</button>
   <button id="bike-pause">Pause</button>
   </div>
   <div class="setup" hidden>
   <p id="gear-report"></p>
   <p id="trainer-report" hidden></p>
   <button id="gear-easiest" aria-pressed="false">Always select easiest gear</button>
   <label>Drivetrain <select id="rings"><option>1×</option><option>2×</option><option selected>3×</option></select></label>
   <label>Chainring <select id="chainring"></select></label>
   <label>Cassette <select id="cassette"></select></label>
   <fieldset>
   <legend>Pause to edit</legend>
   <label>Front teeth <input id="front-list" type="text"></label>
   <label>Rear teeth (9–12) <input id="rear-list" type="text"></label>
   <button id="custom">Update gearing</button>
   <p id="custom-note" role="status"></p>
   <label>Rider + bike (kg) <input id="mass" type="number" min="35" max="200" value="70"></label>
   <label>Wheel (mm) <input id="wheel" type="number" min="1000" max="3000" value="1515"></label>
   <label>Simulate inertia <input id="inertia" type="checkbox" checked></label>
   <label>Headwind (m/s) <input type="number" id="wind" min="-30" max="30" value="0" step="any"></label>
   <label>Rolling resistance <input type="number" id="rolling" min="0" max="0.0255" step="any" value="0.004"></label>
   <label>Wind drag (kg/m) <input type="number" id="drag" min="0" max="2.55" step="any" value="0.51"></label>
   </fieldset>
   <small id="acks"></small>
   </div>
   <label class="demo">Demo rpm <input type="range" id="demo-rpm" min="0" max="130" value="80"></label>
   <div class="row"><button id="bike-connect">Connect KICKR</button>
   <button class="primary" id="bike-start">Ride demo</button></div>
   <p id="bike-status" role="status"></p>
 </div>`;
  document.querySelector('main')!.appendChild(panel);
  const get = <T = HTMLElement>(id: string) => panel.querySelector('#' + id) as T;
  const button = (id: string) => get<HTMLButtonElement>(id);
  const input = (id: string) => get<HTMLInputElement>(id);
  const select = (id: string) => get<HTMLSelectElement>(id);
  const text = (id: string, value: string) => {
    const e = get(id);
    if (e.textContent !== value) e.textContent = value;
  };
  const svg = panel.querySelector('svg')!;
  const grades = svg.querySelector('.grades')!;
  const display = panel.querySelector<HTMLElement>('.length')!;
  const setup = panel.querySelector<HTMLElement>('.setup')!;
  let editing = false,
    riding = false,
    path = bike.path(),
    message = '',
    problem = '',
    pins: (Point | undefined)[] = [];
  const warning = document.createElement('button');
  warning.id = 'bike-load-warning';
  warning.hidden = true;
  warning.onclick = () => {
    warning.hidden = true;
  };
  document.querySelector('main')!.appendChild(warning);
  const trainer = bluetooth(bike, (s) => {
    if (bike.state().warning && !riding) {
      warning.textContent = s + ' · Dismiss';
      warning.hidden = false;
    }
    message = s;
    host.refresh();
  });
  const snapping = input('bike-snap');
  snapping.onchange = () => {
    bike.snap(snapping.checked);
    text(
      'snap-help',
      snapping.checked
        ? 'Includes cycle lanes, pavements and off-road paths.'
        : 'Place points freely, including across gaps.',
    );
    update();
  };
  let drag:
    | {
        id: number;
        index: number;
        x: number;
        y: number;
        dx: number;
        dy: number;
        remove: boolean;
        moved: boolean;
      }
    | undefined;
  function update(note = '') {
    path = bike.path();
    button('bike-confirm').disabled = !path.valid || !!drag;
    button('bike-undo').disabled = !path.canUndo;
    snapping.disabled = !!drag;
    display.textContent =
      note ||
      (!path.pins.length
        ? 'Choose a starting point'
        : path.pins.length === 2
          ? 'Choose the next point'
          : path.valid
            ? path.pins.length / 2 + ' points · ' + (path.length / 1000).toFixed(2) + ' km'
            : 'Move a point to avoid doubling back or overlapping');
    host.refresh();
  }
  function clearDrawing() {
    pins = [];
    svg.querySelectorAll('[data-pin]').forEach((node) => node.remove());
    grades.replaceChildren();
  }
  function edit(on: boolean) {
    if (!on) finishDrag(false);
    panel.hidden = !on;
    editing = on;
    host.visibility(on ? get('route-visibility') : undefined);
    panel.toggleAttribute('data-editing', on);
    if (on) update();
    else clearDrawing();
  }
  function remove(i: number) {
    bike.edit(0, 0, i);
    update();
  }
  button('bike-undo').onclick = () => {
    bike.undo();
    update();
  };
  function place(p: Point | undefined, moving: boolean) {
    if (!p) {
      update('Point outside the map');
      return;
    }
    if (snapping.checked && !host.streets(p)) {
      update('Zoom in for paths or turn off snapping');
      return;
    }
    const ok = moving ? bike.dragTo(...p) : bike.edit(...p, -1);
    update(
      ok
        ? ''
        : snapping.checked
          ? 'Move farther from the next point or turn off snapping.'
          : 'Keep neighbouring points at least 1 m apart.',
    );
  }
  // Keep the pin captured beyond its hit circle and leave empty space
  // available to the map controls.
  svg.addEventListener('pointerdown', (event) => {
    if (!editing || drag || !event.isPrimary || event.button !== 0) return;
    const node = (event.target as Element).closest('[data-pin]');
    if (!node) return;
    const index = Number(node.getAttribute('data-pin'));
    const pin = pins[index];
    if (!pin || !bike.beginDrag(index)) return;
    const { pointerId: id, clientX: x, clientY: y } = event;
    drag = {
      id,
      index,
      x,
      y,
      dx: pin[0] - x,
      dy: pin[1] - y,
      remove: event.shiftKey,
      moved: false,
    };
    svg.setPointerCapture(id);
    svg.classList.add('dragging');
    event.preventDefault();
    update();
  });
  function dragPoint(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.id || !editing) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3) return;
    drag.moved = true;
    if (!drag.remove)
      place(host.pickGround(event.clientX + drag.dx, event.clientY + drag.dy), true);
  }
  function finishDrag(commit: boolean) {
    if (!drag) return;
    const { id, index, remove: deleting, moved } = drag;
    drag = undefined;
    bike.endDrag(commit);
    if (svg.hasPointerCapture(id)) svg.releasePointerCapture(id);
    svg.classList.remove('dragging');
    if (commit && deleting && !moved) remove(index);
    else update();
  }
  // Chrome can drop SVG capture mid-drag. Track the same pointer across
  // the map until release, even if the next event targets the canvas.
  window.addEventListener(
    'pointerdown',
    (e) => {
      // Retire a stale grab if the previous release was outside the window.
      if (drag?.id === e.pointerId) finishDrag(false);
    },
    true,
  );
  window.addEventListener(
    'pointermove',
    (e) => {
      if (drag?.id === e.pointerId && e.buttons & 1) dragPoint(e);
    },
    true,
  );
  window.addEventListener(
    'pointerup',
    (e) => {
      if (drag?.id !== e.pointerId) return;
      dragPoint(e);
      finishDrag(true);
    },
    true,
  );
  window.addEventListener(
    'pointercancel',
    (e) => {
      if (drag?.id === e.pointerId) finishDrag(false);
    },
    true,
  );
  window.addEventListener('blur', () => finishDrag(false));
  button('bike-cancel').onclick = () => {
    finishDrag(false);
    bike.clear();
    host.exit();
  };
  button('bike-confirm').onclick = () => {
    if (!path.valid) return;
    bike.confirm();
    bike.cadence(input('demo-rpm').valueAsNumber);
    editing = false;
    riding = true;
    host.visibility(get('ride-visibility'));
    message = problem = '';
    panel.removeAttribute('data-editing');
    clearDrawing();
    host.start(path.pins[0]!, path.pins[1]!);
  };
  const shift = (direction: number) => {
    bike.shift(direction);
    host.refresh();
  };
  button('gear-easiest').onclick = () => {
    bike.automatic(!bike.state().automatic);
    host.refresh();
  };
  button('custom').onclick = () => {
    const teeth = (id: string) => input(id).value.trim().split(/[, ]+/).map(Number);
    const ok = bike.customize(teeth('front-list'), teeth('rear-list'));
    text(
      'custom-note',
      ok
        ? 'Gearing updated'
        : 'Enter distinct values from 9 to 60, with one value per ring and 9–12 cogs.',
    );
    if (ok) previousPreset = -1;
    host.refresh();
  };
  for (const id of ['bike-virtual', 'bike-erg']) {
    button(id).onclick = () => {
      bike.erg(id === 'bike-erg');
      host.refresh();
    };
  }
  button('gear-down').onclick = () => shift(-1);
  button('gear-up').onclick = () => shift(1);
  button('gear').onclick = () => {
    setup.hidden = !setup.hidden;
    button('gear').setAttribute('aria-expanded', String(!setup.hidden));
  };
  for (const id of ['chainring', 'cassette', 'rings'])
    select(id).onchange = () => {
      bike.select(
        select('rings').selectedIndex,
        +select('chainring').value,
        +select('cassette').value,
      );
      host.refresh();
    };
  for (const id of ['mass', 'wheel', 'inertia', 'wind', 'rolling', 'drag'])
    input(id).onchange = () => {
      const field = input(id);
      if (field.type === 'number' && (!field.value || !field.checkValidity()))
        field.value = field.defaultValue;
      bike.settings(+input('mass').value, +input('wheel').value / 1000, input('inertia').checked);
      bike.environment(+input('wind').value, +input('rolling').value, +input('drag').value);
    };
  input('demo-rpm').oninput = () => {
    bike.cadence(input('demo-rpm').valueAsNumber);
    host.refresh();
  };
  button('bike-connect').onclick = () => {
    trainer.pause();
    if (trainer.connected()) trainer.disconnect();
    else void trainer.connect();
  };
  button('bike-start').onclick = () => {
    if (bike.state().done) {
      host.exit();
      return;
    }
    if (bike.resume(trainer.connected())) {
      problem = '';
      trainer.service();
    }
    host.refresh();
  };
  button('bike-pause').onclick = () => {
    trainer.pause();
    host.refresh();
  };
  let previousPreset = -1;
  function dashboard(grade: number, blocked: boolean) {
    trainer.service();
    const s = bike.state();
    if (blocked) problem = 'Road blocked or loading · Wait or return to map';
    else if (problem) problem = '';
    const unavailable = s.live && !s.fresh;
    text('power-label', !s.live && !s.paused ? 'Est. power' : 'Power');
    text('power', unavailable || !Number.isFinite(s.watts) ? '—' : s.watts.toFixed(0));
    text('velocity', (s.speed * 3.6).toFixed(1));
    text('cadence', unavailable || s.paused ? '—' : s.rpm.toFixed(0));
    text(
      'progress',
      (s.distance / 1000).toFixed(2) + ' / ' + (path.length / 1000).toFixed(2) + ' km',
    );
    text('slope', (grade > 0 ? '+' : '') + (grade * 100).toFixed(1) + '%');
    const slot = get('bike-profile');
    slot.hidden = blocked;
    if (!blocked) host.profile(slot, s.profile, grade, s.speed);
    text(
      'motion',
      s.done ? 'Finished' : s.paused ? 'Paused' : s.coast ? 'Coasting' : s.live ? 'Live' : 'Demo',
    );
    const connected = trainer.connected();
    const unsupported = connected && s.ready && !s.ergReady;
    button('bike-erg').disabled = unsupported;
    button('bike-erg').title = unsupported
      ? 'Trainer does not support 30–100 W in 5 W steps'
      : 'Constant power with automatic shifting';
    button('bike-erg').setAttribute('aria-pressed', String(s.erg));
    button('bike-virtual').setAttribute('aria-pressed', String(!s.erg));
    get('erg-target').hidden = !s.erg;
    text('erg-target', s.target + ' W');
    text('gear', (s.erg || s.automatic ? 'Auto ' : 'Gear ') + s.front + ' / ' + s.rear + ' ▾');
    text('gear-ratio', (s.front / s.rear).toFixed(2));
    const front = s.front * 0.48,
      rear = s.rear * 0.48;
    const dx = (rear - front) / 120,
      dy = Math.sqrt(1 - dx * dx);
    const a = 37 + rear * dx,
      b = 157 + front * dx,
      h = rear * dy,
      k = front * dy;
    get('front-gear').setAttribute('r', String(front));
    get('rear-gear').setAttribute('r', String(rear));
    get('rear-spokes').setAttribute(
      'd',
      `M${37 - rear} 33h${rear * 2}M37 ${33 - rear}v${rear * 2}`,
    );
    get('rear-spokes').setAttribute('transform', `rotate(${(s.rearAngle * 180) / Math.PI} 37 33)`);
    get('chain').setAttribute(
      'd',
      `M${a} ${33 - h}L${b} ${33 - k} A${front} ${front} 0 ${+(front > rear)} 1 ${b} ${33 + k} L${a} ${33 + h} A${rear} ${rear} 0 ${+(rear > front)} 1 ${a} ${33 - h}Z`,
    );
    get('chain').setAttribute('stroke-dashoffset', String(-s.chainPhase * 6));
    get('crank').setAttribute('transform', `rotate(${(s.crank * 180) / Math.PI} 157 33)`);
    const settingsLocked = !s.paused || s.stopping;
    if (settingsLocked && !setup.querySelector('fieldset')!.disabled) setup.scrollTop = 0;
    setup.querySelector('fieldset')!.disabled = settingsLocked;
    select('rings').disabled = settingsLocked;
    button('gear-easiest').setAttribute('aria-pressed', String(s.automatic));
    text(
      'gear-easiest',
      s.automatic ? '✓ Easiest gear always selected' : 'Always select easiest gear',
    );
    button('gear-easiest').hidden = s.erg;
    button('gear-down').disabled = s.erg ? s.target <= 30 : s.automatic || !s.canDownshift;
    button('gear-up').disabled = s.erg ? s.target >= 100 : s.automatic;
    button('gear-down').setAttribute('aria-label', s.erg ? 'Decrease target by 5 W' : 'Shift down');
    button('gear-up').setAttribute('aria-label', s.erg ? 'Increase target by 5 W' : 'Shift up');
    select('chainring').disabled = select('cassette').disabled = s.erg || s.automatic;
    const displayValue = (v: number) => (Number.isFinite(v) ? v.toFixed(0) : '—');
    text(
      'gear-report',
      s.erg
        ? 'Automatic gear · ' + s.target + ' W target · ' + s.usable + ' pairs'
        : s.usable +
            ' usable pairs · ' +
            s.demand.toFixed(0) +
            ' W required · Floor ' +
            displayValue(s.floor) +
            ' W · ' +
            s.torque.toFixed(1) +
            ' N·m requested',
    );
    get('trainer-report').hidden = !connected || s.erg;
    if (connected && !s.erg) {
      const profile = Number.isFinite(s.trainerKg)
        ? s.trainerKg.toFixed(1) + ' kg'
        : 'unavailable · using system mass';
      const torque =
        s.rpm > 0 && Number.isFinite(s.watts)
          ? ' · ' + ((s.watts * 60) / (2 * Math.PI * s.rpm)).toFixed(1) + ' N·m measured'
          : '';
      text('trainer-report', 'Trainer profile ' + profile + torque);
    }
    text('acks', s.commands + ' confirmed commands · Resistance ' + displayValue(s.resistance));
    if (previousPreset !== s.preset) {
      input('front-list').value = s.rings.join(', ');
      input('rear-list').value = s.cogs.join(', ');
      select('rings').selectedIndex = previousPreset = s.preset;
      for (const [id, values] of [
        ['chainring', s.rings],
        ['cassette', s.cogs],
      ] as const) {
        select(id).replaceChildren(...Array.from(values, (v) => new Option(v + ' T', String(v))));
      }
    }
    select('chainring').value = String(s.front);
    select('cassette').value = String(s.rear);
    for (const id of ['cassette', 'chainring']) {
      for (const opt of select(id).options) {
        const ratio = id === 'cassette' ? s.front / +opt.value : +opt.value / s.rear;
        opt.disabled = ratio < s.front / s.rear && Math.fround(ratio) < s.minimumRatio;
      }
    }
    text('bike-connect', connected ? 'Disconnect' : 'Connect KICKR');
    panel.querySelector<HTMLElement>('.demo')!.hidden = connected;
    text('bike-start', s.done ? 'Return to map' : connected ? 'Start live' : 'Ride demo');
    button('bike-start').disabled =
      !s.done &&
      (!s.paused ||
        s.stopping ||
        blocked ||
        (connected && (!s.ready || !s.fresh || (s.erg && unsupported))));
    button('bike-pause').disabled = s.paused;
    text(
      'bike-status',
      s.warning
        ? 'Load unconfirmed · Check trainer'
        : s.stopping
          ? 'Releasing resistance…'
          : problem ||
            (s.erg && unsupported
              ? 'ERG unavailable on this trainer. Choose Virtual shifting.'
              : connected && s.ready && !s.fresh
                ? 'Waiting for speed and cadence'
                : !s.paused && s.atMinimum && !s.coast
                  ? 'Minimum load · ' +
                    displayValue(s.floor) +
                    ' W at ' +
                    displayValue(s.rpm) +
                    ' rpm'
                  : s.erg
                    ? 'Automatic gears · 5 W steps · Pedal at 40 rpm or above'
                    : connected && s.paused && s.ready
                      ? message + ' · Starts flat. Load engages at 40 rpm.'
                      : s.blocked && !s.paused
                        ? 'Trainer limit · Neutral load'
                        : message ||
                          (s.automatic
                            ? 'Automatic · Easiest usable gear · M for map'
                            : 'Use [ and ] to shift · M for map')),
    );
  }
  return {
    editing: () => editing,
    riding: () => riding,
    route: () => path.curve,
    open: () => edit(true),
    close: () => {
      if (riding) {
        riding = false;
        bike.pause();
        trainer.disconnect();
      }
      edit(false);
    },
    shift,
    dashboard,
    click(x: number, y: number, removePin: boolean, p?: Point) {
      if (removePin) {
        const i = pins.findIndex((q) => q && Math.hypot(q[0] - x, q[1] - y) <= 13);
        if (i >= 0) remove(i);
      } else if (!drag) place(p, false);
    },
    draw() {
      if (!editing) return;
      const { curve } = path;
      const lines = new Map<number, string>();
      let last = '';
      for (let i = 0; i < curve.length; i += 3) {
        const q = host.project(curve[i]!, curve[i + 1]!);
        const next = q ? q[0].toFixed(1) + ' ' + q[1].toFixed(1) : '';
        if (last && next && last !== next) {
          const colour = curve[i + 2]!;
          lines.set(colour, (lines.get(colour) ?? '') + 'M' + last + 'L' + next);
        }
        last = next;
      }
      while (grades.children.length > lines.size) grades.lastElementChild!.remove();
      let band = 0;
      for (const [colour, line] of lines) {
        let stroke = grades.children[band++];
        if (!stroke) {
          stroke = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          grades.appendChild(stroke);
        }
        const hex = '#' + colour.toString(16).padStart(6, '0');
        if (stroke.getAttribute('stroke') !== hex) stroke.setAttribute('stroke', hex);
        if (stroke.getAttribute('d') !== line) stroke.setAttribute('d', line);
      }
      const count = path.pins.length / 2;
      while (svg.children.length > count + 1) svg.lastElementChild!.remove();
      pins = [];
      for (let i = 0; i < count; i++) {
        const q = host.project(path.pins[2 * i]!, path.pins[2 * i + 1]!);
        pins.push(q);
        let marker = svg.children[i + 1];
        if (!marker) {
          marker = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          marker.setAttribute('data-pin', String(i));
          marker.innerHTML = '<circle r="12"/><text y="4">' + (i + 1) + '</text>';
          svg.appendChild(marker);
        }
        marker.classList.toggle('selected', drag?.index === i);
        const position = q ? 'translate(' + q.join(' ') + ')' : 'translate(-50 -50)';
        if (marker.getAttribute('transform') !== position)
          marker.setAttribute('transform', position);
      }
    },
  };
}
