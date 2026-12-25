import { requireOptionalNativeModule } from "expo";
/** Facts about the phone before a recording. */
export interface PhoneCheck {
  /** False before iOS 17, and then nothing else is known. */
  supported: boolean;
  simulator: boolean;
  /** Location services of the whole phone. */
  services: boolean;
  location: Access;
  precise: boolean;
  motion: Access;
  /** Unknown when iOS did not answer in time. */
  notifications: Access | "unknown";
  lowPower: boolean;
  freeBytes: number;
  /** 0 to 1. */
  battery: number | null;
  barometer: boolean;
  accelerometer: boolean;
  gyroscope: boolean;
}
export type Access = "undetermined" | "granted" | "denied";
export type Sensor = "gps" | "pressure" | "acceleration" | "rotation";
export type RecorderStatus =
  | { recording: false }
  | {
      recording: true;
      id: string;
      startedAtMs: number;
      /** When this status was taken. */
      nowMs: number;
      bytes: number;
      /** Seconds since each sensor was last heard. Missing before the first time. */
      agesS: Partial<Record<Sensor, number>>;
      accuracyM: number | null;
      battery: number | null;
      problem: "disk" | "location" | null;
    };
export interface RecordingFile {
  id: string;
  uri: string;
  bytes: number;
}
interface RideRecorder {
  check(): Promise<PhoneCheck>;
  askPermissions(): Promise<PhoneCheck>;
  start(alertTitle: string, alertBody: string): Promise<string>;
  stop(): Promise<void>;
  status(): Promise<RecorderStatus>;
  list(): Promise<RecordingFile[]>;
  remove(id: string): Promise<void>;
  openSettings(): Promise<void>;
}
/** Null in the browser, in Expo Go and on Android: only the installed iPhone app has it. */
export const recorder =
  requireOptionalNativeModule<RideRecorder>("RideRecorder");
