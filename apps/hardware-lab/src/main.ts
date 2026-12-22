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
import { mountModel } from "./model";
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
  "Concept envelope: 46 × 32 × 16 mm. Preliminary, unvalidated geometry; not manufacturing-ready CAD.",
  "Adjustable boot / lower-leg strap. Retention, fit, comfort and release safety untested.",
  "Rechargeable Li-Po concept. Capacity, charging protection and cold-weather performance not selected or validated.",
  "ESP32-S3 concept. Firmware, board layout, power budget and thermals not implemented.",
  "BMI270 six-axis IMU concept. Placement and calibration require bench and on-snow validation.",
  "BLE antenna region concept. Keep-out, body detuning and RF performance unvalidated.",
  "Charging interface concept. Connector, protection, sealing and ingress resistance unspecified.",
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
    replaying ? "REPLAY" : lab.provider.connection.state.toUpperCase(),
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
  text("battery", has ? `${latest.batteryPercent.toFixed(1)} %` : "—");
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
    `${p.received} accepted packets · ${p.missing} missing · ${p.rejected} rejected · ${lab.session.ended ? "Ended session" : "Local preview"}. Turn entries use threshold rules, not validated skiing technique.`,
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
  chart("acc-chart", p, "accelerationMps2");
  chart("gyro-chart", p, "angularVelocityRadps");
}
function frame(now: number) {
  const dt = Math.min(now - lastTime, 250);
  lastTime = now;
  if (replaying && playback) {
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
