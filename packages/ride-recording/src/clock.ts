import type { Clock } from "./format";
/** The same moments on the phone's clocks, once a second. */
interface Mark extends Clock {
  sessionUs: number;
}
/** Two notes of a clock that differ by less than this did not jump. */
const JUMP_US = 5_000;
/** After a restart the continuous clock is trusted if the wall clock agrees. */
const SAME_BOOT_US = 60e6;
/**
 * Puts every time on one session clock that starts at 0 and never stops.
 *
 * - Core Location stamps fixes with the wall clock, which the network may move.
 * - Core Motion counts seconds of uptime, which stand still while the phone sleeps.
 * - The session follows the continuous clock, which does neither.
 */
export function sessionClock() {
  let base: number | null = null,
    previous: Mark | null = null,
    current: Mark | null = null,
    restarted = false;
  const convert = (key: "wallUs" | "uptimeUs", value: number): number => {
    if (!current) return NaN;
    const now = value - current[key] + current.sessionUs;
    if (!previous) return now;
    const then = value - previous[key] + previous.sessionUs;
    if (Math.abs(now - then) < JUMP_US) return now;
    // The clock jumped between the two notes. The nearer one is right.
    return value - previous[key] < current[key] - value ? then : now;
  };
  return {
    /** The app was started again. Uptime from before no longer applies. */
    restart: () => {
      restarted = true;
    },
    /** `leadUs`: how long the recording already ran before the first note. */
    mark(clock: Clock, leadUs = 0): number {
      const last = current;
      if (base === null) base = clock.continuousUs - leadUs;
      else if (restarted && last) {
        const wall = clock.wallUs - last.wallUs,
          passed = clock.continuousUs - last.continuousUs;
        // After a reboot the continuous clock starts again from zero.
        if (passed < 0 || Math.abs(passed - wall) > SAME_BOOT_US)
          base = clock.continuousUs - last.sessionUs - Math.max(1e6, wall);
      }
      previous = restarted ? null : last;
      restarted = false;
      current = { ...clock, sessionUs: clock.continuousUs - base };
      return current.sessionUs;
    },
    fromWall: (us: number) => convert("wallUs", us),
    fromUptime: (us: number) => convert("uptimeUs", us),
  };
}
