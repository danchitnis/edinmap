import shader from '../../shaders/cycling.wgsl?raw';
import mesh from './cyclist.json';
export const visual = { shader, mesh, contactShadow: true, cycling: true };
