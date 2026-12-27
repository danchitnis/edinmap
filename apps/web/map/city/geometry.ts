import {
  BufferAttribute,
  BufferGeometry,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  Material,
} from 'three';
import type { Buffers } from '../../../../shared/geometry.ts';

const material = new Material();

export function mesh({ positions, attributes, ranges }: Buffers & { ranges?: Float32Array }) {
  const g = new BufferGeometry();
  g.userData.ranges = ranges;
  g.setAttribute('position', new BufferAttribute(positions, 3));
  const data = new InterleavedBuffer(attributes, 5);
  g.setAttribute('params', new InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('facade', new InterleavedBufferAttribute(data, 2, 3));
  const obj = new Mesh(g, material);
  obj.frustumCulled = false;
  return obj;
}

export function skylineMesh(vertices: Int16Array, x: number, z: number, walls: boolean) {
  const g = new BufferGeometry();
  const data = new InterleavedBuffer(vertices, walls ? 7 : 4);
  g.setAttribute('position', new InterleavedBufferAttribute(data, 3, 0));
  g.setAttribute('packedColour', new InterleavedBufferAttribute(data, 1, 3));
  if (walls) g.setAttribute('wall', new InterleavedBufferAttribute(data, 3, 4));
  const obj = new Mesh(g, material);
  obj.position.set(x, 0, z);
  obj.scale.setScalar(0.1);
  return obj;
}
