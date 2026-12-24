import {
  LabSession,
  Pipeline,
  scenarios,
  exportCSV,
  exportJSON,
  type Config,
  type Scenario,
  type Stance,
} from "./engine";
import {
  parseLog,
  qualityReport,
  type ParsedLog,
  type QualityReport,
} from "@snowmate/motion-log";
import { mountModel } from "./model";
import { toRecordedPacket } from "./protocol-adapter";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const button = (id: string, fn: () => void) =>
  el(id).addEventListener("click", fn);
const text = (id: string, value: string) => {
  el(id).textContent = value;
};
const status = (message: string) => text("status", message);
let config: Config = { hz: 50, seed: 42, noise: 0.05, drift: 0, loss: 0 };
let lab = new LabSession(config, `sim-${Date.now()}`);
lab.recording = true;
let playback: Pipeline | null = null,
  replayIndex = 0,
  replaying = false,
  connected = false;
/** A pod log replaces the simulation on screen until it is closed. */
let imported: { log: ParsedLog; report: QualityReport } | null = null;
let accumulator = 0,
  lastTime = performance.now(),
  lastPaint = 0,
  replayTimeUs = 0;
const scenarioSelect = el<HTMLSelectElement>("scenario");
scenarios.forEach((s) => scenarioSelect.add(new Option(s, s)));
scenarioSelect.addEventListener("change", () => {
  lab.scenario(scenarioSelect.value as Scenario);
  status(`Scenario: ${scenarioSelect.value}. Analysis uses telemetry only.`);
});
let model: ReturnType<typeof mountModel> | undefined;
try {
  model = mountModel(el("scene"));
  el("scene").dataset.ready = "true";
} catch (error) {
  el("scene").textContent =
    "3D renderer unavailable. Enable WebGL to inspect the conceptual geometry.";
  console.error(error);
}
let exploded = false;
button("explode", () => {
  exploded = !exploded;
  model?.explode(exploded);
  el("explode").setAttribute("aria-pressed", String(exploded));
  text("explode", exploded ? "Assemble components" : "Explode components");
});
button("rotate", () =>
  text("rotate", model?.rotate() ? "Stop rotation" : "Rotate view"),
);
button("view-reset", () => {
  model?.reset();
  text("rotate", "Rotate view");
});
const descriptions = [
  "Concept envelope: 46 × 32 × 16 mm. The bench IMU board is 42.9 mm long, which leaves 1.5 mm at each end for walls and seal: these parts need a larger box or a smaller board.",
  "Adjustable boot / lower-leg strap. Retention, fit, comfort and release safety untested.",
  "Rechargeable Li-Po concept. Capacity, charging protection and cold-weather performance not selected or validated.",
  "Seeed XIAO nRF52840 Sense, 21 × 17.8 mm (Seeed). Bench firmware logs to microSD; no wearable board, power budget or thermal design.",
  "TDK ICM-45686 six-axis IMU at 200 Hz, 2.5 × 3 × 0.81 mm (TDK DS-000577). Placement and calibration require bench and on-snow validation.",
  "BLE antenna region concept. Keep-out, body detuning and RF performance unvalidated.",
  "Charging interface concept. Connector, protection, sealing and ingress resistance unspecified.",
  "MIKROE-6514 board that carries the IMU, 42.9 × 25.4 mm (MikroElektronika). Its height is not published; the drawn thickness is only illustrative.",
  "Adafruit 4682 microSD board, 25.4 × 22.8 × 3.5 mm (Adafruit).",
];
document.querySelectorAll<HTMLButtonElement>("[data-part]").forEach(
  (b) =>
    (b.onclick = () => {
      const i = Number(b.dataset.part);
      model?.select(i);
      text("part-info", descriptions[i]);
    }),
);
function stopReplay() {
  replaying = false;
  playback = null;
  replayIndex = 0;
}
button("connect", () => {
  lab.provider.connect();
  connected = true;
  lab.event();
  status("Virtual device connected. No physical BLE connection.");
  update();
});
button("start", () => {
  stopReplay();
  lab.start();
  status(
    "Simulating live telemetry; recording is local. Stay on Stationary about 2 s to calibrate angles.",
  );
  update();
});
button("pause", () => {
  if (replaying) {
    replaying = false;
    status("Replay paused. Replay recording restarts it.");
  } else if (lab.running) {
    lab.pause();
    status("Simulation paused; sensor time is frozen.");
  } else {
    stopReplay();
    lab.resume();
    status("Simulation resumed.");
  }
  update();
});
button("interrupt", () => {
  lab.provider.disconnect();
  lab.event();
  status(
    "Virtual link interrupted. Sequence advances; gaps appear after reconnection.",
  );
  update();
});
button("recover", () => {
  lab.provider.connect();
  lab.event();
  status(
    "Virtual link recovered. Missing samples are detected on the next received packet.",
  );
  update();
});
button("finish", () => {
  lab.finish();
  stopReplay();
  status(
    "Session ended. Export or replay the recording, or Reset for a new session.",
  );
  update();
});
button("reset", () => {
  const ids = ["hz", "seed", "noise", "drift", "loss"];
  if (ids.some((id) => !el<HTMLInputElement>(id).checkValidity())) {
    status("Correct configuration values before Reset.");
    return;
  }
  config = {
    hz: Number(el<HTMLInputElement>("hz").value) as 25 | 50 | 100,
    seed: Number(el<HTMLInputElement>("seed").value),
    noise: Number(el<HTMLInputElement>("noise").value),
    drift: Number(el<HTMLInputElement>("drift").value),
    loss: Number(el<HTMLInputElement>("loss").value) / 100,
    speedReference: el<HTMLSelectElement>("speed-reference").value === "on",
  };
  lab = new LabSession(
    config,
    `sim-${Date.now()}`,
    el<HTMLSelectElement>("stance").value as Stance,
  );
  lab.recording = el<HTMLInputElement>("record").checked;
  lab.scenario(scenarioSelect.value as Scenario);
  connected = false;
  stopReplay();
  accumulator = 0;
  status(
    "New session created. Previous memory recording cleared. Connect to begin.",
  );
  update();
});
el<HTMLInputElement>("record").onchange = () => {
  lab.recording = el<HTMLInputElement>("record").checked;
  lab.event();
};
const importedPipeline = (log: ParsedLog) =>
  new Pipeline(
    log.header.nominalHz,
    log.header.sessionId,
    null,
    log.header.origin,
  );
function showOrigin() {
  const origin = imported?.log.header.origin;
  text(
    "origin-badge",
    origin === "real_unverified"
      ? "● REAL · UNVERIFIED"
      : origin === "synthetic"
        ? "● SYNTHETIC TEST FILE"
        : "● SIMULATED DATA",
  );
  document.body.classList.toggle("imported", !!imported);
  text("device-name", imported?.log.header.deviceId ?? "SIM-POD-01");
  text(
    "device-kind",
    imported
      ? `Imported file · firmware ${imported.log.header.firmwareVersion}`
      : "SimulatedSensorProvider · BLE proposed only",
  );
  text("source-step", imported ? "Pod log file" : "Virtual IMU");
}
function describe(r: QualityReport) {
  const damage = r.damage,
    parts = [
      `${r.durationSeconds.toFixed(1)} s`,
      `${r.received} samples`,
      `${r.missing} missing (${(r.missingFraction * 100).toFixed(3)} %)`,
      r.measuredHz === null
        ? "rate not measured (under 10 s)"
        : `${r.measuredHz.toFixed(2)} Hz measured`,
      r.endedNormally ? "ended normally" : "did not end normally",
    ];
  if (damage.corruptBlocks.length)
    parts.push(`${damage.corruptBlocks.length} corrupt blocks skipped`);
  if (damage.trailingBytes)
    parts.push(`${damage.trailingBytes} trailing bytes ignored`);
  if (r.still)
    parts.push(
      `still gyro bias ${r.still.gyroDps.mean.map((v) => v.toFixed(3)).join(" / ")} dps`,
      `gravity ${r.still.gravityMps2.toFixed(3)} m/s²`,
    );
  return parts.join(" · ");
}
const MAX_IMPORT_BYTES = 128 * 1024 * 1024;
const importInput = el<HTMLInputElement>("import");
importInput.addEventListener("change", async () => {
  const chosen = importInput.files?.[0];
  importInput.value = "";
  if (!chosen) return;
  try {
    if (chosen.size > MAX_IMPORT_BYTES) throw new Error("File exceeds 128 MB");
    const log = parseLog(new Uint8Array(await chosen.arrayBuffer()));
    if (!log.count) throw new Error("The recording has no samples");
    lab.pause();
    imported = { log, report: qualityReport(log) };
    replaying = false;
    replayIndex = 0;
    playback = importedPipeline(log);
    text("import-report", `${chosen.name} · ${describe(imported.report)}`);
    status("Recording imported. Replay it, or close it to return.");
  } catch (error) {
    // Keep whatever was on screen; a bad file must not change its label.
    status(`Import failed: ${(error as Error).message}.`);
  }
  showOrigin();
  update();
});
button("import-close", () => {
  imported = null;
  stopReplay();
  text("import-report", "No file imported.");
  status("Recording closed. The simulation is shown again.");
  showOrigin();
  update();
});
button("import-replay", () => {
  if (!imported) return;
  playback = importedPipeline(imported.log);
  replayIndex = 0;
  replayTimeUs = 0;
  replaying = true;
  status("Replaying the imported recording through the analysis pipeline.");
  update();
});
button("replay", () => {
  lab.pause();
  playback = lab.newPipeline();
  replayIndex = 0;
  replayTimeUs = lab.session.packets[0].timestampUs;
  replaying = true;
  status(
    "Replaying recorded packets through the same validation and analysis pipeline.",
  );
  update();
});
function download(format: "json" | "csv") {
  const blob = new Blob(
    [format === "json" ? exportJSON(lab.session) : exportCSV(lab.session)],
    { type: format === "json" ? "application/json" : "text/csv" },
  );
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = `snowmate-${lab.session.id}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  status(
    `Exported ${lab.session.packets.length} recorded simulated packets as ${format.toUpperCase()}.`,
  );
}
button("json", () => download("json"));
button("csv", () => download("csv"));
function chart(
  id: string,
  pipeline: Pipeline,
  kind: "accelerationMps2" | "angularVelocityRadps",
) {
  const canvas = el<HTMLCanvasElement>(id),
    ctx = canvas.getContext("2d")!;
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = Math.min(devicePixelRatio, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, w, h);
  const values = pipeline.buffer;
  let min = kind === "accelerationMps2" ? -5 : -1,
    max = kind === "accelerationMps2" ? 12 : 1;
  for (const p of values)
    for (const v of p[kind]) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  const y = (v: number) => h - 20 - ((v - min) / (max - min)) * (h - 35);
  ctx.font = "9px system-ui";
  ctx.fillStyle = "#806572";
  ctx.fillText(max.toFixed(1), 4, 12);
  ctx.fillText(min.toFixed(1), 4, h - 5);
  ctx.strokeStyle = "#e8ceda";
  ctx.beginPath();
  ctx.moveTo(30, y(0));
  ctx.lineTo(w, y(0));
  ctx.stroke();
  const end = values.at(-1)?.timestampUs ?? 0,
    start = Math.max(0, end - 5_000_000);
  ["#885a7c", "#56867a", "#c08b44"].forEach((color, axis) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let previous = -1;
    values.forEach((p, i) => {
      const x = 30 + ((p.timestampUs - start) / 5_000_000) * (w - 35);
      if (i === 0 || p.sequence !== previous + 1)
        ctx.moveTo(x, y(p[kind][axis]));
      else ctx.lineTo(x, y(p[kind][axis]));
      previous = p.sequence;
    });
    ctx.stroke();
  });
}
function update() {
  const p = playback ?? lab.pipeline,
    r = p.result,
    latest = p.buffer.at(-1),
    has = !!latest;
  text(
    "connection",
    replaying
      ? "REPLAY"
      : imported
        ? "FILE"
        : lab.provider.connection.state.toUpperCase(),
  );
  text("clock", `${((latest?.timestampUs ?? 0) / 1e6).toFixed(2)} s`);
  text("accel", has ? r.accelerationMagnitude.toFixed(2) : "—");
  text("gyro", has ? r.angularMagnitude.toFixed(3) : "—");
  text("quality", `${p.received} / ${p.missing} / ${p.rejected}`);
  const timing = p.timing;
  text(
    "timing",
    timing.measuredHz === null
      ? "Sequence + timestamp validation"
      : `${timing.measuredHz.toFixed(2)} Hz · jitter ${(timing.jitterRmsUs! / 1000).toFixed(1)} ms · clock ${timing.clockDeviationPpm!.toFixed(0)} ppm`.replace(
          "clock -0 ",
          "clock 0 ",
        ),
  );
  text(
    "battery",
    latest && "batteryPercent" in latest
      ? `${latest.batteryPercent.toFixed(1)} %`
      : "—",
  );
  text("battery-note", imported ? "Not recorded" : "Simulated, not measured");
  text("classification", r.classification);
  const degrees = (v: number | null) => (v === null ? "—" : `${v.toFixed(1)}°`);
  text(
    "angles",
    `Roll ${degrees(r.rollFromHorizontalDeg)} · Pitch ${degrees(r.pitchFromHorizontalDeg)} · Yaw ${r.yawDeg.toFixed(1)}°`,
  );
  text(
    "attitude-note",
    r.attitudeMode && r.edge
      ? `${{ toe: "Toe edge", heel: "Heel edge", flat: "Flat" }[r.edge]} · ${r.attitudeMode} · vs horizontal, not snow`
      : r.attitudeMessage,
  );
  el("motion-pod").style.transform =
    `perspective(200px) rotateX(${r.pitchFromHorizontalDeg ?? 0}deg) rotateZ(${r.rollFromHorizontalDeg ?? 0}deg)`;
  text("turns", String(r.turns));
  text("window", String(r.windowSamples));
  text("duration", `${((latest?.timestampUs ?? 0) / 1e6).toFixed(1)} s`);
  text(
    "summary",
    `${p.received} accepted packets · ${p.missing} missing · ${p.rejected} rejected · ${imported ? "Imported recording, sensor axes" : lab.session.ended ? "Ended session" : "Local preview"}. Turn entries use threshold rules, not validated skiing technique.`,
  );
  text("record-count", `${lab.session.packets.length} recorded`);
  text(
    "flow-state",
    replaying ? "REPLAYING" : lab.running ? "PROCESSING" : "IDLE",
  );
  const disabled = (id: string, value: boolean) => {
    el<HTMLButtonElement>(id).disabled = value;
  };
  disabled("connect", connected || lab.session.ended);
  disabled(
    "start",
    !connected || lab.running || lab.session.ended || replaying,
  );
  disabled(
    "pause",
    !replaying && ((!lab.running && !connected) || lab.session.ended),
  );
  text("pause", lab.running || replaying ? "Pause" : "Resume");
  disabled("finish", !connected || lab.session.ended);
  disabled(
    "interrupt",
    !connected ||
      lab.provider.connection.state === "disconnected" ||
      lab.session.ended,
  );
  disabled(
    "recover",
    !connected ||
      lab.provider.connection.state === "connected" ||
      lab.session.ended,
  );
  for (const id of ["replay", "json", "csv"])
    disabled(id, lab.session.packets.length === 0);
  if (imported)
    for (const id of [
      "connect",
      "start",
      "pause",
      "finish",
      "interrupt",
      "recover",
      "reset",
      "replay",
      "json",
      "csv",
    ])
      disabled(id, true);
  else disabled("reset", false);
  disabled("import-replay", !imported);
  disabled("import-close", !imported);
  chart("acc-chart", p, "accelerationMps2");
  chart("gyro-chart", p, "angularVelocityRadps");
}
function frame(now: number) {
  const dt = Math.min(now - lastTime, 250);
  lastTime = now;
  if (imported) {
    accumulator = 0;
    const { log } = imported;
    if (replaying && playback) {
      replayTimeUs +=
        dt * 1000 * Number(el<HTMLSelectElement>("import-speed").value);
      while (
        replayIndex < log.count &&
        log.timestampUs[replayIndex] - log.timestampUs[0] <= replayTimeUs
      )
        playback.accept(toRecordedPacket(log, replayIndex++));
      if (replayIndex >= log.count) {
        replaying = false;
        status("Imported recording replayed to the end. Gaps preserved.");
      }
    }
  } else if (replaying && playback) {
    replayTimeUs += dt * 1000;
    while (
      replayIndex < lab.session.packets.length &&
      lab.session.packets[replayIndex].timestampUs <= replayTimeUs
    )
      playback.accept(lab.session.packets[replayIndex++]);
    if (replayIndex >= lab.session.packets.length) {
      replaying = false;
      status("Replay complete. Original packet timing and gaps preserved.");
    }
  } else if (lab.running) {
    accumulator += dt;
    while (accumulator >= 1000 / config.hz) {
      accumulator -= 1000 / config.hz;
      lab.tick();
    }
    if (lab.session.ended)
      status(
        "Recording limit reached (60,000 packets). Session ended; export or reset.",
      );
  } else accumulator = 0;
  if (now - lastPaint > 100) {
    update();
    lastPaint = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
const steps = [
  [
    "01 · Wearable concept",
    "0–8 s: Drag to inspect the proposed boot-mounted enclosure.",
  ],
  [
    "02 · Internal components",
    "8–15 s: Explode the assembly; inspect MCU, IMU, battery and antenna.",
  ],
  [
    "03 · Virtual connection",
    "15–20 s: Connect virtual device. No physical BLE hardware is involved.",
  ],
  [
    "04 · Sensor pipeline",
    "20–30 s: Start session; watch packets become validated chart samples.",
  ],
  [
    "05 · Motion scenarios",
    "30–40 s: Select left then right carving; observe measured signal changes.",
  ],
  [
    "06 · Analysis & quality",
    "40–48 s: Inspect rule-based turn entries. Interrupt and reconnect to reveal gaps.",
  ],
  [
    "07 · Recording",
    "48–54 s: End session; replay or export the recorded simulated packets.",
  ],
  [
    "08 · Hardware boundary",
    "54–60 s: A future BLE adapter targets the same typed boundary; bench and field validation remain.",
  ],
];
let step = 0;
function showStep() {
  text("step-title", steps[step][0]);
  text("step-copy", steps[step][1]);
  text(
    "next-step",
    step === steps.length - 1 ? "Restart guide ↺" : "Next step →",
  );
}
button("present", () => {
  document.body.classList.add("presenting");
  el("presentation").hidden = false;
  step = 0;
  showStep();
  update();
});
button("exit-present", () => {
  document.body.classList.remove("presenting");
  el("presentation").hidden = true;
  update();
});
button("next-step", () => {
  step = (step + 1) % steps.length;
  showStep();
});
update();
