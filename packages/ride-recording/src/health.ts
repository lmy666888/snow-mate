export interface Span {
  startUs: number;
  endUs: number;
}
/** How one kind of data really arrived. */
export interface Stream {
  samples: number;
  /** Samples a second while they came in. Null with fewer than two. */
  hz: number | null;
  /** The longest time without a sample, in seconds. */
  longestS: number;
  /** All times without a sample added up, in seconds. */
  lostS: number;
  gaps: Span[];
}
/** The totals count every gap; only the list is cut. */
const LISTED = 500;
/** Counts samples without keeping them. `limitUs` is how long a pause is normal. */
export function streamHealth(limitUs: number) {
  let samples = 0,
    last = 0,
    longest = 0,
    lost = 0;
  const gaps: Span[] = [];
  const pause = (to: number) => {
    const length = to - last;
    longest = Math.max(longest, length);
    if (length <= limitUs) return;
    lost += length;
    if (gaps.length < LISTED) gaps.push({ startUs: last, endUs: to });
  };
  return {
    add(us: number) {
      pause(us);
      last = us;
      samples++;
    },
    /** Silence at the end counts too, for example a sensor that died at noon. */
    finish(endUs: number): Stream {
      if (endUs > last) pause(endUs);
      const heard = (Math.max(endUs, last) - lost) / 1e6;
      return {
        samples,
        hz: samples > 1 && heard > 0 ? samples / heard : null,
        longestS: longest / 1e6,
        lostS: lost / 1e6,
        gaps,
      };
    },
  };
}
