import type { MotionWindow, PhoneMotion } from "./types";
const WINDOW_US = 200_000;
const size = (v: { x: number; y: number; z: number }) =>
  Math.hypot(v.x, v.y, v.z);
/** Reduces phone motion to windows, one sample at a time. */
export function motionReducer() {
  const windows: MotionWindow[] = [];
  let down: { x: number; y: number; z: number } | null = null,
    last = 0,
    slot = -1,
    n = 0,
    sum = 0,
    square = 0,
    peak = 0,
    yaw = 0,
    spin = 0;
  const flush = () => {
    if (n)
      windows.push({
        timestampUs: slot * WINDOW_US + WINDOW_US / 2,
        meanMps2: sum / n,
        peakMps2: peak,
        shakeMps2: Math.sqrt(Math.max(0, square / n - (sum / n) ** 2)),
        yawRadps: yaw / n,
        spinRadps: spin / n,
      });
    n = sum = square = peak = yaw = spin = 0;
  };
  return {
    add({ timestampUs, acceleration: a, angularVelocity: w }: PhoneMotion) {
      const g = size(a);
      if (!Number.isFinite(g + size(w)) || (down && timestampUs <= last))
        return;
      // The slow part of the acceleration points up, whatever the phone's angle.
      const k = down
        ? 1 - Math.exp(-Math.min(1e6, timestampUs - last) / 3e6)
        : 1;
      const d: { x: number; y: number; z: number } = down ?? a;
      down = {
        x: d.x + k * (a.x - d.x),
        y: d.y + k * (a.y - d.y),
        z: d.z + k * (a.z - d.z),
      };
      last = timestampUs;
      const s = Math.floor(timestampUs / WINDOW_US);
      if (s !== slot) {
        flush();
        slot = s;
      }
      n++;
      sum += g;
      square += g * g;
      peak = Math.max(peak, g);
      spin += size(w);
      yaw += (w.x * down.x + w.y * down.y + w.z * down.z) / (size(down) || 1);
    },
    finish() {
      flush();
      return windows;
    },
  };
}
