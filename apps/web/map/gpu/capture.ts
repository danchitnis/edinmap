// Copy the resolved frame before the browser presents the canvas. In
// particular, a synchronous canvas read on Safari can return a blank image
// when the GPU still has a queue of expensive frames.
export async function readFrame(device: GPUDevice, texture: GPUTexture) {
  const { width, height, format } = texture;
  const stride = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({
    size: stride * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  });
  try {
    const encoder = device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: stride }, [width, height]);
    device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const pixels = new Uint8Array(buffer.getMappedRange());
    const image = new ImageData(width, height);
    for (let y = 0; y < height; y++) {
      const offset = y * stride;
      image.data.set(pixels.subarray(offset, offset + 4 * width), y * 4 * width);
    }
    if (format === 'bgra8unorm') {
      const rgba = image.data;
      for (let i = 0; i < rgba.length; i += 4) {
        const red = rgba[i]!;
        rgba[i] = rgba[i + 2]!;
        rgba[i + 2] = red;
      }
    }
    return image;
  } finally {
    buffer.destroy();
  }
}
