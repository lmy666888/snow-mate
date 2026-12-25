/** Lowers the quality when pictures come too slowly. It never goes back up:
 * a picture that changes all the time disturbs more than a simpler one. */
const ENOUGH_FPS = 50,
  WINDOW = 60;
export function paceKeeper(levels: number, change: (level: number) => void) {
  let level = 0,
    list: number[] = [];
  return {
    get level() {
      return level;
    },
    /** Milliseconds since the last picture. */
    frame(ms: number) {
      // A pause of the page says nothing about its speed.
      if (ms <= 0 || ms > 2000) return;
      list.push(ms);
      // Very slow devices should not have to wait for sixty pictures.
      const passed = list.reduce((a, b) => a + b, 0);
      if (list.length < WINDOW && passed < 2500) return;
      const sorted = [...list].sort((a, b) => a - b),
        middle = sorted[sorted.length >> 1]!,
        late = sorted[Math.floor(sorted.length * 0.9)]!,
        // Exactly 30 a second is a limit of the phone, for example in Low Power
        // Mode. Leaving things out would not make it faster.
        limited = middle > 32 && middle < 35 && late < 37;
      list = [];
      if (
        passed / sorted.length > 1000 / ENOUGH_FPS &&
        !limited &&
        level < levels - 1
      )
        change(++level);
    },
    /** After a jump or a flight the old times no longer count. */
    forget() {
      list = [];
    },
  };
}
