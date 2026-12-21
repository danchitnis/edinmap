import { Box3, Frustum, Matrix4, type PerspectiveCamera } from 'three';

// Metres to full fog. Near geometry stays available for walking in any direction.
export const visibility = { value: 500 };
export const fogShader = `
uniform float visibility;
vec3 walkFog(vec3 colour, float distanceM) {
  return mix(colour, vec3(.75,.81,.84), smoothstep(.15*visibility,visibility,distanceM));
}
`;

// Test the whole survey height envelope so a summit or a roof can appear at
// the edge of a pitched view. Both terrain and buildings use the same cutoff.
export function walkingView(camera: PerspectiveCamera) {
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  const box = new Box3();
  const { x, z } = camera.position;
  return (left: number, top: number, size: number, margin = 0) => {
    const dx = Math.max(left - x, x - left - size, 0);
    const dz = Math.max(top - z, z - top - size, 0);
    if (Math.hypot(dx, dz) >= visibility.value + margin) return false;
    box.min.set(left - margin, -50, top - margin);
    box.max.set(left + size + margin, 450, top + size + margin);
    return frustum.intersectsBox(box);
  };
}
