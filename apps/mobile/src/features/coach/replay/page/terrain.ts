import type { Terrain } from "../messages";
const M = 111_194.93;
/** Smooth height at a place, from the grid. Outside, the edge continues. */
export function heightOf(t: Terrain) {
  const k = Math.cos((t.lat * Math.PI) / 180),
    clamp = (i: number) => Math.min(t.size - 1, Math.max(0, i)),
    cell = (column: number, row: number) =>
      t.heights[clamp(row) * t.size + clamp(column)]!;
  const curve = (a: number, b: number, c: number, d: number, f: number) =>
    b +
    0.5 *
      f *
      (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  return (lon: number, lat: number) => {
    const x = clamp(((lon - t.lon) * M * k) / t.cellM),
      y = clamp(((lat - t.lat) * M) / t.cellM),
      i = Math.floor(x),
      j = Math.floor(y),
      row = (n: number) =>
        curve(
          cell(i - 1, n),
          cell(i, n),
          cell(i + 1, n),
          cell(i + 2, n),
          x - i,
        );
    return curve(row(j - 1), row(j), row(j + 1), row(j + 2), y - j);
  };
}
/** A 256-pixel elevation tile in the Terrarium encoding, drawn on the device. */
export async function tile(
  height: (lon: number, lat: number) => number,
  z: number,
  x: number,
  y: number,
): Promise<ArrayBuffer> {
  const size = 256,
    n = 2 ** z * size,
    image = new ImageData(size, size),
    lons = Array.from(
      { length: size },
      (_, i) => ((x * size + i + 0.5) / n) * 360 - 180,
    );
  for (let j = 0; j < size; j++) {
    const lat =
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y * size + j + 0.5)) / n))) *
        180) /
      Math.PI;
    for (let i = 0; i < size; i++) {
      const v = height(lons[i]!, lat) + 32_768,
        o = (j * size + i) * 4;
      image.data[o] = v >> 8;
      image.data[o + 1] = v & 255;
      image.data[o + 2] = (v % 1) * 256;
      image.data[o + 3] = 255;
    }
  }
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  canvas.getContext("2d")!.putImageData(image, 0, 0);
  const blob = await new Promise<Blob | null>((done) =>
    canvas.toBlob(done, "image/png"),
  );
  if (!blob) throw new Error("no tile");
  return blob.arrayBuffer();
}
