export interface TimingQuality {
  /** Least-squares rate from device timestamps against sequence numbers. */
  measuredHz: number | null;
  /** RMS deviation of timestamps from that fitted rate. */
  jitterRmsUs: number | null;
  /** Fitted sample period relative to nominal, per the device's own timestamps.
   * Positive means timestamps advance faster than sequence / nominal rate.
   * This is not an offset from UTC or from another node's clock. */
  clockDeviationPpm: number | null;
  /** Largest accepted interval error between consecutive received samples. */
  maxIntervalErrorUs: number;
}
/** One period absorbs per-sample jitter; the fraction covers clock-rate error
 * over long gaps. Errors are never accumulated across samples. */
const JITTER_PERIODS = 1;
const CLOCK_RATE_TOLERANCE = 0.05;
const MIN_SAMPLES = 10;

/** Compares each sample with the previous accepted one only. */
export class SampleClock {
  private n = 0;
  private sequence = 0;
  private timeUs = 0;
  private firstSequence = 0;
  private firstTimeUs = 0;
  private meanX = 0;
  private meanY = 0;
  private sxx = 0;
  private sxy = 0;
  private syy = 0;
  private maxError = 0;
  constructor(private nominalHz: number) {}
  private get periodUs() {
    return 1e6 / this.nominalHz;
  }
  private intervalError(sequence: number, timeUs: number) {
    return timeUs - this.timeUs - (sequence - this.sequence) * this.periodUs;
  }
  accepts(sequence: number, timeUs: number) {
    if (!this.n) return true;
    if (sequence <= this.sequence || timeUs <= this.timeUs) return false;
    const expected = (sequence - this.sequence) * this.periodUs;
    return (
      Math.abs(this.intervalError(sequence, timeUs)) <=
      JITTER_PERIODS * this.periodUs + CLOCK_RATE_TOLERANCE * expected
    );
  }
  add(sequence: number, timeUs: number) {
    if (this.n)
      this.maxError = Math.max(
        this.maxError,
        Math.abs(this.intervalError(sequence, timeUs)),
      );
    else {
      this.firstSequence = sequence;
      this.firstTimeUs = timeUs;
    }
    // Regress the deviation from nominal, which stays small, for precision.
    const x = sequence - this.firstSequence,
      y = timeUs - this.firstTimeUs - x * this.periodUs;
    this.n++;
    const dx = x - this.meanX,
      dy = y - this.meanY;
    this.meanX += dx / this.n;
    this.meanY += dy / this.n;
    this.sxx += dx * (x - this.meanX);
    this.sxy += dx * (y - this.meanY);
    this.syy += dy * (y - this.meanY);
    this.sequence = sequence;
    this.timeUs = timeUs;
  }
  quality(): TimingQuality {
    if (this.n < MIN_SAMPLES)
      return {
        measuredHz: null,
        jitterRmsUs: null,
        clockDeviationPpm: null,
        maxIntervalErrorUs: this.maxError,
      };
    const slope = this.sxy / this.sxx;
    return {
      measuredHz: 1e6 / (this.periodUs + slope),
      jitterRmsUs: Math.sqrt(
        Math.max(0, this.syy - slope * this.sxy) / (this.n - 2),
      ),
      clockDeviationPpm: (slope / this.periodUs) * 1e6,
      maxIntervalErrorUs: this.maxError,
    };
  }
}
