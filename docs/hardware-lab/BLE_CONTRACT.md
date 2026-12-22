# Proposed BLE protocol contract — unimplemented

The M1.2 bench firmware logs to microSD and has no BLE. No BLE adapter, GATT service, pairing or physical connection exists in V0.1. The browser connects only to a virtual provider. `FutureBleAdapter` is a typed integration boundary, not a functioning transport. UUIDs, security policy and wire encoding remain subject to firmware/iOS review and should not be treated as assigned production identifiers.

## Canonical telemetry v0.2

| Field                | Type / unit                               | Semantics                                                  |
| -------------------- | ----------------------------------------- | ---------------------------------------------------------- |
| schema               | `snowmate.lab/0.2`                        | Lab canonical schema                                       |
| origin               | `simulated`                               | Required; real inputs require a reviewed successor schema  |
| deviceId, sessionId  | nonempty strings                          | Stable pod identity / acquisition session identity         |
| sequence             | nonnegative safe integer                  | Sample index, increases even across dropped transmissions  |
| timestampUs          | nonnegative safe integer µs               | Monotonic relative acquisition timestamp, not receipt time |
| accelerationMps2     | [x,y,z], m/s²                             | Specific force including gravity, sensor frame             |
| angularVelocityRadps | [x,y,z], rad/s                            | Right-handed angular velocity                              |
| batteryPercent       | 0–100                                     | Here modeled, future measured with documented estimation   |
| connection           | connected                                 | Packet capture state; disconnect events travel separately  |
| speed (optional)     | simulated source, forward m/s             | Speed along the board nose; enables speed-aided roll       |
| gps (optional)       | phone source, lat/lon degrees, accuracy m | Phone-side only; no virtual GPS currently generated        |

Frame: +X forward, +Y left, +Z up. A future placement transform must explicitly map IMU axes into this convention. Raw IMU LSB or degrees/second cannot enter the pipeline as SI values without conversion. GPS needs its own acquisition timestamp and clock alignment in a successor schema before fusion; this optional preview field alone is insufficient for fusion.

## Future transport design

Proposed characteristics: read-only capabilities (firmware/schema/rates/axes/ranges), acknowledged control (start/stop/session/clock sync), notification telemetry, battery/status and calibration metadata. Device link state should use separate connection events, not counterfeit data packets. Sequence continuity and session identifiers must survive batched notifications. Never confuse Bluetooth notification count with sample count.

Canonical JSON is currently only a local representation. Do not send it as if it fits the default ATT payload. Before firmware integration select a versioned binary frame or explicitly length-delimited fragments; negotiate MTU; define little-endian encodings, sample batching, message length, fragment index/count, reassembly timeout, maximum bounded frame size and corruption rejection. None is implemented. Full sample device timestamps must be preserved; define wrap and reboot/session behavior. Benchmark achievable 100 Hz throughput instead of promising it.

Handshake must reject unsupported firmware/schema/rates. Physical origin must never be relabeled `simulated`. A physical adapter should emit `packages/sensor-protocol` samples with session origin `real_unverified`; the lab adapter refuses them. Review clock sync/offset/drift and validation cadence tolerance against real clocks; validation now tolerates clock-rate error and jitter in device timestamps, but BLE receipt time must still not be used as the sample time. Reconnect must identify the same/new session, report gaps and never fill unknown samples silently. Authentication, encryption, iOS entitlements, background execution and permissions remain future work. Tests must include golden binary vectors, corrupt/partial frames, saturation, fragmentation, reordering, duplicates, clock resets and disconnects.

## Multiple nodes

Protocol 2.0.0 sessions contain one or more nodes with placement `board`, `front_boot`, `waist` or `goggle`. Each node has its own sequence, monotonic clock, calibration and quality. Samples from different nodes may arrive interleaved and must not be compared by sequence or raw timestamp; map each through its node clock first. `validateNodeStreams` checks each stream separately. Clock synchronization between nodes is not implemented, and the lab simulates one board node.
