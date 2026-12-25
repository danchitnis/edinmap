import { Vector3, Vector4 } from 'three';
export type Head = { position: Vector3; mask: Vector4 };
export async function lampIndex() {
  const response = await fetch('/lamps.bin');
  if (!response.ok || !response.body) throw Error('Lamp export unavailable');
  const bytes = new DataView(
    await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
  );
  const index = new Map<number, Head[]>();
  if (bytes.byteLength % 24) throw Error('Invalid lamp export');
  for (let i = 0; i < bytes.byteLength; i += 24) {
    const position = new Vector3(
      bytes.getFloat32(i, true),
      bytes.getFloat32(i + 4, true),
      bytes.getFloat32(i + 8, true),
    );
    const word = (j: number) => bytes.getUint16(j, true) + 65536 * bytes.getUint8(j + 2);
    const mask = new Vector4(word(i + 12), word(i + 15), word(i + 18), word(i + 21));
    const key = Math.floor(position.x / 128) * 1024 + Math.floor(position.z / 128);
    if (!index.has(key)) index.set(key, []);
    index.get(key)!.push({ position, mask });
  }
  return index;
}

export function nearestLights(
  index: Map<number, Head[]> | undefined,
  origin: Vector3,
  camera: import('three').PerspectiveCamera,
  level: number,
) {
  const close: { light: Head; d: number }[] = [];
  if (index && level) {
    const forward = camera.getWorldDirection(new Vector3());
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const key = (Math.floor(origin.x / 128) + i) * 1024 + Math.floor(origin.z / 128) + j;
        for (const light of index.get(key) ?? []) {
          const delta = light.position.clone().sub(origin),
            d = delta.length();
          if (d < 240 && (origin !== camera.position || delta.dot(forward) > -18))
            close.push({ light, d });
        }
      }
  }
  close.sort((a, b) => a.d - b.d);
  const count = Math.min(close.length, [0, 8, 20, 32][level]!);
  const limit = close[count]?.d ?? 240;
  return { close, count, limit };
}
