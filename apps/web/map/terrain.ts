import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Mesh,
  RedFormat,
  Material,
} from 'three';
import { gridIndices } from './terrainDetail.ts';
import { gradePatch, type Grades } from '#city/grades.ts';
export * from './terrainState.ts';
import { bounds, rasterWindow, type Raster } from '#city/grid.ts';

// Shared unit grid. Duplicate each edge downwards to seal different levels of detail.
function grid(segments: number) {
  const positions: number[] = [];
  const indices = gridIndices(segments);
  const n = segments + 1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      positions.push(i / segments, 0, j / segments);
    }
  }
  for (const edge of [
    (i: number) => i,
    (i: number) => i * n + segments,
    (i: number) => n * n - 1 - i,
    (i: number) => (segments - i) * n,
  ]) {
    for (let i = 0; i < n; i++) {
      const a = edge(i);
      const b = positions.length / 3;
      positions.push((a % n) / segments, -1, Math.floor(a / n) / segments);
      if (i) indices.push(edge(i - 1), a, b, edge(i - 1), b, b - 1);
    }
  }
  const mesh = new BufferGeometry();
  mesh.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  mesh.setIndex(indices);
  return mesh;
}

const full = grid(312);
const preview = grid(156);
const distant = grid(78);
const horizon = grid(39);

// Many tiles share a grid. Height resources and their survey windows belong
// to the individual tile, independent of the selected grid resolution.
export class TerrainPatch extends Material {
  // Set only for true-scale ground. The raised survey also samples the
  // underlying terrain and cannot use these bounds.
  maxHeight = Infinity;
  readonly heights: { value: DataTexture };
  readonly ground: { value: DataTexture };
  readonly window: Float32Array;
  constructor(
    heights: { value: DataTexture },
    ground: { value: DataTexture },
    window: Float32Array,
  ) {
    super();
    this.heights = heights;
    this.ground = ground;
    this.window = window;
  }
}
export function surface({ patch, samples }: Raster) {
  const { x, z, size } = bounds(patch);
  const { left, right, top, bottom, u, v, span } = rasterWindow(patch);
  const texture = new DataTexture(samples, right - left, bottom - top, RedFormat, FloatType);
  texture.needsUpdate = true;
  const ground = { value: texture };
  const heights = { value: texture };
  let corrected: DataTexture | undefined;
  let revision = 0;
  let display = samples;
  const material = new TerrainPatch(
    heights,
    ground,
    new Float32Array([x, z, size, span, u, v, Number(patch.layer === 'dsm'), 0]),
  );
  const mesh = new Mesh(full, material);
  mesh.frustumCulled = false; // the scheduler culls in world space before drawing
  mesh.visible = false;
  let low = Infinity,
    high = -Infinity;
  for (const h of samples) {
    if (h < -9000) continue;
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  let ceiling = high;
  return {
    mesh,
    texture,
    ground,
    samples,
    low,
    high,
    get display() {
      return display;
    },
    setGrades(grades: { cells: Grades; revision: number }) {
      if (revision === grades.revision || patch.layer !== 'dtm') return;
      revision = grades.revision;
      corrected?.dispose();
      display = gradePatch({ patch, samples }, grades.cells);
      ceiling = high;
      if (display !== samples) for (const h of display) ceiling = Math.max(ceiling, h);
      corrected =
        display === samples
          ? undefined
          : new DataTexture(display, right - left, bottom - top, RedFormat, FloatType);
      if (corrected) corrected.needsUpdate = true;
      heights.value = corrected ?? texture;
    },
    setDetail(segments: number, cull = false) {
      material.maxHeight = cull && segments >= 156 ? Math.max(0, ceiling) : Infinity;
      mesh.geometry =
        segments === 312 ? full : segments === 156 ? preview : segments === 78 ? distant : horizon;
    },
    dispose() {
      mesh.removeFromParent();
      material.dispose();
      corrected?.dispose();
      texture.dispose();
    },
  };
}
