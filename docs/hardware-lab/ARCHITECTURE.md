# Architecture and baseline analysis

## Implemented boundary

```mermaid
flowchart LR
  S[Seeded virtual IMU] --> T[TelemetryPacket v0.1]
  T --> V[Schema and sequence validation]
  V --> B[5 second bounded buffer]
  B --> F[0.5 second feature window]
  F --> R[Transparent threshold rules]
  R --> D[Dashboard at 10 Hz]
  V --> M[Memory recording, 60000 packets max]
  M --> E[JSON and CSV exports]
  M --> P[Timed replay]
  P --> V
  H[Proposed physical BLE adapter] -. future .-> V
```

Source of truth: `apps/hardware-lab/src/engine.ts`. Contracts include SensorProvider, SimulatedSensorProvider, DeviceConnection, TelemetryPacket, SensorCalibration, MotionSession, MotionAnalysisResult and FutureBleAdapter. The lab schema is intentionally namespaced `snowmate.lab/0.1`; it does not mutate the existing product sensor protocol. Integration will require an explicit adapter and schema review. Existing product protocol uses microseconds, while this lab uses milliseconds; never cast between them without conversion.

`main.ts` owns UI/session scheduling. `model.ts` contains Three.js conceptual geometry and orbit controls. The dashboard reads pipeline state; it does not use prewritten performance figures. Provider scenario labels are not passed into the classifier. No server processing, BLE, auth or cloud storage. The Node server builds and serves static assets locally only.

## Simulation

Seeded 32-bit LCG (`1664525*x + 1013904223`, mod 2^32). Equal seed/configuration and equal scenario/connection command schedule produce equal packets. Session ID is caller supplied. At 25/50/100 Hz sample `n` has sequence `n` and timestamp `n*1000/hz` ms. Acceleration is m/s² **including gravity** (9.80665); angular velocity is rad/s. Sensor frame +X forward, +Y left, +Z up, right-handed. This is a mounting assumption, not a calibrated board transform.

Six scenarios synthesize gravity, lateral tilt, yaw, braking acceleration or periodic irregular movement. Noise is uniform ± configured amplitude on accelerometer axes, scaled to 0.05 of that amplitude on gyro axes; gyro drift increases linearly in rad/s². These simplified disturbances do not model real BMI270 noise, temperature, vibration spectra or RF behavior. Battery decreases according to a simple time function, not an electrical model. Disconnection advances sequence and sensor time without transmission. Random loss is seeded. Pause advances neither time nor random state.

Browser scheduling uses requestAnimationFrame, an accumulator and an elapsed-frame cap of 250 ms. Rates describe virtual sensor time, not certified wall-clock acquisition. Background tabs may slow simulation rather than generate enormous catch-up bursts. There is no real-time or hardware timing guarantee.

## Validation and quality

Reject unknown schema/origin, missing identifiers, invalid sequence/time, nonfinite/non-3D vectors, invalid battery or optional GPS. Accept only the active session/device; reject duplicate/backward sequence or timestamps and cadence inconsistent with sequence/rate (tolerance 0.25 sample period). Gap count is sequence discontinuity, including leading lost samples; trailing drops are unknown until another packet arrives. UI interruption and random loss share this count; no causal diagnosis is inferred. No interpolation, invented samples or scientific accuracy percentages.

Five seconds of accepted packets are retained for charting (bounded by Hz × 5). The last 0.5 seconds supplies rolling axis means and squared deviation of acceleration magnitude from gravity. Magnitudes use Euclidean norm. Roll = atan2(mean ay, mean az); pitch = atan2(-mean ax, hypot(mean ay, mean az)). Illustrative yaw integrates gyro Z; a gap integrates at most two sample periods rather than filling unknown motion. Angles are sensor-relative and uncalibrated.

Rule order: irregular when magnitude deviation mean-square >1.6 (m/s²)² and instantaneous angular magnitude >0.75 rad/s; braking when mean ax <−1.5 m/s²; turn when abs(mean gz)>0.3 rad/s and abs(mean ay)>1 m/s², direction from gz sign; stationary when angular magnitude <0.06 rad/s, abs(mean ax)<0.1 m/s² and magnitude deviation mean-square <0.015; otherwise straight/low motion. Turn counts track entries into left/right classifications, not ski turns validated against ground truth. Thresholds are synthetic demonstration choices and may chatter under noise. Session summary exposes elapsed sensor time, accepted/missing/rejected counts and turn entries.

## Limits

Tilt is corrupted by dynamic acceleration; yaw lacks a heading reference and drifts. Single-node placement cannot infer full-body motion, edge angle, force, posture correctness or coaching quality. Calibration metadata says unvalidated, with no applied field calibration. No ML model or accuracy claim. Initial gaps in partial recordings and unrecorded intervals remain visible; replay is a replay of recorded packets, not regeneration of missing data. A reset replaces the session; closing/reloading loses memory data. Exported JSON marks synthetic origin and unvalidated calibration. Mechanical fit, weatherproofing, cold battery behavior and human safety remain untested.
