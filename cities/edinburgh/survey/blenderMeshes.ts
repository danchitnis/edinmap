import { unzlibSync } from 'fflate';
import { type Batch, type V, masonryStyle } from '../../../shared/geometry.ts';

// tools/bake-survey.py writes a sequence of indexed objects per footprint.
// Keep caches separate since part numbers are local to their source tile.
export function blenderMeshes(
  models: Record<number, string>,
  [x, y, z]: V,
  masonry?: ReadonlySet<number>,
) {
  const cache = new Map<number, DataView>();
  return (m: Batch, part: number) => {
    let data = cache.get(part);
    if (!data) {
      const bytes = unzlibSync(Uint8Array.from(atob(models[part]!), (c) => c.charCodeAt(0)));
      data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      cache.set(part, data);
    }
    let offset = 0;
    while (offset < data.byteLength) {
      const count = data.getUint16(offset, true),
        faces = data.getUint16(offset + 2, true);
      offset += 4;
      const points: V[] = [];
      for (let i = 0; i < count; i++, offset += 6)
        points.push([
          x + data.getInt16(offset, true) / 100,
          y + data.getInt16(offset + 2, true) / 100,
          z + data.getInt16(offset + 4, true) / 100,
        ]);
      for (let i = 0; i < faces; i++, offset += 10) {
        const color = data.getUint32(offset + 6, true);
        m.tri(
          points[data.getUint16(offset, true)]!,
          points[data.getUint16(offset + 2, true)]!,
          points[data.getUint16(offset + 4, true)]!,
          color,
          color === 0x597482 ? -11 : masonry?.has(color) ? masonryStyle : 0,
        );
      }
    }
  };
}
