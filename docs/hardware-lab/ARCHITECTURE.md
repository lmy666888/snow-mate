# Architecture and baseline analysis

## Implemented boundary

```mermaid
flowchart LR
  S[Seeded virtual IMU] --> T[TelemetryPacket v0.2]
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

Source of truth: `apps/hardware-lab/src/engine.ts`. Contracts include SensorProvider, SimulatedSensorProvider, DeviceConnection, TelemetryPacket, SensorCalibration, MotionSession, MotionAnalysisResult and FutureBleAdapter. The lab schema is intentionally namespaced `snowmate.lab/0.2`; it does not mutate the existing product sensor protocol. `packages/sensor-protocol` is the only cross-package standard. `src/protocol-adapter.ts` converts lab packets and sessions to it; both sides use integer microseconds and SI units, so nothing is rescaled. The adapter refuses to turn real measurements into simulated lab packets. Lab 0.1 exports (milliseconds) are not accepted.

`main.ts` owns UI/session scheduling. `model.ts` contains Three.js conceptual geometry and orbit controls. The dashboard reads pipeline state; it does not use prewritten performance figures. Provider scenario labels are not passed into the classifier. No server processing, BLE, auth or cloud storage. The Node server builds and serves static assets locally only.

## Simulation

Seeded 32-bit LCG (`1664525*x + 1013904223`, mod 2^32). Equal seed/configuration and equal scenario/connection command schedule produce equal packets. Session ID is caller supplied. At 25/50/100 Hz sample `n` has sequence `n` and `timestampUs = n*1000000/hz`. Acceleration is m/s² **including gravity** (9.80665); angular velocity is rad/s. Sensor frame +X forward, +Y left, +Z up, right-handed. This is a mounting assumption, not a calibrated board transform.

Carving scenarios follow a balanced turn at 10 m/s: `tan(phi) = -v*yawRate/g`, gyro `[phiDot, yawRate*sin(phi), yawRate*cos(phi)]`, and specific force normal to the base. A left turn has positive yaw rate and negative roll (left edge down). Edge angle changes smoothly, about 30–34° when held. Speed changes are instantaneous and add no longitudinal acceleration. Packets carry this speed only when **Speed reference** is set to simulated speed.

Six scenarios synthesize gravity, lateral tilt, yaw, braking acceleration or periodic irregular movement. Noise is uniform ± configured amplitude on accelerometer axes, scaled to 0.05 of that amplitude on gyro axes; gyro drift increases linearly in rad/s². These simplified disturbances do not model real ICM-45686 noise, temperature, vibration spectra or RF behavior. Battery decreases according to a simple time function, not an electrical model. Disconnection advances sequence and sensor time without transmission. Random loss is seeded. Pause advances neither time nor random state.

Browser scheduling uses requestAnimationFrame, an accumulator and an elapsed-frame cap of 250 ms. Rates describe virtual sensor time, not certified wall-clock acquisition. Background tabs may slow simulation rather than generate enormous catch-up bursts. There is no real-time or hardware timing guarantee.

## Validation and quality

Reject unknown schema/origin, missing identifiers, invalid sequence/time, nonfinite/non-3D vectors, invalid battery, speed or optional GPS. Accept only the active session/device. Reject duplicate or backward sequence or timestamps.

Timing compares each sample with the previous accepted one, never with an absolute schedule. The interval may differ from `sequence difference / nominal rate` by one sample period plus 5% of the expected interval; larger errors are rejected. Clock-rate error therefore does not accumulate. A permanent step in a device clock larger than this tolerance keeps being rejected and needs a new session.

Quality output (`Pipeline.timing`): measured rate, RMS jitter around a least-squares rate, clock deviation in ppm and the largest accepted interval error. Clock deviation compares device timestamps with the nominal sampling rate. It cannot tell a clock error from a sampling-rate error and says nothing about UTC or other nodes. Gap count is sequence discontinuity, including leading lost samples; a sample rejected for timing also counts as missing once a later sample arrives. Trailing drops are unknown until another packet arrives. No interpolation or invented samples.

## Attitude and classification

`src/attitude.ts` tracks the body-frame up vector `u`:

1. **Calibration.** About 2 s of still data gives gyro bias and initial gravity. Motion, excess noise or speed above 2 m/s rejects the window, shows a prompt and retries. Until it succeeds, roll, pitch and edge are null.
2. **Propagation.** `du/dt = -omega × u`, integrated as an exact rotation and normalized each step.
3. **Speed-aided correction.** `[ax, ay - gz*v, az + gy*v]` removes centripetal acceleration and pulls `u` with an 8 s time constant. Speed older than 1.5 s is not used.
4. **Inertial-only correction.** Acceleration is used only when its magnitude is within 0.3 m/s² of gravity and rotation is below 0.05 rad/s.
5. **Gaps** longer than 0.25 s invalidate attitude and require another still period.

`rollFromHorizontalDeg = atan2(u.y, u.z)` and `pitchFromHorizontalDeg` are relative to **horizontal, not the snow surface**. `attitudeMode` states `speed-aided` or `inertial-only`. Positive roll lowers the right edge: toe side for Regular, heel side for Goofy, from the session's stance. Below 5° the edge is `flat`.

Rule order over the last 0.5 s: irregular when in-plane (X/Y) acceleration variance >1 (m/s²)² and RMS rotation >0.75 rad/s; braking when mean ax <−1.5 m/s²; turn when mean rotation about vertical exceeds 0.3 rad/s, direction from its sign (about sensor Z before calibration); stationary when RMS rotation <0.06 rad/s, abs(mean ax)<0.1 m/s² and mean-square gravity error <0.015; otherwise straight/low motion. Turn counts are label entries, not validated ski turns. Thresholds are synthetic demonstration choices.

### Simulation results

100 Hz, 60 s of linked turns, 4 s period, 10 m/s, gyro bias 0.005 rad/s, gyro noise 0.005 rad/s, acceleration noise 0.1 m/s². Worst of 10 seeds. **These are simulation results, not on-snow accuracy.** The test data and the correction assume the same ideal carve.

| Peak edge angle | Speed-aided, +1 m/s error: RMSE / max | Inertial-only: RMSE / max |
| --------------- | ------------------------------------- | ------------------------- |
| 20°             | 0.31° / 0.56°                         | 1.27° / 2.23°             |
| 30°             | 0.32° / 0.65°                         | 1.17° / 2.18°             |
| 45°             | 0.40° / 0.80°                         | 0.99° / 2.03°             |
| 60°             | 0.47° / 0.91°                         | 0.77° / 1.74°             |

## Limits

Roll is relative to horizontal; slope angle is not removed. The correction assumes travel along the nose, so skidding and sideslip add error, and it does not compensate braking or forward acceleration. Inertial-only roll drifts between low-motion periods. Calibration cannot distinguish standing still from smooth constant-velocity gliding, and gyro bias that changes after calibration is not tracked. The sensor is assumed rigidly fixed to the board; a boot- or leg-mounted pod does not measure board roll without further modelling. Yaw lacks a heading reference and drifts. Single-node placement cannot infer full-body motion, edge angle, force, posture correctness or coaching quality. Calibration metadata says unvalidated; only the stationary gyro bias and gravity estimate are applied. No ML model or accuracy claim. Initial gaps in partial recordings and unrecorded intervals remain visible; replay is a replay of recorded packets, not regeneration of missing data. A reset replaces the session; closing/reloading loses memory data. Exported JSON marks synthetic origin and unvalidated calibration. Mechanical fit, weatherproofing, cold battery behavior and human safety remain untested.
