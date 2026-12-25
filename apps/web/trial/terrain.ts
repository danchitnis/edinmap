import { BufferAttribute } from 'three';
import { deckStyle } from '../../../shared/geometry.ts';
import type { mesh } from '../map/city/geometry.ts';

// A fixed indexed DTM replaces external raster and imagery requests in both
// pilots. Cut a matching hole in the regional grid for the local survey.
export const tiles = { mile: [3800, -1950], dean: [1200, -2000], seat: [4500, -960] } as const;
export async function ground(name: keyof typeof tiles, make: typeof mesh) {
  const [cx, cz] = tiles[name];
  const objects = await Promise.all(
    ['region', name].map(async (key) => {
      const far = key === 'region',
        x = far ? -7500 : cx,
        z = far ? -7500 : cz,
        step = far ? 25 : 2,
        n = far ? 601 : 513;
      const res = await fetch('/terrain/' + key + '.bin');
      const grid = new Int16Array(await res.arrayBuffer());
      if (!res.ok || grid.length !== n * n) throw Error('Generate trial terrain before running');
      const positions = new Float32Array(n * n * 3),
        attributes = new Float32Array(n * n * 5),
        indices: number[] = [];
      for (let i = 0; i < n * n; i++) {
        const col = i % n,
          row = Math.floor(i / n),
          px = x + col * step,
          pz = z + row * step,
          y = grid[i]! / 50;
        positions.set([px, y - (far ? 1.5 : 0.08), pz], i * 3);
        attributes.set(
          [y, y <= 0 ? 0x476e86 : name === 'seat' && !far ? 0x81955a : 0x8c8d78, deckStyle, 0, 0],
          i * 5,
        );
        if (!row || !col) continue;
        if (far && px - step >= cx && px <= cx + 1024 && pz - step >= cz && pz <= cz + 1024)
          continue;
        indices.push(i - n - 1, i - 1, i - n, i - 1, i, i - n);
      }
      const obj = make({ positions, attributes });
      obj.geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1));
      return { obj, grid };
    }),
  );
  const heights = objects[1]!.grid;
  return {
    meshes: objects.map((x) => x.obj),
    height(x: number, z: number) {
      const u = (x - cx) / 2,
        v = (z - cz) / 2,
        i = Math.floor(u) + Math.floor(v) * 513;
      const a = u % 1,
        b = v % 1;
      return (
        ((1 - b) * ((1 - a) * heights[i]! + a * heights[i + 1]!) +
          b * ((1 - a) * heights[i + 513]! + a * heights[i + 514]!)) /
        50
      );
    },
  };
}
