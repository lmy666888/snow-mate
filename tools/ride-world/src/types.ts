/** Metres around the middle of the clip: x to the east, z to the south, y up. */
export interface ClipData {
  seconds: number;
  /** Height above the sea at y = 0. */
  baseM: number;
  lat: number;
  lon: number;
  /** x, z, y, seconds from the start of the clip. The whole run. */
  track: [number, number, number, number][];
  /** Measured moments in the air. */
  air: [number, number][];
  others: [number, number][][];
  /** The demo's invented mountain, from the south-west corner. */
  hills: {
    west: number;
    south: number;
    cellM: number;
    size: number;
    heights: number[];
  };
}
export type Look = "sunset" | "dawn" | "night";
/** `app` repeats the camera the app has today, to compare pictures. */
export type Camera = "third" | "first" | "app";
export interface Engine {
  name: string;
  look(look: Look): void;
  camera(camera: Camera): void;
  /** Without motion there are no particles and the camera does not tilt. */
  calm(calm: boolean): void;
  draw(seconds: number): void;
  resize(): void;
  /** Waits until the graphics chip has finished. For measuring. */
  finish(): void;
  size(): { triangles: number; calls: number };
  dispose(): void;
}
