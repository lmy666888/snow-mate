# M1.2 schematic and firmware simulation verification — 2026-12-23

Branch `feature/m1.2-hardware-sim`. **SIMULATED FIRMWARE RUN. No physical hardware was used**, and no item of the [bench checklist](BENCH_GUIDE.md) was filled in. Details and limits: [firmware simulation](../../firmware/motion-pod/sim/README.md).

| Check | Result |
| --- | --- |
| Unmodified firmware with the stock bootloader in Renode | Boots to idle |
| Real build before and after adding the simulation option, before the FIFO fix | Byte-identical |
| Schematic against firmware pins, wiring guide and simulated board | All 9 nets match; KiCad ERC has no errors or warnings |
| 10 minutes and 2 hours of recording | No lost, wrong or mistimed sample |
| Card stalls of 0.5, 1 and 2 s; 3 rejected writes; IMU clock 1% off | No lost, wrong or mistimed sample |
| Card stall of 5 s | Recording stops; samples up to then are correct |
| 36 bad frames | 36 reported missing |
| 20 random power cuts, plus one inside each of 229 writes | Every log readable; at most 0.554 s lost |
| Slow card, FIFO of 496 frames (inferred) | 1,066 samples lost, 1,066 reported. Before the threshold fix only 4 were |
| Real board, sensor, card, power and signals | Untested |

# M1.2 evaluation pipeline verification — 2026-12-22

Branch `feature/m1.2-ml-eval`. **Synthetic data only. No score here describes real riding.**

| Check | Result |
| --- | --- |
| Python log parser against the TypeScript parser, all 5 fixtures | Identical fields and byte-identical arrays, including CRC error, lost samples and wrap |
| Windows across lost samples | None |
| Riders in both training and test data, 2 to 40 riders | None |
| Goofy ride and its Regular mirror image | Same features |
| Whole pipeline on generated rides, run twice | Completed; identical report and model |
| Real rides, real annotators, mounting direction | Untested |

# M1.2 ride dataset verification — 2026-12-22

Branch `feature/m1.2-ride-dataset`. **Synthetic data only.** No real board, knock, rider or phone video was used.

| Check | Result |
| --- | --- |
| Alignment with 2 s offset and ±1% drift, 600 generated runs, 30 fps | Largest error 26.6 ms; one frame is 33.3 ms |
| Knock detection on generated riding, single impacts, two or four knocks | No false candidates; both real groups found in every run |
| Annotation page in Chromium with a generated clip | Alignment, keyboard, undo, reload, import and export passed |
| Consent | Export refused when missing or withdrawn, in the library and the page |
| Training export with weak alignment | Refused for one end only, a single mark at either end, residual over one frame (video) or 10 ms (node) |
| Labels after an alignment change | Marked for review, never moved; undo restores them; export refused until each is confirmed |
| Private data scan | Real logs, videos, labels, documents, archives and photos rejected, also renamed, in history and under non-ASCII names |
| Pre-push hook | Stops a push to a local test remote |
| Real knocks, iPhone video, Safari | Untested |

# M1.2 bench prototype verification — 2026-12-22

Branch `feature/m1.2-sensor-node`. **No physical hardware was used.** Every hardware measurement in the [bench guide](BENCH_GUIDE.md) is untested.

| Check | Result |
| --- | --- |
| Firmware build, `pio run` | Passed; RAM 42%, flash 11% |
| Host tests of log format, clock, calibration and queue | Passed, with undefined-behavior checks |
| Host tests of FIFO timing: 1–200 bad frames, full FIFO with bad frames, restart at the end of a batch | Exact loss count and zero time error; clocks up to 1% apart |
| Parser: normal, truncated, CRC error, lost samples, timestamp wrap | 10 tests passed on fixtures from the firmware encoder |
| Lab import, unit and UI | Origin label, gap handling and bad files covered; synthetic input only |
| Two-hour-sized generated log (28 MB, 1.44 million samples) | Parsed and reported in about 0.3 s on the development Mac |
| Bias drift, gravity, 90° turn, two-hour loss, power cut | Untested |

The IMU reading, SD writing and task scheduling in `src/main.cpp` are compiled but have no automated test.

# Motion foundation verification — 2026-12-22

Branch `fix/motion-engine-foundation`. Simulation and local PostgreSQL only; no physical sensor or remote Supabase was used.

| Check                               | Before                                        | After                                                     |
| ----------------------------------- | --------------------------------------------- | --------------------------------------------------------- |
| Steady ideal carve at 20/30/45/60°  | Roll 0° at every angle; 45° and 60° irregular | Within 1°; labelled left or right turn                    |
| 60 s linked turns, 60° peak         | RMSE 42.4°, max 60.0° (no noise)              | Speed-aided 0.47° / 0.91°; inertial-only 0.77° / 1.74°    |
| 0.1% clock error, 6000 samples      | 5749 rejected                                 | 0 rejected                                                |
| 1% clock error, 6000 samples        | 5974 rejected                                 | 0 rejected                                                |
| ±4 ms jitter at 100 Hz, 300 samples | 123 rejected (one seed)                       | 0 rejected in 10 seeds                                    |
| Client insert of `real_unverified`  | Denied                                        | Allowed for the owner; `real_verified` and updates denied |

Unit tests: 28 lab tests. Database: 41 policy assertions. Full accuracy table and limits: [architecture](ARCHITECTURE.md).

# Verification — 2026-12-03

Local execution in `/Users/mingyi/Projects/snowmate`, branch `feature/hardware-lab-v0.1`. These are local results, not hosted GitHub CI or physical device evidence.

| Check                                                              | Result                                                                            |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile`                                   | Passed; lockfile consistent                                                       |
| `pnpm lab:typecheck`                                               | Passed, TypeScript strict                                                         |
| `pnpm lab:test`                                                    | 10 tests passed                                                                   |
| `pnpm lab:build`                                                   | Passed; locally bundled Three.js and static assets                                |
| `PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/browsers" pnpm lab:test:ui` | 2 tests passed in Chromium; final run 6.4 s                                       |
| Existing product `pnpm test`                                       | 12 tests passed                                                                   |
| Existing product `pnpm typecheck` and `pnpm lint`                  | Passed                                                                            |
| Existing product `pnpm build`                                      | Web export passed                                                                 |
| `pnpm version:check`                                               | Passed; product VERSION remains 1.1.0                                             |
| `node scripts/security-scan.mjs`                                   | Passed bounded current/history signature scan; not a comprehensive security audit |
| `git diff --check`                                                 | Passed                                                                            |

Core coverage: deterministic equal-seed streams; seed differences; 25/50/100 Hz timestamps; malformed packet/schema/vector/GPS/range rejection; session/device/sequence/time/cadence validation; pause/resume/end lifecycle; exact sequence conservation with loss; interruption/recovery missing packets; 5-second buffer bound; gravity and zero gyro features; all six baseline scenario classifications; recorded JSON/CSV; identical replay analysis for a fully recorded session.

UI coverage: WebGL renderer exists and no page JavaScript errors; exploded assembly and component inspection; connect/start; left/right scenarios reflected in actual analysis; turn entries; interruption/reconnection reflected in gap counts; pause freezes clock; resume/end; JSON download parsed and checked against simulated origin; CSV download; timed replay completion; English presentation step navigation; persistent SIMULATED DATA indicator; presentation fits 1600×900 without scrolling; all sampling rates and seed reset; no desktop horizontal overflow.

During visual review, the first presentation layout exceeded the 900 px viewport. It was corrected to a compact three-column layout and the viewport-fit assertion now passes. Replay was corrected to preserve original timestamp intervals and packet gaps rather than compressing them. Final screenshots are captured by the passing UI test: [dashboard](dashboard.png), [presentation](presentation.png). These show browser simulation, not iPhone or manufactured hardware.

CI `verify` now includes lab typecheck, unit tests, build and UI tests alongside existing checks. This does not assert that a remote run occurred. No main merge, release tag or protection change was made. Database and iOS/native checks were not rerun for this isolated browser addition; physical sensors, BLE, RF, mechanical fit, charging, GPS fusion, clinical/sport accuracy, cold weather, native iPhone and cloud/backend integration remain untested or unimplemented.
