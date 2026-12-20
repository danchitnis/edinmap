import { fromCustomClient } from 'geotiff';
import { RangeClient } from './source.ts';
import { atlas, imageryUrl, type Block, type PhotoResult } from './imagery.ts';

const scene = fromCustomClient(new RangeClient(imageryUrl), { allowFullFile: false }).then((file) =>
  file.getImage(),
);
async function read(block: Block) {
  const image = await scene;
  if (image.getWidth() !== 10980 || image.getHeight() !== 10980 || image.getSamplesPerPixel() !== 3)
    throw new Error('Unexpected Sentinel image');
  const x = atlas.left + block.x,
    y = atlas.top + block.y;
  const rgb = await image.readRasters({
    window: [x, y, x + block.width, y + block.height],
    interleave: true,
  });
  if (!(rgb instanceof Uint8Array)) throw new Error('Unexpected colour depth');
  const pixels = new Uint8ClampedArray(block.width * block.height * 4);
  for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
    pixels[j] = rgb[i]!;
    pixels[j + 1] = rgb[i + 1]!;
    pixels[j + 2] = rgb[i + 2]!;
    pixels[j + 3] = 255;
  }
  self.postMessage({ block, pixels } satisfies PhotoResult, { transfer: [pixels.buffer] });
}
self.onmessage = ({ data }: MessageEvent<Block>) => {
  void read(data).catch((error: unknown) =>
    self.postMessage({ block: data, error: String(error) } satisfies PhotoResult),
  );
};
