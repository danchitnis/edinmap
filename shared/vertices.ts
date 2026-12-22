import type { Buffers } from './geometry.ts';

export function vertices(mesh: Buffers) {
  const count = mesh.positions.length / 3,
    bytes = Buffer.allocUnsafe(count * 24);
  if (count % 3 || mesh.attributes.length !== count * 5) throw Error('Invalid triangle data');
  for (let i = 0; i < count; i++) {
    const off = i * 24;
    for (let j = 0; j < 3; j++) bytes.writeFloatLE(mesh.positions[i * 3 + j]!, off + j * 4);
    const a = i * 5,
      style = Math.round(mesh.attributes[a + 2]!);
    bytes.writeUInt32LE(((style << 24) | (mesh.attributes[a + 1]! & 0xffffff)) >>> 0, off + 12);
    bytes.writeFloatLE(mesh.attributes[a + 3]!, off + 16);
    bytes.writeFloatLE(mesh.attributes[a + 4]!, off + 20);
  }
  return bytes;
}
