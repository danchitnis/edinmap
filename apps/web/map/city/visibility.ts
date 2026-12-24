import {
  Box3,
  Frustum,
  Matrix4,
  ShaderMaterial,
  type ShaderMaterialParameters,
  type PerspectiveCamera,
} from 'three';

// Metres to full fog. Near geometry stays available for walking in any direction.
export const visibility = { value: 500 };
export const fogTint = { value: [0.75, 0.81, 0.84] };
// Use a separate shader variant while composing a photograph. Writing depth
// in the fragment shader can prevent early depth rejection on the normal map.
export const phoneView = { value: false };
export function viewMaterial(options: ShaderMaterialParameters) {
  const mat = new ShaderMaterial(options);
  mat.uniforms.fogTint = fogTint;
  mat.onBeforeRender = () => {
    if (!!mat.defines.PHONE_VIEW === phoneView.value) return;
    if (phoneView.value) mat.defines.PHONE_VIEW = 1;
    else delete mat.defines.PHONE_VIEW;
    mat.needsUpdate = true;
  };
  return mat;
}

// Keep centimetre-scale details (e.g. projecting window frames) distinct
// several kilometres away. All surfaces share the same log depth mapping.
// Fragment W is reciprocal eye depth. The phone far plane is at most 10.5 km.
export const phoneDepth = `
#ifdef PHONE_VIEW
  gl_FragDepth=log2(1.+1./gl_FragCoord.w)/14.;
#endif
`;

export const fogShader = `
uniform float visibility;
uniform vec3 fogTint;
vec3 walkFog(vec3 colour, float distanceM) {
  return mix(colour,fogTint, smoothstep(.15*visibility,visibility,distanceM));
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
