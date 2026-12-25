# Changelog

Milestones and SemVer are separate identifiers. A published tag is immutable.

## [Unreleased]

### Added

- The 3D replay is drawn with Three.js: a stylised mountain with shadows, mist and sky, a rider, flying snow from the measured turns, and a band whose colour and shape tell left from right. MapLibre is gone.
- A recorded ride replays in 3D on a mountain made from its own runs. It is marked as made up, says how much was measured, and is not for finding a way. Heights now join air pressure with a slow GPS correction.
- The light of a replay follows the time of the ride: morning and day, sunset or night. It can also be chosen.
- Slow devices leave out trees, flakes and shadows step by step. Without WebGL a flat replay plays instead.
- New riding colours for the day overview, a single run and the replay.
- M1.3 Social, on a local Supabase only: account mode next to demo mode, riding buddies and opt-in dating, chat after two likes, first-speaker choice, 24-hour in-app reminder, blocking, reports and safety tips. Ages are self-declared and not verified.
- Community on a local Supabase: For you, Nearby resorts and Following feeds, order by time, circles, pictures, simulated ride cards, comments, likes, saves, follows and share pictures without place, date or name.
- Moderation: every post and comment is checked before others see it, failures and pictures go to a person, with reports, appeals, notices, an append-only log and a local review console. The rules are simple and no accuracy is claimed.
- Data export and account deletion inside the app, including picture files and the sign-in. Content under review is kept for reviewers only, then cleared after a configurable period.
- A suspended email cannot start again, and one account can hide at most three items a day by reporting.
- Draft compliance documents in `docs/compliance`, all awaiting review by a lawyer.
- Recommendations with hard filters, two-sided rule scoring, reasons, 10% exploration and exposure limits. `ml/recommender` compares four baselines on synthetic riders; the numbers say nothing about real people.
- Animated swipe deck, match moment, list entrance, skeletons and tab transitions, all respecting reduced motion.
- M1.4 Ride Map, part 1, on generated data only: `packages/ride-track` turns phone GPS, pressure and motion into runs, lifts, distance, descent, moves and possible falls. Lost signal is marked, never filled in.
- Coach shows the whole day: a map colored by demo score, details of each run, a score curve, practice and small achievements that never reward speed or long days. One press makes a community ride card, and a picture leaves the map out unless asked.
- M1.4 Ride Map, part 2: fly from the day overview into a 3D replay with play, pause, scrubbing, four speeds, and third- or first-person view. A bundled MapLibre page draws an invented mountain without any network request. Without WebGL the flat map is shown.
- `packages/hud-frame`: a versioned frame for HUD displays, allowed for replay only. First-person replay shows a simulated HUD whose edge angle is an estimate from the track.
- Ride recording for the installed iPhone app: a local native module writes raw GPS, pressure, acceleration and rotation to an append-only file on the phone. A damaged or cut-off file stays readable, and gaps stay gaps. Compiled code and generated data only; nothing has been tested on a phone yet.
- A recorded day opens in the day overview and a flat replay, marked as a real recording and without the invented mountain. `pnpm phone` prepares a Release build for a free Apple account.
- Data curves below the self check: speed, altitude, acceleration and rotation on one time axis, with zoom. Peaks of a single sample stay visible, and gaps and bad GPS stay empty.
- The iPhone app asks for iOS 17.0 everywhere, and `pnpm phone` stops when the generated project disagrees. A recording whose beginning is damaged can be read, and `pnpm ride-file` runs again.
- Hardware Lab V0.1: standalone desktop simulation of a proposed motion pod with recording, replay and export.
- Lab roll and pitch relative to horizontal, with stationary calibration, `speed-aided` or `inertial-only` mode, and toe/heel edge from session stance.
- Measured sampling rate, jitter and clock deviation for sensor streams.
- Sensor protocol 2.0.0: multi-node sessions, each node with its own placement, sequence and clock. Lab data converts through an explicit adapter.

- M1.2 bench prototype: firmware for XIAO nRF52840 Sense and ICM-45686 that logs 200 Hz raw samples to microSD. It compiles but has not run on hardware.
- `tools/motion-log`: parses and checks pod logs, reports quality and exports `real_unverified` protocol sessions.
- Hardware Lab imports pod logs, labelled `REAL · UNVERIFIED`.
- Ride dataset format 1.0.0 with anonymous codes, 14 actions and a consent gate for training export.
- Ride annotation page: aligns a pod log with a video from knocks on the board, with keyboard labelling, undo and local saving.
- Recordings, videos and ride labels are ignored by git and rejected by the security scan, as are documents, archives and photos outside the image folders. An optional pre-push hook runs the scan.
- `ml/`: offline evaluation of two baselines on riders they were not trained on. Tested on synthetic data only.
- Chinese collection guide with a consent template, filming, safety, labelling standards and daily checks.
- Chinese bench guide with wiring, checks and an empty measurement checklist.
- Bench prototype schematic in KiCad, checked against the firmware's pins, with timing diagrams, a power estimate and an on-snow concept sketch. Nothing has been built.
- Firmware simulation in Renode with IMU and card models, fault injection and power cuts. Its logs are always marked synthetic.
- Hardware Lab Simulation page, and published part sizes in the 3D model.

### Changed

- Rider profiles are readable only after a recommendation or a match, and `record_swipe` needs a recommendation.
- Demo cards no longer show a distance.
- Planned hardware is now XIAO nRF52840 Sense and ICM-45686 instead of ESP32-S3 and BMI270.
- Lab schema 0.2 uses integer `timestampUs`. Lab 0.1 exports are not accepted.
- `MotionSession` replaces its single-device fields with `nodes` and adds `stance`.
- New `motion_sessions` rows default to protocol 2.0.0.

### Fixed

- Ending a recording could freeze the app while iOS did not answer about notifications. The recording itself was already saved. Seen in the simulator only.
- The recorder no longer sets its alarm on the queue that writes data, where an unanswered call would have stopped the writing. The check before a recording and the start give up waiting for an answer about notifications after a few seconds.
- Roll stayed at 0° during balanced carving, and steep carves were labelled irregular.
- Small device-clock errors and jitter caused most samples to be rejected.
- Clients could not store their own `real_unverified` motion sessions. `real_verified` and origin changes remain denied.
- CI and `test:db` apply every migration in filename order; `test:db` no longer needs `rg` or a preset locale.

All motion results are simulated. No bench measurement or on-snow accuracy is established.

## [1.1.0] — M1.1 Demo Release Candidate · owner accepted 2026-11-23

Merged to main and tagged v1.1.0 on 2026-12-22 (`ccac39e`). No GitHub Release or production deployment.

- Add persistent en/zh localization, independent manual country/city/discovery-region, distance/unit/currency preferences and locale-aware formatting.
- Add seven-step local identity flow with adult/photo eligibility; real authentication remains future scope.
- Add six-photo local management, primary/reorder/delete/reload, redesigned cover/profile/gallery and settings build metadata.
- Add 40 deterministic fictional adult profiles with initials placeholders and functional region/skill/stance/interest/history/block filters.
- Add local persisted pass/like/undo, seeded reciprocal demo matching, match list/chat and block exclusion; no one-sided real match claim.
- Prepare motion/session/features/report/calibration provenance contracts without an engine.
- Establish CI, branch protection, PR standards and release/version governance.
- Owner accepted the functional demo stage; on 2026-12-22 the owner set required approvals to 0 and authorized the merge without independent GitHub review. No production approval, physical iPhone test, real authentication or backend integration.
- Target app version is 1.1.0 and Settings explicitly labels it Demo Release Candidate. No merge/tag is claimed until remotely confirmed.

## [1.0.0] — 2026-11-23 · M1.0 UI Foundation Prototype

- Preserve the runnable Expo / React Native UI foundation with five tabs, 31 product routes and one component state gallery.
- Pink/plum design system and bundled Allura script wordmark following owner feedback.
- Fictional discovery, trip, pricing, motion, community and profile previews; ephemeral interactions only.
- Essential PostgreSQL schema with 11 RLS-protected tables and a server-controlled mutual-like RPC, not connected to mobile.
- Shared types, sensor protocol contract, architecture documentation, 19 browser review screenshots and reproducible checks.
- Limitations: no production backend, real AI coaching, live ticket prices, BLE, native iOS build or physical iPhone verification.
