export function flightInstruments(
  keys: Set<string>,
  faceForward: () => void,
  refresh: () => void,
  onRange: (metres: number) => void,
) {
  const selector = document.getElementById('flight-distance');
  if (!(selector instanceof HTMLSelectElement)) throw new Error('Missing flight distance selector');
  const flightDistance = selector;
  const range = () => Number(flightDistance.value);
  flightDistance.onchange = () => onRange(range());
  const flightAltitude = document.getElementById('flight-altitude')!;
  const flightHeading = document.getElementById('flight-heading')!;
  const flightView = document.getElementById('flight-view')!;
  const strip = document.querySelector<HTMLElement>('#bearing-strip div')!;
  const degrees = (yaw: number) => ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
  const angle = (yaw: number) => String(Math.round(degrees(yaw)) % 360).padStart(3, '0') + '°';
  document.querySelector<HTMLButtonElement>('#forward-view')!.onclick = faceForward;
  for (const [id, key] of [
    ['steer-left', 'ArrowLeft'],
    ['steer-right', 'ArrowRight'],
    ['ascend', 'KeyE'],
    ['descend', 'KeyQ'],
  ] as const) {
    const control = document.getElementById(id)!;
    control.onpointerdown = (e) => {
      control.setPointerCapture(e.pointerId);
      keys.add(key);
      refresh();
    };
    control.onlostpointercapture = () => keys.delete(key);
  }
  return {
    range,
    show(height: number, heading: number, yaw: number) {
      // Two copies of the compass rose let the strip cross north without a seam.
      flightAltitude.textContent = Math.round(height) + ' m';
      flightHeading.textContent = angle(heading);
      flightView.textContent = angle(yaw);
      strip.style.transform =
        'translateX(' + (-3 * degrees(yaw) - 1080 * (degrees(yaw) < 90 ? 1 : 0)) + 'px)';
    },
  };
}
