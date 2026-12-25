import type { PhoneCheck, RecorderStatus, Sensor } from "./native";
export interface Finding {
  /** A "stop" makes a useful recording impossible. */
  level: "stop" | "warn";
  text: string;
  /** Only the settings of the phone can change it. */
  settings?: boolean;
}
const GB = 1e9;
/** What to say before the start. Permissions not asked yet are asked by Start. */
export function findings(p: PhoneCheck): Finding[] {
  if (!p.supported)
    return [
      {
        level: "stop",
        text: "Recording needs iOS 17 or later on this iPhone.",
      },
    ];
  const list: (Finding | false)[] = [
    !p.services && {
      level: "stop",
      text: "Location Services are off for the whole iPhone. Turn them on in Settings, Privacy & Security.",
    },
    p.location === "denied" && {
      level: "stop",
      text: "Snowmate may not use your location. Without it there is no track.",
      settings: true,
    },
    p.location === "granted" &&
      !p.precise && {
        level: "stop",
        text: "Precise Location is off. The track would be kilometres off.",
        settings: true,
      },
    p.freeBytes < 0.3 * GB && {
      level: "stop",
      text: "The iPhone is almost full. Free at least 1 GB before you record.",
    },
    p.freeBytes >= 0.3 * GB &&
      p.freeBytes < GB && {
        level: "warn",
        text: "Less than 1 GB is free. A full day needs about 0.1 GB, but iOS needs room too.",
      },
    p.motion === "denied" && {
      level: "warn",
      text: "Motion & Fitness is off. Air pressure is missing then, and lifts and descents get much less exact.",
      settings: true,
    },
    p.notifications === "denied" && {
      level: "warn",
      text: "Notifications are off. Snowmate cannot warn you when the recording stops by itself.",
      settings: true,
    },
    p.notifications === "unknown" && {
      level: "warn",
      text: "iOS did not say whether Snowmate may send notifications. It may not be able to warn you when the recording stops by itself.",
    },
    p.lowPower && {
      level: "warn",
      text: "Low Power Mode is on. iOS may deliver less data. Turn it off for the test.",
    },
    p.battery !== null &&
      p.battery < 0.5 && {
        level: "warn",
        text: "The battery is below 50%. It may not last the whole day.",
      },
    !(p.barometer && p.accelerometer && p.gyroscope) && {
      level: "warn",
      text: "This iPhone lacks a sensor. The recording will have less data.",
    },
  ];
  return list.filter((f): f is Finding => !!f);
}
/** After this many seconds without data something is wrong. */
export const SILENT_S: Record<Sensor, number> = {
  gps: 10,
  pressure: 10,
  acceleration: 3,
  rotation: 3,
};
export const SENSORS: { key: Sensor; label: string }[] = [
  { key: "gps", label: "GPS" },
  { key: "pressure", label: "Air pressure" },
  { key: "acceleration", label: "Acceleration" },
  { key: "rotation", label: "Rotation" },
];
/** Sensors start one after the other, so the first seconds prove nothing. */
export function silent(
  s: Extract<RecorderStatus, { recording: true }>,
  key: Sensor,
) {
  const age = s.agesS[key];
  return age === undefined
    ? s.nowMs - s.startedAtMs > 20_000
    : age > SILENT_S[key];
}
export const megabytes = (bytes: number, language: string) =>
  `${(bytes / 1e6).toLocaleString(language, { maximumFractionDigits: 1 })} MB`;
export const percent = (share: number | null) =>
  share === null ? "–" : `${Math.round(share * 100)}%`;
/** The time in the name of a recording, as the phone's clock showed it. */
export function startOf(id: string): Date | null {
  const m = id.match(/^ride-(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/);
  if (!m) return null;
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number);
  return new Date(y!, mo! - 1, d!, h!, mi!, s!);
}
