// Runs in its own thread with a memory limit, so a hostile file cannot stop the service.
import { parentPort, workerData } from "node:worker_threads";
import jpeg from "jpeg-js";
const { bytes, orientation, maxSide } = workerData;
const source = jpeg.decode(bytes, {
  useTArray: true,
  formatAsRGBA: true,
  maxResolutionInMP: 40,
  maxMemoryUsageInMB: 400,
});
const { width: w, height: h } = source;
const pixels = new Uint32Array(
  source.data.buffer,
  source.data.byteOffset,
  w * h,
);
const turned = orientation >= 5;
const fullW = turned ? h : w,
  fullH = turned ? w : h;
const scale = Math.max(1, Math.max(fullW, fullH) / maxSide);
const outW = Math.max(1, Math.round(fullW / scale)),
  outH = Math.max(1, Math.round(fullH / scale));
// The place in the stored picture of a point in the upright picture.
const at = (x, y) => {
  switch (orientation) {
    case 2:
      return [w - 1 - x, y];
    case 3:
      return [w - 1 - x, h - 1 - y];
    case 4:
      return [x, h - 1 - y];
    case 5:
      return [y, x];
    case 6:
      return [y, h - 1 - x];
    case 7:
      return [w - 1 - y, h - 1 - x];
    case 8:
      return [w - 1 - y, x];
    default:
      return [x, y];
  }
};
const out = new Uint8Array(outW * outH * 4);
for (let y = 0; y < outH; y++)
  for (let x = 0; x < outW; x++) {
    // Average of the covered block, for a smooth reduction.
    const x0 = Math.floor((x * fullW) / outW),
      x1 = Math.max(x0 + 1, Math.floor(((x + 1) * fullW) / outW));
    const y0 = Math.floor((y * fullH) / outH),
      y1 = Math.max(y0 + 1, Math.floor(((y + 1) * fullH) / outH));
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let v = y0; v < y1; v++)
      for (let u = x0; u < x1; u++) {
        const [sx, sy] = at(u, v),
          p = pixels[sy * w + sx];
        r += p & 255;
        g += (p >> 8) & 255;
        b += (p >> 16) & 255;
        n++;
      }
    const i = (y * outW + x) * 4;
    out[i] = r / n;
    out[i + 1] = g / n;
    out[i + 2] = b / n;
    out[i + 3] = 255;
  }
const encoded = jpeg.encode({ data: out, width: outW, height: outH }, 82);
parentPort.postMessage({
  bytes: new Uint8Array(encoded.data),
  width: outW,
  height: outH,
});
