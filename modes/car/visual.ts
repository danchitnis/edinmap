// The viewer owns GPU resources. The mode chooses the model, paint and animations.
import shader from './paint.wgsl?raw';
import mesh from './forth.json';
export const visual = { shader, mesh, contactShadow: true };
