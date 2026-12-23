import type { ParsedLog } from "@snowmate/motion-log";
import {
  alignmentId,
  RIDE_DATASET_VERSION,
  RIDE_SCHEMA,
  validateRide,
  type Ride,
  type RideAction,
} from "@snowmate/ride-dataset";

/** A draft for a newly opened recording. Unknown facts stay null. */
export function newRide(log: ParsedLog, logFile: string): Ride {
  const { header } = log;
  if (log.count < 2) throw new Error("The recording has no samples");
  return {
    schema: RIDE_SCHEMA,
    version: RIDE_DATASET_VERSION,
    id: `${header.deviceId}-${header.sessionId}`,
    origin: header.origin,
    rider: { id: null, level: null },
    stance: null,
    conditions: { snow: null, slope: null },
    equipment: { board: null, boardLengthCm: null, boots: null },
    consent: { status: "not_recorded", recordedOn: null, formVersion: null },
    nodes: [
      {
        deviceId: header.deviceId,
        logSessionId: header.sessionId,
        logFile,
        placement: header.placement,
        nominalHz: header.nominalHz,
        startUs: log.timestampUs[0],
        endUs: log.timestampUs[log.count - 1],
        sync: [],
      },
    ],
    video: null,
    labels: [],
  };
}
/** Labels are times on one recording's clock, so they fit no other one. */
export function belongsTo(ride: Ride, log: ParsedLog): boolean {
  const [node] = ride.nodes;
  return (
    node.deviceId === log.header.deviceId &&
    node.logSessionId === log.header.sessionId &&
    node.startUs === log.timestampUs[0] &&
    node.endUs === log.timestampUs[log.count - 1] &&
    ride.origin === log.header.origin
  );
}
/** Holds one ride. Every change is checked first and can be undone. */
export class RideEditor {
  private past: Ride[] = [];
  private future: Ride[] = [];
  constructor(
    public ride: Ride,
    private readonly changed: () => void = () => {},
  ) {}
  get canUndo() {
    return this.past.length > 0;
  }
  get canRedo() {
    return this.future.length > 0;
  }
  /** Returns the problems; the ride is unchanged when there are any. */
  change(edit: (draft: Ride) => void): string[] {
    const draft = structuredClone(this.ride);
    edit(draft);
    return this.replace(draft);
  }
  replace(next: Ride): string[] {
    const errors = validateRide(next);
    if (errors.length) return errors;
    if (JSON.stringify(next) === JSON.stringify(this.ride)) return [];
    this.past.push(this.ride);
    if (this.past.length > 200) this.past.shift();
    this.future = [];
    this.ride = next;
    this.changed();
    return [];
  }
  undo() {
    const previous = this.past.pop();
    if (!previous) return;
    this.future.push(this.ride);
    this.ride = previous;
    this.changed();
  }
  redo() {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.ride);
    this.ride = next;
    this.changed();
  }
  addLabel(label: {
    startUs: number;
    endUs: number;
    action: RideAction;
    annotator: string;
  }): { id: string; errors: string[] } {
    const id = `L${
      1 +
      this.ride.labels.reduce(
        (max, l) => Math.max(max, Number(/^L(\d+)$/.exec(l.id)?.[1] ?? 0)),
        0,
      )
    }`;
    const errors = this.change((r) => {
      r.labels.push({
        id,
        ...label,
        alignment: alignmentId(r),
        quality: null,
        note: "",
      });
      r.labels.sort((a, b) => a.startUs - b.startUs);
    });
    return { id, errors };
  }
  /** Records that a person checked this label against the current alignment. */
  confirmLabel(id: string): string[] {
    const current = alignmentId(this.ride);
    if (this.ride.video && !current) return ["The video is not aligned"];
    return this.change((r) => {
      for (const l of r.labels) if (l.id === id) l.alignment = current;
    });
  }
}
