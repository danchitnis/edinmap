import { MathUtils, Texture, Vector4 } from 'three';

// Native ETRS89 / LAEA Europe (EPSG:3035), relative to an even-metre origin
// so a float32 shader can address the same 2 m pixels as a WMS request.
// Quadratic expansion of the streets' OSGB36 transform about the survey centre.
// Local u increases east and v increases south. Keep CPU and GPU coefficients shared.
const east = 3498384,
  north = 3724424;
const offset = [0.056776, -0.51379] as const;
const dx = [0.984422668, 0.165793342] as const;
const dz = [-0.170807387, 0.987658766] as const;
const xx = [3.04051e-9, 4.23364e-9] as const;
const xz = [-1.79566e-9, -4.00091e-9] as const;
const zz = [7.05632e-9, 2.43621e-9] as const;

export function mosaicPoint(x: number, z: number) {
  const at = (i: 0 | 1) =>
    offset[i] + x * (dx[i] + x * xx[i] + z * xz[i]) + z * (dz[i] + z * zz[i]);
  return [at(0), at(1)] as const;
}

type View = { u: number; v: number; pixels: number };
export function mosaicView(u: number, v: number, distance: number, current?: View): View {
  // One pixel spans two metres, so the pixel count is also the half-width in metres.
  const pixels = distance < 460 ? 512 : distance < 1150 ? 1024 : 2048;
  if (
    current &&
    current.pixels >= pixels &&
    Math.max(Math.abs(current.u - u), Math.abs(current.v - v)) < current.pixels - pixels * 0.64
  )
    return current;
  const snap = (n: number) => (Math.round((n * 2) / pixels) * pixels) / 2;
  return { u: snap(u), v: snap(v), pixels };
}

export function mosaicUrl({ u, v, pixels }: View) {
  const x = east + u,
    y = north - v;
  // WMS 1.1.1 uses easting/northing order here. 1.3.0 changes the axis convention.
  return (
    'https://image.discomap.eea.europa.eu/arcgis/services/GioLand/VHR_2021_LAEA/ImageServer/WMSServer' +
    '?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=0&STYLES=&FORMAT=image/jpeg&SRS=EPSG:3035' +
    '&WIDTH=' +
    pixels +
    '&HEIGHT=' +
    pixels +
    '&BBOX=' +
    [x - pixels, y - pixels, x + pixels, y + pixels].join(',')
  );
}

const mosaic = { value: null as Texture<ImageBitmap> | null };
const mosaicArea = { value: new Vector4(0, 0, 1, 0) };
export const mosaicUniforms = { mosaic, mosaicArea };
export const mosaicShader = `
uniform sampler2D mosaic;
uniform vec4 mosaicArea;
vec4 detailAt(vec2 p) {
  if(mosaicArea.w <= 0.) return vec4(0.);
  vec2 m=vec2(${offset.join(',')}) + p.x*(vec2(${dx.join(',')}) + p.x*vec2(${xx.join(',')}) + p.y*vec2(${xz.join(',')})) +
         p.y*(vec2(${dz.join(',')}) + p.y*vec2(${zz.join(',')}));
  vec2 uv=(m-mosaicArea.xy)/mosaicArea.z+.5;
  vec2 edge=min(uv,1.-uv);
  float weight=mosaicArea.w*smoothstep(0.,.075,min(edge.x,edge.y));
  vec3 rgb=texture2D(mosaic,uv).rgb;
  // Reject black margins / no-data and leave uncertain pixels to the local model.
  return vec4(rgb,weight*smoothstep(.015,.075,max(rgb.r,max(rgb.g,rgb.b))));
}
float greenery(vec3 c) {
  float excess=(2.*c.g-c.r-c.b)/max(.25,c.r+2.*c.g+c.b);
  return smoothstep(.035,.13,excess)*smoothstep(.08,.22,c.g);
}
`;

export function createMosaic(refresh: () => void) {
  const credit = document.querySelector<HTMLElement>('#vhr-credit')!;
  const notice = document.querySelector<HTMLElement>('#vhr-notice')!;
  let current: View | undefined;
  let pending: { view: View; controller: AbortController } | undefined;
  let failed = false;
  notice.onclick = () => {
    failed = false;
    refresh();
  };

  async function load(view: View, controller: AbortController) {
    try {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      const response = await fetch(mosaicUrl(view), {
        signal,
        cache: 'no-store',
        credentials: 'omit',
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/jpeg'))
        throw Error('Invalid WMS map response');
      const image = await createImageBitmap(await response.blob());
      if (
        controller.signal.aborted ||
        image.width !== view.pixels ||
        image.height !== view.pixels
      ) {
        image.close();
        if (controller.signal.aborted) return;
        throw Error('Unexpected WMS image size');
      }
      const next = new Texture(image);
      next.flipY = false;
      next.needsUpdate = true;
      mosaic.value?.dispose();
      mosaic.value?.image.close();
      mosaic.value = next;
      current = view;
    } catch (error) {
      if (controller.signal.aborted) return;
      failed = true;
      console.warn('2 m imagery unavailable', error);
    } finally {
      if (pending?.controller === controller) {
        pending = undefined;
        refresh();
      }
    }
  }

  return (x: number, z: number, distance: number, enabled: boolean, moving: boolean) => {
    const weight = enabled ? 1 - MathUtils.smoothstep(distance, 3200, 4300) : 0;
    const [u, v] = mosaicPoint(x, z);
    const wanted = mosaicView(u, v, distance, current);
    if (
      pending &&
      (!weight ||
        wanted === current ||
        Math.max(Math.abs(pending.view.u - u), Math.abs(pending.view.v - v)) >
          pending.view.pixels * 0.8)
    ) {
      pending.controller.abort();
      pending = undefined;
    }
    if (weight && wanted !== current && !moving && !failed && !pending) {
      const controller = new AbortController();
      pending = { view: wanted, controller };
      void load(wanted, controller);
    }
    const active =
      current &&
      weight &&
      Math.max(Math.abs(current.u - u), Math.abs(current.v - v)) < current.pixels + distance;
    if (current)
      mosaicArea.value.set(current.u, current.v, current.pixels * 2, active ? weight : 0);
    credit.hidden = !active;
    notice.hidden = !weight || !failed || wanted === current;
  };
}
