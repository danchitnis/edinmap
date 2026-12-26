// The standalone renderer trial and checkouts without local bakes can omit this.
const inventory = import.meta.env.PUBLIC_BLENDER as string | undefined;
export const bakes = JSON.parse(inventory || '{}') as Record<string, string>;

export async function fetchBake(name: string, signal: AbortSignal) {
  const digest = name.slice(-68, -4);
  const integrity =
    'sha256-' + btoa(String.fromCharCode(...digest.match(/../g)!.map((x) => parseInt(x, 16))));
  const response = await fetch('/' + name, {
    integrity,
    signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
  });
  if (!response.ok || !response.body) throw Error('Unavailable Blender asset');
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
