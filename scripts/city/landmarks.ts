// Generate geometry in survey coordinates. Ordinary walls come from the measured
// footprint, these separate models provide the distinctive parts of the skyline.
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync, gunzipSync } from 'node:zlib';
import { Batch, type V } from '../../src/map/city/geometry.ts';
import type { Tile } from '../../src/map/city/data.ts';
const dir = 'public/city/v1/';
const stone = 0xb9a68a,
  dark = 0x655c54,
  copper = 0x537873,
  slate = 0x414550,
  cream = 0xe4d5b5;
for (let id = 0; id < 960; id++) {
  const data = gunzipSync(readFileSync(dir + id + '.bin'));
  const tile = JSON.parse(data.toString('utf8', 4, data.readUInt32LE() + 4)) as Tile;
  for (const [, base, h, , , model] of tile.b) {
    if (!model) continue;
    const m = new Batch(),
      y = base / 10,
      top = y + h / 10;
    m.anchor = y;
    function spire(x: number, z: number, b: number, height: number, r: number) {
      m.box(x, b, z, r * 1.65, height * 0.42, r * 1.65, dark, 0, 6);
      m.tower(x, b + height * 0.4, z, r * 1.1, r * 1.1, height * 0.05, stone, 8);
      m.tower(x, b + height * 0.45, z, r, 0.075, height * 0.55, slate, 8);
      for (const dx of [-0.72, 0.72])
        for (const dz of [-0.72, 0.72])
          m.tower(
            x + r * dx,
            b + height * 0.39,
            z + r * dz,
            r * 0.19,
            0.02,
            height * 0.23,
            dark,
            6,
          );
    }
    function dome(x: number, z: number, b: number, r: number, col = copper) {
      m.tower(x, b - 2, z, r, r, 2, stone, 24);
      for (let i = 0; i < 10; i++) {
        const theta = (i * Math.PI) / 20,
          next = ((i + 1) * Math.PI) / 20;
        m.tower(
          x,
          b + r * Math.sin(theta),
          z,
          r * Math.cos(theta),
          r * Math.cos(next),
          r * (Math.sin(next) - Math.sin(theta)),
          col,
          24,
        );
      }
      m.tower(x, b + r, z, r * 0.12, r * 0.07, r * 0.2, dark);
    }
    function columns(
      x: number,
      z: number,
      b: number,
      n: number,
      height: number,
      gap: number,
      angle: number,
    ) {
      for (let i = 0; i < n; i++) {
        const a = x + Math.cos(angle) * (i - (n - 1) / 2) * gap,
          c = z + Math.sin(angle) * (i - (n - 1) / 2) * gap;
        m.tower(a, b - 2, c, gap * 0.24, gap * 0.19, height + 2, stone, 14);
        m.box(a, b + height - 0.55, c, gap * 0.55, 0.6, gap * 0.55, cream, angle);
      }
      m.box(x, b + height, z, n * gap, 1.2, gap * 0.88, stone, angle);
    }
    switch (model) {
      case 'scott': {
        const x = 3085.85,
          z = -1402.2;
        for (const i of [-1, 1])
          for (const j of [-1, 1]) {
            const a = x + i * 5 + j * 1.25,
              c = z + j * 5 - i * 1.25;
            spire(a, c, y - 2, 36, 2.45);
            m.tower(a, y - 2, c, 2.75, 1.2, 20, dark, 8);
          }
        for (const dir of [-1, 1]) {
          for (let i = 0; i < 17; i++) {
            const t = (i - 8) * 0.62,
              base = y + 15 - Math.abs(t) * 1.3;
            for (const [a, c] of [
              [t, dir * 5],
              [dir * 5, t],
            ] as const)
              m.box(
                x + a + c * 0.25,
                base,
                z + c - a * 0.25,
                1.55,
                y + 19 - base,
                1.55,
                dark,
                -0.245,
              );
          }
        }
        m.tower(x, y + 18, z, 7.5, 5, 6, dark, 8);
        m.tower(x, y + 24, z, 5.4, 0.12, 37, dark, 8);
        for (let i = 0; i < 8; i++) {
          const theta = (i * Math.PI) / 4;
          spire(x + 4 * Math.cos(theta), z + 4 * Math.sin(theta), y + 21, 21, 1.05);
        }
        for (const h of [19, 27, 35, 43, 50])
          m.tower(x, y + h, z, (64 - h) * 0.154, (64 - h) * 0.15, 0.63, stone, 8);
        m.tower(x, y, z, 1.9, 1.9, 1.7, cream);
        m.tower(x, y + 1.7, z, 1.1, 0.5, 2.8, cream);
        break;
      }
      case 'balmoral': {
        const x = 3294,
          z = -1465;
        m.box(x, y + 25, z, 10, 18, 10, stone, -0.24, 3);
        for (const side of [-1, 1])
          for (const axis of [0, 1]) {
            for (let i = 0; i < 28; i++) {
              const p = (i: number): V => {
                const a = Math.cos((i * Math.PI) / 14) * 3.25,
                  b = 5.1 * side;
                return [
                  x + (axis ? b : a) * 0.97 + (axis ? a : b) * 0.24,
                  y + 38 + Math.sin((i * Math.PI) / 14) * 3.25,
                  z + (axis ? a : b) * 0.97 - (axis ? b : a) * 0.24,
                ];
              };
              const c: V = [
                x + side * (axis ? 4.94 : 1.22),
                y + 38,
                z + side * (axis ? -1.22 : 4.94),
              ];
              m.tri(c, p(i), p(i + 1), i % 7 === 0 ? dark : cream);
            }
          }
        m.box(x, y + 43, z, 12, 1, 12, cream, -0.24);
        m.tower(x, y + 44, z, 6, 3, 7, copper, 8);
        dome(x, z, y + 51, 3.2);
        m.tower(x, y + 54, z, 0.4, 0, 5, dark);
        for (const [a, c] of [
          [3340, -1478],
          [3305, -1424],
          [3349, -1434],
        ] as const)
          dome(a, c, y + 30, 4.8);
        break;
      }
      case 'giles':
        m.box(3230, y + 13, -1079, 13, 18, 13, dark, -0.15, 6);
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          for (let j = 0; j <= 15; j++) {
            const r = 8 * Math.cos((j * Math.PI) / 30);
            m.tower(
              3230 + Math.sin(a) * r,
              y + 30 + j,
              -1079 + Math.cos(a) * r,
              0.65,
              0.55,
              1.4,
              stone,
              6,
            );
          }
        }
        m.tower(3230, y + 45, -1079, 1.2, 0.1, 4, stone);
        break;
      case 'national':
        columns(3804, -1655, y, 8, 13, 4.15, 1.31);
        for (const i of [-1, 1])
          columns(3804 + 3.74 * i + 5, -1655 + 14 * i - 1.4, y, 2, 13, 4, -0.26);
        break;
      case 'stewart':
        m.tower(3641, y - 1, -1632.5, 4, 3.5, 3, stone);
        for (let i = 0; i < 9; i++)
          m.tower(
            3641 + 2.5 * Math.sin(i * 0.698),
            y + 2,
            -1632.5 + 2.5 * Math.cos(i * 0.698),
            0.36,
            0.28,
            7.6,
            stone,
          );
        m.tower(3641, y + 9.6, -1632.5, 3.8, 2.5, 1.4, stone);
        dome(3641, -1632.5, y + 11, 2.5, stone);
        break;
      case 'nelson':
        m.tower(3756, y - 2, -1613, 4.5, 3.3, 30, dark, 16);
        m.tower(3756, y + 27, -1613, 4.4, 4.4, 1.8, stone, 16);
        m.tower(3756, y + 28, -1613, 2, 2, 4, dark);
        m.tower(3756, y + 32, -1613, 0.18, 0.12, 5, slate);
        dome(3756, -1613, y + 34, 0.8, slate);
        break;
      case 'holyrood':
        for (const [x, z] of [
          [4374, -1440],
          [4390, -1387],
          [4426, -1449],
          [4445, -1402],
        ] as const) {
          m.tower(x, top - 10, z, 5, 5, 10, stone, 16);
          m.tower(x, top, z, 5.7, 0.6, 7.5, slate, 16);
          for (const i of [-1, 1]) spire(x + i * 4, z - 2, top - 3, 10, 1.05);
        }
        break;
      case 'academy':
        columns(2893, -1364, y, 8, 10.6, 4, -0.245);
        columns(2907, -1297, y, 8, 10.6, 4, -0.245);
        break;
      case 'gallery':
        columns(2928, -1279, y, 6, 10, 4.5, -0.245);
        columns(2944, -1202, y, 6, 10, 4.5, -0.245);
        break;
      case 'mary':
        spire(1643, -1007, top - 6, 73, 6);
        for (const i of [-1, 1]) spire(1618 + i * 5, -997 + i * 10, top - 9, 48, 4.4);
        break;
      case 'hub':
        spire(2982, -1010, y + 12, 62, 5);
        break;
      case 'usher':
        dome(2346, -846, top - 2, 16, 0x65676d);
        break;
      case 'mcewan':
        dome(3305, -614, top - 3, 16, 0x627476);
        break;
      case 'college':
        dome(3497, -856, top + 1, 9);
        columns(3509, -859, y, 6, 16, 3.7, 1.32);
        break;
      case 'observatory':
        dome(3701, -1683, top, 4.6, slate);
        break;
      case 'castle':
      case 'gate': {
        const x = model === 'gate' ? 2674 : 2699,
          z = model === 'gate' ? -1020 : -935;
        const width = model === 'gate' ? 6 : 12;
        for (const side of [-1, 1]) {
          m.tower(x + side * width, top - 9, z, 2.5, 2.5, 10, 0x9f8c72);
          m.tower(x + side * width, top + 1, z, 2.8, 0.2, 4, slate);
        }
        for (let i = -width; i <= width; i += 2) m.box(x + i, top, z - 3, 1, 1.3, 1, stone);
        break;
      }
      case 'waverley':
        for (let i = -4; i <= 4; i++) {
          const x = 3370 + 3.3 * i,
            z = -1374 + 13 * i;
          m.box(x, top, z, 220, 0.55, 12, 0x9aafb0, -0.245);
          for (let j = -5; j <= 5; j++)
            m.box(x + 19.4 * j, top + 0.55, z - 4.85 * j, 0.36, 0.4, 12, slate, -0.245);
        }
        break;
      case 'parliament':
        for (let i = 0; i < 6; i++)
          m.tower(4216 + i * 10, top - 2, -1348 + i * 8, 11, 4, 4, i % 2 ? 0x878b86 : 0xb8b9ab, 8);
        break;
      case 'stadium':
        for (let i = 0; i < 48; i++) {
          const a = (i * Math.PI) / 24;
          m.box(61 + Math.cos(a) * 102, top, -321 + Math.sin(a) * 85, 22, 2, 15, 0xb0bbc1, a);
        }
        break;
      default:
        throw Error(model);
    }
    const { positions, attributes } = m.finish();
    writeFileSync(
      dir + model + '.mesh',
      gzipSync(Buffer.concat([Buffer.from(positions.buffer), Buffer.from(attributes.buffer)])),
    );
  }
}
