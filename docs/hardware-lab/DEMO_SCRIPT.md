# 60-second English technical demonstration

Preparation: run `pnpm lab`, open `/lab/hardware` on a 16:9 desktop, Reset, select Stationary, recording enabled, enter Presentation mode. Advance guide manually. No hardware pairing or cloud setup required.

| Time    | Action                                            | Narration                                                                                                                                                              |
| ------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0–8 s   | Drag the pod view                                 | “This is Snowmate Motion Pod V0.1, a software simulation of a proposed boot-mounted wearable. The enclosure is preliminary, not manufacturing CAD.”                    |
| 8–15 s  | Explode components; click MCU, IMU, Battery       | “The concept contains an XIAO nRF52840 Sense, ICM-45686, battery, antenna and charging interface. Bench firmware exists, but none of this hardware has been built or validated.”                                |
| 15–20 s | Connect virtual device                            | “This connects a virtual provider. There is no physical Bluetooth connection.”                                                                                         |
| 20–30 s | Start; stay on Stationary at least 2 s            | “Seeded sensor samples flow through versioned packets, validation, a bounded buffer, feature extraction and transparent rules. Every metric comes from these samples.” |
| 30–40 s | Select Left carving turn, then Right carving turn | “Changing the motion scenario changes the actual time series. Roll is relative to horizontal, and toe or heel edge follows the stance.”                                |
| 40–48 s | Interrupt, wait one second, Reconnect             | “Sequence checks reveal missing packets after recovery. These angles and turn detections are illustrative, not validated skiing feedback.”                             |
| 48–54 s | End session; Export JSON or CSV; Replay           | “We can record, export and replay the accepted simulated packets through the same processing pipeline.”                                                                |
| 54–60 s | Point to proposed hardware boundary               | “A future physical BLE adapter will target this typed boundary after schema and clock review. Bench tests, calibration and on-snow validation come next.”              |

If WebGL is unavailable, the app explicitly reports it; use a WebGL-capable browser to demonstrate the 3D requirement. If the browser tab is backgrounded, simulation can slow; virtual sampling is not a real-time hardware timing guarantee. Do not call this a production release, a manufactured pod, real BLE telemetry or a validated AI coach.
