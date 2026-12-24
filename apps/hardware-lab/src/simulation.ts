import results from "./simulation-results.json";

type Run = (typeof results.runs)[number];
const byId = (id: string) => document.getElementById(id)!,
  svgElement = (name: string, attributes: Record<string, string | number>) => {
    const e = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attributes))
      e.setAttribute(key, `${value}`);
    return e;
  },
  count = (n: number | null | undefined) =>
    n === null || n === undefined ? "not written" : n.toLocaleString("en"),
  clock = (s: number) =>
    s < 120 ? `${+s.toFixed(1)} s` : `${+(s / 60).toFixed(1)} min`;

const ACCENT = "#885a7c",
  FAULT = "#b3261e",
  W = 1000,
  H = 84,
  BASE = 66;
const strips = [
  { key: "fifo", title: "IMU FIFO", unit: "frames", color: ACCENT },
  { key: "queue", title: "Memory queue", unit: "blocks", color: ACCENT },
  { key: "writes", title: "Card writes", unit: "sectors", color: ACCENT },
  {
    key: "drops",
    title: "Samples lost at the IMU",
    unit: "samples",
    color: FAULT,
  },
] as const;
const actions: Record<string, string> = {
  stall: "card stalls",
  latency: "write time",
  failwrites: "writes rejected",
  corrupt: "bad frames",
  disconnect: "IMU lost",
};

let run: Run = results.runs[0],
  step = -1;
const picker = byId("run") as HTMLSelectElement,
  timeline = byId("timeline"),
  tip = document.createElement("div");
tip.id = "timeline-tip";
tip.setAttribute("role", "status");
timeline.tabIndex = 0;
timeline.setAttribute("role", "group");
timeline.setAttribute(
  "aria-label",
  "Timeline. Use the arrow keys to read values.",
);

function table(id: string, head: string[], rows: string[][]) {
  const t = byId(id) as HTMLTableElement;
  t.replaceChildren();
  const header = t.createTHead().insertRow();
  for (const label of head) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    header.append(th);
  }
  const body = t.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const cell of row) tr.insertCell().textContent = cell;
  }
}

function draw() {
  const { timeline: line, marks } = run,
    n = line.fifo.length,
    seconds = n * line.stepS,
    x = (t: number) => (t / seconds) * W;
  timeline.replaceChildren();
  for (const { key, title, unit, color } of strips) {
    const values = line[key],
      highest = Math.max(...values),
      y = (v: number) => BASE - (v / (highest || 1)) * (BASE - 14),
      figure = document.createElement("div"),
      heading = document.createElement("h4"),
      svg = svgElement("svg", {
        viewBox: `0 0 ${W} ${H}`,
        preserveAspectRatio: "none",
        "aria-hidden": "true",
      });
    figure.className = "strip";
    heading.textContent = highest
      ? `${title}: highest ${count(highest)} ${unit}${key === "fifo" ? ` of ${run.fifoCapacity}` : ""}${key === "writes" || key === "drops" ? ` per ${line.stepS} s` : ""}`
      : `${title}: none`;
    svg.append(
      svgElement("line", {
        x1: 0,
        x2: W,
        y1: BASE,
        y2: BASE,
        stroke: "#dfc6d4",
      }),
    );
    if (highest) {
      let path = `M0 ${BASE}`;
      values.forEach((v, i) => {
        path += `V${y(v).toFixed(1)}H${(((i + 1) / n) * W).toFixed(1)}`;
      });
      svg.append(
        svgElement("path", {
          d: `${path}V${BASE}Z`,
          fill: color,
          "fill-opacity": 0.75,
        }),
      );
    }
    for (const mark of marks)
      svg.append(
        svgElement("line", {
          x1: x(mark.t),
          x2: x(mark.t),
          y1: 4,
          y2: BASE,
          stroke: "#493541",
          "stroke-dasharray": "3 3",
          "vector-effect": "non-scaling-stroke",
        }),
      );
    svg.append(
      svgElement("line", {
        class: "cursor",
        x1: 0,
        x2: 0,
        y1: 0,
        y2: BASE,
        stroke: "#493541",
        "vector-effect": "non-scaling-stroke",
        visibility: "hidden",
      }),
    );
    figure.append(heading, svg);
    timeline.append(figure);
  }
  const axis = document.createElement("div");
  axis.className = "row hint";
  axis.style.justifyContent = "space-between";
  for (const part of [0, 0.25, 0.5, 0.75, 1]) {
    const label = document.createElement("span");
    label.textContent = clock(part * seconds);
    axis.append(label);
  }
  timeline.append(axis, tip);
  read(-1);
}

const marksIn = (i: number) =>
  run.marks
    .filter((m) => Math.floor(m.t / run.timeline.stepS) === i)
    .map((m) =>
      m.action === "press"
        ? "button"
        : `${actions[m.action] ?? m.action} (${m.value})`,
    );

/** Shows the values of one step; -1 hides them. */
function read(i: number) {
  const line = run.timeline,
    n = line.fifo.length;
  step = Math.max(-1, Math.min(n - 1, i));
  tip.hidden = step < 0;
  const at = ((step + 0.5) / n) * W;
  timeline.querySelectorAll(".cursor").forEach((cursor) => {
    cursor.setAttribute("visibility", step < 0 ? "hidden" : "visible");
    cursor.setAttribute("x1", `${at}`);
    cursor.setAttribute("x2", `${at}`);
  });
  if (step < 0) return;
  tip.textContent = [
    clock(step * line.stepS),
    ...strips.map((s) => `${s.title}: ${count(line[s.key][step])} ${s.unit}`),
    `Card busy: ${line.busyPercent[step]}%`,
    ...marksIn(step),
  ].join("\n");
  const right = at > W / 2;
  tip.style.left = right ? "" : `${at / 10 + 1}%`;
  tip.style.right = right ? `${101 - at / 10}%` : "";
}

function show(name: string) {
  run = results.runs.find((r) => r.name === name) ?? results.runs[0];
  picker.value = run.name;
  const issue = byId("run-issue");
  issue.hidden = !run.knownIssue;
  issue.textContent = run.knownIssue
    ? `Firmware problem: ${run.knownIssue}`
    : "";
  const facts: [string, string][] = [
    ["Samples in the log", count(run.samples)],
    ["Lost at the IMU", count(run.droppedByImu)],
    ["Reported missing", count(run.reportedMissing)],
    ["Wrong samples", count(Math.max(run.wrongValues, run.wrongTimes))],
    ["Highest queue", `${count(run.maxQueueBlocks)} of 160 blocks`],
    ["Ended", (run.stopReason ?? run.endState).replaceAll("_", " ")],
  ];
  if (run.powerCuts)
    facts.push([
      "Longest loss at a power cut",
      `${run.powerCuts.longestLostSeconds} s`,
    ]);
  byId("run-facts").replaceChildren(
    ...facts.map(([label, value]) => {
      const box = document.createElement("div"),
        dt = document.createElement("dt"),
        dd = document.createElement("dd");
      dt.textContent = label;
      dd.textContent = value;
      box.append(dt, dd);
      return box;
    }),
  );
  draw();
  const line = run.timeline;
  table(
    "timeline-table",
    [
      "Time",
      ...strips.map((s) => `${s.title} (${s.unit})`),
      "Card busy",
      "Event",
    ],
    line.fifo.map((_, i) => [
      clock(i * line.stepS),
      ...strips.map((s) => count(line[s.key][i])),
      `${line.busyPercent[i]}%`,
      marksIn(i).join(", "),
    ]),
  );
}

for (const r of results.runs) picker.add(new Option(r.title, r.name));
picker.onchange = () => show(picker.value);
timeline.onpointermove = (e) => {
  const box = timeline.getBoundingClientRect();
  read(
    Math.floor(((e.clientX - box.left) / box.width) * run.timeline.fifo.length),
  );
};
timeline.onpointerleave = () => read(-1);
timeline.onkeydown = (e) => {
  const move = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!move) return;
  e.preventDefault();
  read(Math.max(0, step + move));
};
table(
  "runs-table",
  [
    "Scenario",
    "Samples",
    "Lost at the IMU",
    "Missing in log",
    "Reported missing",
    "Wrong samples",
    "Highest queue",
    "Longest write",
    "Longest power-cut loss",
  ],
  results.runs.map((r) => [
    r.title,
    count(r.samples),
    count(r.droppedByImu),
    count(r.missingInLog),
    count(r.reportedMissing),
    count(Math.max(r.wrongValues, r.wrongTimes)),
    count(r.maxQueueBlocks),
    r.longestWriteMs === null ? "not written" : `${r.longestWriteMs} ms`,
    r.powerCuts ? `${r.powerCuts.longestLostSeconds} s` : "–",
  ]),
);
show(results.runs[0].name);
