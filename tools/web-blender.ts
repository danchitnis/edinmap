import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import hashes from '../cities/edinburgh/pipeline/blender.json' with { type: 'json' };
import { blenderRoot } from './paths.ts';
import { frontageGroup, type Frontages } from '#city/frontages.ts';
import { city } from '#city/index.ts';

const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');

// Only ship reviewed bakes. No native bundle, geometry pack or public/ input
// is copied into the site. A checkout without the optional bakes still works.
function reviewed(file: string, digest: string) {
  if (!file || !existsSync(file)) return;
  const bytes = readFileSync(file);
  if (hash(bytes) !== digest) throw Error('Unreviewed Blender bake at ' + file);
  return bytes;
}

// The public and local editions have identical geometry. Ignore only
// the transit overlay files when matching a reviewed landmark bake.
export function geometryDigest(manifest: Record<string, string>) {
  const geometry = Object.entries(manifest)
    .filter(([name]) => !/^(layers|layer-\d+|calendar|departures-\d+)\.dat$/.test(name))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return hash(Buffer.from(JSON.stringify(geometry)));
}

export function webBlender(manifest: Record<string, string>) {
  const files = new Map<string, Buffer>();
  const inventory: Record<string, string> = {};
  function add(key: string, bytes: Buffer) {
    const compressed = gzipSync(bytes);
    const name =
      (key.startsWith('district') ? '' : 'blender-') + key + '-' + hash(compressed) + '.dat';
    files.set(name, compressed);
    inventory[key] = name;
  }
  const materials = reviewed(blenderRoot + '/materials.bin', hashes['materials.bin']);
  if (materials) {
    const layers = 28,
      stride = 1398100,
      top = 512 * 512 * 4;
    const end = 4 + layers * stride;
    if (
      materials.toString('ascii', 0, 4) !== 'EMT5' ||
      materials.toString('ascii', end, end + 4) !== 'KIT1'
    )
      throw Error('Invalid Blender materials');
    // Mip-major transfer needs one queue write per level for the entire array.
    const small: Buffer[] = [],
      large: Buffer[] = [];
    for (let side = 512, offset = 4; side >= 1; side /= 2) {
      const size = side * side * 4;
      for (let i = 0; i < layers; i++) {
        const start = offset + i * stride;
        (size === top ? large : small).push(materials.subarray(start, start + size));
      }
      offset += size;
    }
    add('base', Buffer.concat([...small, materials.subarray(end)]));
    add('fine', Buffer.concat(large));
  }
  if (
    // These reviewed editions use identical building footprints and landmark sites.
    ![
      'e1abe7c69a0e83ac308063a542788b24740d96a00fb5582222203aabe0e8e90c',
      'a71de7b3023e74e22464f445928580de60770728bbe9a4e4a800d49f3d710369',
      '1e6e937efe96da257c82a21ad2dda2359d27707787d3548275be8103b606b532',
      'e594c1fb7263f0d8bc22283d84e28c1bc72d6e8d30fe0cc59bde42141a1183f0',
      'edbf2bc9a43d539a6d11ebf37bb8d5d82a110740684df1570dfd080eae8a35b3',
    ].includes(geometryDigest(manifest))
  )
    return { files, inventory };
  const shells = reviewed(blenderRoot + '/facades.bin', hashes['facades.bin']);
  if (shells) {
    const cells = JSON.parse(shells.toString('utf8', 4)) as Frontages[];
    if (shells.toString('ascii', 0, 4) !== 'EFA1' || cells.length !== city.grid.count)
      throw Error('Invalid city frontages');
    const groups = new Map<number, Record<number, Frontages>>();
    cells.forEach((parts, id) => {
      const key = frontageGroup(id);
      const block = groups.get(key) ?? {};
      block[id] = parts;
      groups.set(key, block);
    });
    for (const [key, block] of groups) add('district' + key, Buffer.from(JSON.stringify(block)));
  }
  const models = reviewed(blenderRoot + '/landmarks.bin', hashes['landmarks.bin']);
  if (models) {
    const cells = new Map<number, Buffer[]>();
    let p = 72;
    for (let i = 0; i < models.readUInt32LE(68); i++) {
      const id = models.readUInt32LE(p),
        count = models.readUInt32LE(p + 4);
      p += 8;
      // ELM1 has no UVs. Drop those two floats per vertex.
      const packed = Buffer.alloc(count * 16);
      const header = Buffer.alloc(28);
      const low = [Infinity, Infinity, Infinity],
        high = [-Infinity, -Infinity, -Infinity];
      for (let j = 0; j < count; j++, p += 24) {
        models.copy(packed, j * 16, p, p + 16);
        for (let axis = 0; axis < 3; axis++) {
          const v = models.readFloatLE(p + axis * 4);
          low[axis] = Math.min(low[axis]!, v);
          high[axis] = Math.max(high[axis]!, v);
        }
      }
      header.writeUInt32LE(count);
      [...low, ...high].forEach((v, i) => header.writeFloatLE(v, 4 + 4 * i));
      const list = cells.get(id) ?? [];
      list.push(header, packed);
      cells.set(id, list);
    }
    if (p !== models.length) throw Error('Invalid Blender landmarks');
    for (const [id, list] of cells) add(String(id), Buffer.concat(list));
  }
  return { files, inventory };
}
