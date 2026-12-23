import ui from '../../../shared/interface.json' with { type: 'json' };

type Place = { label: string; x: number; z: number; aliases?: string[] };
type Row = [number, string, number, number];

export async function streetIndex() {
  return (await import('#city/search.json')).default as Row[];
}

export function placeSearch(jump: (x: number, z: number, distance: number) => void) {
  const field = document.querySelector<HTMLInputElement>('#find')!;
  const results = document.querySelector<HTMLElement>('#results')!;
  const places = JSON.parse(field.dataset.places!) as Place[];
  let labels: Row[] | undefined;
  let failed = false;
  function render() {
    const query = field.value.trim().toLowerCase();
    const seen = new Set<string>();
    const matches: { index: number; name: string; rank: number; x: number; z: number }[] = [];
    function add([rank, name, x, z]: Row) {
      const index = name.toLowerCase().indexOf(query);
      if (index < 0 || seen.has(name)) return;
      seen.add(name);
      matches.push({ index, name, rank, x, z });
    }
    for (const { label, aliases, x, z } of places) {
      add([0, label, x, z]);
      if (query) for (const name of aliases ?? []) add([0, name, x, z]);
    }
    if (query) labels?.forEach(add);
    matches.sort((a, b) => a.index - b.index || a.name.length - b.name.length || a.rank - b.rank);
    results.replaceChildren();
    for (const { rank, name, x, z } of matches.slice(0, ui.search.limit)) {
      const button = document.createElement('button');
      button.textContent = name;
      button.onclick = () => jump(x, z, rank >= 2 && rank <= 3 ? ui.search.far : ui.search.near);
      results.appendChild(button);
    }
    if (!matches.length)
      results.textContent = labels
        ? 'No matching places'
        : failed
          ? 'Street index unavailable. Reopen search to retry.'
          : 'Loading streets…';
  }
  field.oninput = render;
  field.onkeydown = (event) => {
    if (event.key === 'Enter') results.querySelector('button')?.click();
    if (event.key === 'ArrowDown') results.querySelector('button')?.focus();
  };
  return async () => {
    field.focus();
    field.select();
    failed = false;
    render();
    if (!labels) {
      try {
        labels = await streetIndex();
      } catch {
        failed = true;
      }
      render();
    }
  };
}
