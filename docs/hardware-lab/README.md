# Snowmate Hardware Lab V0.1

2026-12-03. Working local **software simulation**, not a production release or validated wearable. Isolated at `apps/hardware-lab` on `feature/hardware-lab-v0.1`, based on M1.1 commit `b7fda49900cdcf16f6a0eac8844e67f49eb801ca`. No existing product route, mobile behavior, release version, main branch, tag or approval record is replaced. Synced with main at v1.1.0 on 2026-12-22. This lab does not release M1.2.

**Motion foundation update, 2026-12-22:** lab schema 0.2 uses integer microseconds, roll is tracked through balanced turns, device-clock error and jitter are tolerated, and an adapter targets `packages/sensor-protocol` 2.0.0.

**Bench prototype, M1.2:** `06 / Pod recording` imports `.SMB` files from the [bench pod](BENCH_GUIDE.md) and replays them at 1×, 4× or 16×. While a file is open the badge reads `REAL · UNVERIFIED` and the simulator controls and lab exports are disabled; use `pnpm motion-log export` for protocol data. Generated test files read `SYNTHETIC TEST FILE`. Angles use the sensor's own axes, and no edge is shown. See the [log format](MOTION_LOG_FORMAT.md).

**Ride annotation, M1.2:** `/lab/annotate` aligns a pod log with a phone video and labels it, entirely in the browser. See the [ride dataset](RIDE_DATASET.md) (Chinese).

## Run locally

Use the actual checkout `/Users/mingyi/Projects/snowmate` (the former Documents/ChatGPT path does not exist).

```sh
cd /Users/mingyi/Projects/snowmate
pnpm install --frozen-lockfile
pnpm lab
```

Open http://127.0.0.1:4174/lab/hardware in a WebGL-capable desktop browser. The server binds only to loopback. `PORT=4175 pnpm lab` selects another port. Build happens at server startup; restart after changing source. Nothing is publicly deployed. The prototype has a standalone origin and does not alter Expo navigation or social storage. Requires Node 24 and the repository's pnpm 11.24.0. Three.js is bundled locally; no runtime CDN, API key, paid service or cloud connection.

Connect virtual device → Start session → stay on Stationary about 2 s to calibrate angles → change scenario. Turn labels work without calibration; roll and edge do not. Stance and speed reference apply on Reset. Interrupt leaves the virtual sampling clock running; Reconnect reveals sequence gaps. Pause freezes simulation time. Reset applies rate/seed/disturbance configuration and discards the current memory recording. End session prevents further samples. Recording starts enabled; it records only packets accepted while enabled. Export before resetting or closing the tab. Limit: 60,000 recorded packets; reaching it ends the session. Simulated recordings are not persisted and cannot be imported.

Replay sends recorded packets through a fresh pipeline at their original relative timing, preserving gaps. Replay recording restarts from the beginning; Pause stops replay. JSON includes configuration, calibration status, recorded packets and scenario/connection events. CSV exports packet data only, with unit-bearing column names, simulated origin and optional GPS columns. Current simulator does not generate phone GPS. Exports may describe unfinished sessions via `ended:false`.

For a 16:9 demonstration click **Presentation mode**. Labels are English throughout. The eight-step guide is manually advanced so it does not silently start data acquisition or overwrite a recording. Drag the model to orbit; wheel zooms; use component buttons for explanations, Explode/Assemble, Rotate view and Reset view. Reduced-motion preference disables automatic rotation.

## Delivered status

| Area                                                              | Status                                                        |
| ----------------------------------------------------------------- | ------------------------------------------------------------- |
| Deterministic sensor, packet validation, rolling buffer, analysis | Implemented locally, simulated inputs                         |
| 3D enclosure, adjustable strap concept, exploded components       | Implemented visualization; all geometry unvalidated           |
| JSON/CSV export and timed recorded-packet replay                  | Implemented, memory-only                                      |
| Sampling rates / noise / drift / loss / interruption              | Implemented simulation                                        |
| XIAO nRF52840 Sense + ICM-45686 bench firmware                    | Compiles; not run on hardware                                 |
| Schematic, timing diagrams and simulated firmware runs            | Checked by software only; nothing built                       |
| Pod log parser, quality report, lab import                        | Implemented; tested with synthetic files only                 |
| Li-Po, BLE, charging, antenna                                     | Proposed hardware; not integrated                             |
| GPS / flash / pressure / EMG / cloud                              | Proposed or future; not implemented                           |
| Coaching, scientific accuracy, manufacturing readiness            | Not established                                               |

Open `/lab/simulation` for the schematic, timing diagrams and simulated firmware runs.

See [architecture and analysis](ARCHITECTURE.md), [hardware and BOM](HARDWARE_CONCEPT.md), [bench guide (Chinese)](BENCH_GUIDE.md), [proposed BLE contract](BLE_CONTRACT.md), [integration roadmap](ROADMAP.md), [verification](TEST_RESULTS.md), and [60-second script](DEMO_SCRIPT.md).
