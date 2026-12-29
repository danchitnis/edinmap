import ui from '../../../shared/interface.json' with { type: 'json' };
import { mapScene, paintMap, type Streets } from './minimap.ts';

export function travelMap(refresh: () => void) {
  const canvas = document.querySelector<HTMLCanvasElement>('#minimap')!;
  const toggle = document.querySelector<HTMLButtonElement>('#minimap-toggle')!;
  const ctx = canvas.getContext('2d');
  const { width, height } = ui.minimap;
  canvas.width = width * 2;
  canvas.height = (height + 34) * 2;
  ctx?.scale(2, 2);
  let enabled = true;
  let data: Streets | undefined;
  let loading = false;
  let previous = '';
  toggle.onclick = () => {
    enabled = !enabled;
    if (enabled && !data?.names.length) data = undefined;
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.title = enabled ? 'Hide travel map' : 'Show travel map';
    refresh();
  };

  function hide() {
    canvas.hidden = true;
    previous = '';
  }

  // Only load the local vector layer on first use. A failed request must
  // never prevent travel, and switching the map back on allows a retry.
  async function load() {
    loading = true;
    try {
      const { default: source } = await import('#city/minimap.json?raw');
      data = JSON.parse(source) as Streets;
    } catch {
      data = { cells: {}, names: [] };
    } finally {
      loading = false;
      previous = '';
      refresh();
    }
  }

  return {
    hide,
    draw(x: number, z: number, bearing: number, ahead: number, route?: Float32Array) {
      if (!enabled || !ctx) return hide();
      if (!data && !loading) void load();
      const key = [x, z, bearing, ahead].join(',');
      if (key === previous) return;
      previous = key;
      const scene = mapScene(data ?? { cells: {}, names: [] }, x, z, bearing, ahead);
      if (!data) scene.street = 'Loading streets…';
      else if (!data.names.length) scene.street = 'Map unavailable';
      paintMap(ctx, scene, route);
      canvas.hidden = false;
      canvas.setAttribute('aria-label', (scene.street || 'Off street') + ' · ' + scene.heading);
    },
  };
}
