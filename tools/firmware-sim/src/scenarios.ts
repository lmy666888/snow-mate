/** Times in seconds after power-up. The button is pressed at 2 s, and the
 * recording starts about 2 s later, after the still calibration. */
export type Action = [
  at: number,
  /** stall: seconds; latency: ms per write; others: how many. */
  action: "stall" | "latency" | "failwrites" | "corrupt" | "disconnect",
  value: number,
];
export interface Scenario {
  title: string;
  /** Length of the run before the stop button. */
  seconds: number;
  actions?: Action[];
  imuClockErrorPercent?: number;
  /** Overrides the FIFO depth that follows from the register value. */
  fifoFrames?: number;
  /** Random moments at which to rebuild the card as after a power cut. */
  powerCuts?: number;
  /** Record the SPI bus from, to (seconds) in bus.txt. */
  bus?: [number, number];
  /** What the result has to be. */
  expect?: Partial<Expected>;
  /** A firmware problem this scenario shows. Listed with the results; the
   * expectation then describes today's behaviour, not the wanted one. */
  knownIssue?: string;
  /** Runs in CI. The others are started by hand. */
  ci?: boolean;
}
export const START_S = 2;
export interface Expected {
  endState: string;
  stopReason: string | null;
  reportedMissing: number | null;
  missingInLog: number;
  /** Must be more than zero when true, zero when false. */
  wrongSamples: boolean;
  dropsAtImu: boolean;
}
export const complete: Expected = {
  endState: "idle",
  stopReason: "button",
  reportedMissing: 0,
  missingInLog: 0,
  wrongSamples: false,
  dropsAtImu: false,
};
const slowCard: Action[] = [
  [8, "latency", 550],
  [38, "latency", 1],
];

export const scenarios: Record<string, Scenario> = {
  short: { title: "Normal, 1 minute", seconds: 60, bus: [10, 14], ci: true },
  normal: { title: "Normal, 10 minutes", seconds: 600 },
  "stall-0.5": {
    title: "Card stalls 0.5 s",
    seconds: 40,
    actions: [[20, "stall", 0.5]],
    ci: true,
  },
  "stall-1": {
    title: "Card stalls 1 s",
    seconds: 40,
    actions: [[20, "stall", 1]],
    bus: [19.8, 21.6],
    ci: true,
  },
  "stall-2": {
    title: "Card stalls 2 s",
    seconds: 40,
    actions: [[20, "stall", 2]],
    ci: true,
  },
  "stall-5": {
    title: "Card stalls 5 s",
    seconds: 40,
    actions: [[20, "stall", 5]],
    // The second press starts a new recording, which ends the first run's log
    // without an end block.
    expect: {
      endState: "calibrating",
      stopReason: null,
      reportedMissing: null,
      dropsAtImu: true,
    },
    knownIssue:
      "The firmware gives up after five write attempts: it survives a 2.0 s stall but not 2.1 s, although its queue could hold about 20 s.",
    ci: true,
  },
  "write-errors": {
    title: "3 rejected writes",
    seconds: 40,
    actions: [[20, "failwrites", 3]],
    ci: true,
  },
  "slow-card": {
    title: "Slow card, 550 ms per write for 30 s",
    seconds: 60,
    actions: slowCard,
    expect: { reportedMissing: null, wrongSamples: true, dropsAtImu: true },
    knownIssue:
      "With a 496-frame FIFO the firmware never reaches its 'full' threshold of 500. Lost samples are under-counted, and every later sample has a wrong number and time.",
    ci: true,
  },
  "slow-card-512": {
    title: "Slow card, if the FIFO held 512 frames",
    seconds: 60,
    actions: slowCard,
    fifoFrames: 512,
    expect: { reportedMissing: null, dropsAtImu: true },
    ci: true,
  },
  "bad-frames": {
    title: "Bad frames: 1, 5 and 30 in a row",
    seconds: 40,
    actions: [
      [15, "corrupt", 1],
      [20, "corrupt", 5],
      [25, "corrupt", 30],
    ],
    expect: { reportedMissing: 36, missingInLog: 36 },
    ci: true,
  },
  "imu-lost": {
    title: "IMU stops answering",
    seconds: 40,
    actions: [[20, "disconnect", 0]],
    expect: { endState: "imu_fault", stopReason: "imu_failure" },
    ci: true,
  },
  "clock-fast": {
    title: "IMU clock 1% fast",
    seconds: 120,
    imuClockErrorPercent: 1,
    ci: true,
  },
  "clock-slow": {
    title: "IMU clock 1% slow",
    seconds: 120,
    imuClockErrorPercent: -1,
  },
  "power-cuts": {
    title: "20 random power cuts",
    seconds: 120,
    powerCuts: 20,
    ci: true,
  },
  "two-hours": { title: "2 hours", seconds: 7200 },
};
