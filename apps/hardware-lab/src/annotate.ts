import {
  accelerationAt,
  angularVelocityAt,
  parseLog,
  type ParsedLog,
} from "@snowmate/motion-log";
import {
  alignmentId,
  ANNOTATOR_ID,
  consentStatuses,
  exportForTraining,
  findTripleKnocks,
  fitClock,
  labelsToReview,
  parseRide,
  rideActions,
  riderLevels,
  slopeGrades,
  snowConditions,
  toReferenceUs,
  toTargetUs,
  trainingBlockers,
  type ClockWarning,
  type Ride,
  type RideAction,
  type SyncPair,
} from "@snowmate/ride-dataset";
import { belongsTo, newRide, RideEditor } from "./ride-editor";

const el = <T extends HTMLElement = HTMLElement>(id: string) =>
    document.getElementById(id) as T,
  button = (id: string) => el<HTMLButtonElement>(id),
  input = (id: string) => el<HTMLInputElement>(id),
  video = el<HTMLVideoElement>("video");
const ACTION_KEYS = "1234567890QWER";
const words = (value: string) => value.replaceAll("_", " ");
const messages: Record<ClockWarning, string> = {
  single_event:
    "Only one alignment point: clock drift is unknown. 1% drift would shift labels by 0.6 s per minute. Align the other knocks too.",
  residuals_not_meaningful:
    "Too few marks to check the fit: the residual is zero whatever the error. Mark all three knocks at each end.",
  implausible_drift:
    "The two clocks differ by more than 3%. A knock is probably wrong, or the video was exported in slow motion.",
  large_residual: "A mark is off by more than one video frame. Check it.",
};
type SyncEvent = SyncPair["event"];

let log: ParsedLog | null = null,
  editor: RideEditor | null = null,
  accel = new Float32Array(),
  gyro = new Float32Array(),
  candidates: { timesUs: number[]; label: string }[] = [],
  chosen: Record<SyncEvent, number[] | null> = { start: null, end: null },
  cursorUs = 0,
  /** Media time of the frame on screen; null while a seek is under way. */
  frameUs: number | null = null,
  shownFrameUs = 0,
  videoOpen = false,
  videoUrl = "",
  rangeStart: number | null = null,
  rangeEnd: number | null = null,
  selected: string | null = null,
  openRequest = 0,
  drawPending = false;

function say(message: string, error = false) {
  el("status").textContent = message;
  el("status").classList.toggle("error", error);
}
const fail = (errors: string[]) => {
  if (errors.length) say(errors.slice(0, 3).join("; "), true);
  return errors.length > 0;
};
const ride = () => editor!.ride;
const node = () => ride().nodes[0];
const seconds = (us: number) => ((us - node().startUs) / 1e6).toFixed(2);
const fit = () => {
  const v = ride().video;
  return fitClock(v?.sync ?? [], 1e6 / (v?.fps ?? 30));
};
const storageKey = (id: string) => `snowmate.ride.${id}`;

type Field = HTMLInputElement | HTMLSelectElement;
/** Fields being typed in. Redrawing the page must not overwrite them. */
const typing = new WeakSet<EventTarget>();
addEventListener("input", (e) => typing.add(e.target!), true);
addEventListener("change", (e) => typing.delete(e.target!), true);
function setValue(field: Field, value: string) {
  if (!typing.has(field)) field.value = value;
}

// ------------------------------------------------------------------ storage

function save() {
  try {
    localStorage.setItem(storageKey(ride().id), JSON.stringify(ride()));
    el("saved").textContent =
      `Saved in this browser at ${new Date().toLocaleTimeString()}. Export JSON to data/ to back it up.`;
  } catch {
    el("saved").textContent =
      "NOT SAVED: browser storage is full or blocked. Export JSON now.";
  }
}
function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
      new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
    ),
    link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// -------------------------------------------------------------------- files

async function openLog(file: File) {
  const request = ++openRequest;
  try {
    const parsed = parseLog(new Uint8Array(await file.arrayBuffer()));
    if (request !== openRequest) return;
    const draft = newRide(parsed, file.name);
    let restored: Ride | null = null,
      problem = "";
    try {
      const stored = localStorage.getItem(storageKey(draft.id));
      restored = stored ? parseRide(stored) : null;
    } catch (e) {
      problem = ` The saved copy could not be read and was not used: ${(e as Error).message}`;
    }
    if (restored && !belongsTo(restored, parsed)) {
      restored = null;
      problem = " A saved copy belongs to a different file and was not used.";
    }
    closeVideo();
    log = parsed;
    accel = new Float32Array(log.count);
    gyro = new Float32Array(log.count);
    for (let i = 0; i < log.count; i++) {
      accel[i] = Math.hypot(...accelerationAt(log, i));
      gyro[i] = Math.hypot(...angularVelocityAt(log, i));
    }
    editor = new RideEditor(restored ?? draft, () => {
      save();
      render();
    });
    candidates = findTripleKnocks({
      count: log.count,
      sequence: log.sequence,
      timestampUs: log.timestampUs,
      acceleration: (i) => accelerationAt(parsed, i),
    }).map((k) => ({
      timesUs: k.timesUs,
      label: `${seconds(k.timesUs[0])} s · strength ${k.score.toFixed(0)}`,
    }));
    chosen = { start: null, end: null };
    rangeStart = rangeEnd = selected = null;
    cursorUs = node().startUs;
    render();
    const bad = log.damage.corruptBlocks.length + log.damage.missingBlocks;
    say(
      `${file.name}: ${((node().endUs - node().startUs) / 1e6).toFixed(1)} s, ${candidates.length} possible triple knocks.` +
        (bad ? ` ${bad} damaged or missing blocks.` : "") +
        (restored ? ` Restored ${restored.labels.length} saved labels.` : "") +
        problem,
      Boolean(problem),
    );
  } catch (e) {
    if (request === openRequest)
      say(`Could not open the log: ${(e as Error).message}`, true);
  }
}
function closeVideo() {
  video.pause();
  video.removeAttribute("src");
  video.load();
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  videoUrl = "";
  videoOpen = false;
  frameUs = null;
  input("video-file").value = "";
}
function openVideo(file: File) {
  const target = editor;
  video.pause();
  if (videoUrl) URL.revokeObjectURL(videoUrl);
  const url = (videoUrl = URL.createObjectURL(file));
  videoOpen = false;
  frameUs = null;
  shownFrameUs = 0;
  video.onloadedmetadata = () => {
    if (url !== videoUrl || editor !== target || !editor) return;
    if (!Number.isFinite(video.duration) || !video.videoWidth) {
      say("This video has no usable length or picture.", true);
      return;
    }
    const durationUs = Math.round(video.duration * 1e6),
      known = ride().video,
      same =
        known?.fileName === file.name &&
        Math.abs(known.durationUs - durationUs) < 100_000;
    if (!same) {
      const errors = editor.change((r) => {
        r.video = { fileName: file.name, durationUs, fps: 30, sync: [] };
      });
      if (fail(errors)) return;
    }
    videoOpen = true;
    input("seek").max = String(video.duration);
    video.playbackRate = Number(el<HTMLSelectElement>("speed").value);
    say(
      !same && known
        ? "This is a different video, so its alignment was cleared. Undo restores it."
        : "Video opened on this computer. Nothing was uploaded.",
    );
    render();
    followFrames(url);
    // The first frame may already have been shown; the seek reports it again.
    seekVideo(0);
  };
  video.onerror = () => {
    if (url !== videoUrl) return;
    videoOpen = false;
    say(
      "This browser cannot play the video. iPhone HEVC files need Safari, or convert a copy to H.264.",
      true,
    );
    render();
  };
  video.src = url;
}

// ----------------------------------------------------------------- position

function showFrame(us: number) {
  frameUs = shownFrameUs = us;
  const mapped = toReferenceUs(fit(), us);
  if (mapped !== null) cursorUs = clampToLog(mapped);
  input("seek").value = String(us / 1e6);
  renderPosition();
}
const clampToLog = (us: number) =>
  Math.round(Math.min(node().endUs, Math.max(node().startUs, us)));
/** mediaTime is the exact time of the frame on screen; currentTime is not. */
function followFrames(url: string) {
  video.requestVideoFrameCallback((_now, frame) => {
    if (url !== videoUrl || !editor) return;
    showFrame(Math.round(frame.mediaTime * 1e6));
    followFrames(url);
  });
}
video.addEventListener("seeked", () => {
  // Seeking within the frame on screen presents no new frame.
  setTimeout(() => {
    if (!videoOpen || frameUs !== null || video.seeking) return;
    const now = video.currentTime * 1e6,
      sameFrame = Math.abs(now - shownFrameUs) <= 1e6 / ride().video!.fps;
    showFrame(sameFrame ? shownFrameUs : Math.round(now));
  }, 150);
});
function seekVideo(us: number) {
  if (!videoOpen) return;
  frameUs = null;
  video.currentTime = Math.min(video.duration, Math.max(0, us / 1e6));
  renderPosition();
}
function stepFrames(n: number) {
  if (!videoOpen) return;
  video.pause();
  // Aim at the middle of the wanted frame, not at its edge.
  seekVideo(
    (frameUs ?? video.currentTime * 1e6) +
      ((n + 0.5) * 1e6) / ride().video!.fps,
  );
}
function moveCursor(us: number) {
  cursorUs = clampToLog(us);
  const target = videoOpen ? toTargetUs(fit(), cursorUs) : null;
  if (target !== null && target >= 0 && target <= video.duration * 1e6) {
    video.pause();
    seekVideo(target);
  } else renderPosition();
}
function togglePlay() {
  if (!videoOpen) return;
  if (video.paused)
    video.play().catch((e: Error) => say(`Cannot play: ${e.message}`, true));
  else video.pause();
}

// ---------------------------------------------------------------- alignment

function pairsOf(event: SyncEvent) {
  return ride().video?.sync.filter((p) => p.event === event) ?? [];
}
/** The knocks in use for an event: from saved pairs, else the choice made. */
function knocksOf(event: SyncEvent): number[] | null {
  const pairs = pairsOf(event);
  if (!pairs.length) return chosen[event];
  const matches = (times: number[] | null) =>
    times !== null &&
    pairs.every((p) => Math.round(times[p.knock - 1]) === p.referenceUs);
  if (matches(chosen[event])) return chosen[event];
  const known = candidates.find((c) => matches(c.timesUs));
  if (known) return known.timesUs;
  const times: number[] = [];
  for (const p of pairs) times[p.knock - 1] = p.referenceUs;
  return times;
}
/** The marked range and the cursor belong to the alignment they were set with. */
function followAlignment() {
  rangeStart = rangeEnd = null;
  if (videoOpen && frameUs !== null) showFrame(frameUs);
  render();
}
function changeSync(edit: (sync: SyncPair[]) => SyncPair[]) {
  const before = alignmentId(ride()),
    errors = editor!.change((r) => {
      r.video!.sync = edit(r.video!.sync);
    });
  if (fail(errors)) {
    alignmentShown = "";
    render();
    return false;
  }
  if (alignmentId(ride()) !== before) {
    const n = labelsToReview(ride()).length;
    say(
      n
        ? `Alignment changed. Labels keep their sensor times: ${n} to check against the video and confirm.`
        : "Alignment updated.",
    );
    followAlignment();
  }
  return true;
}
function chooseKnocks(event: SyncEvent, times: number[] | null) {
  if (
    pairsOf(event).length &&
    !changeSync((sync) =>
      sync.flatMap((p) => {
        if (p.event !== event) return [p];
        const us = times?.[p.knock - 1];
        return us === undefined ? [] : [{ ...p, referenceUs: Math.round(us) }];
      }),
    )
  )
    return;
  chosen[event] = times;
  if (times && fit().status === "none") cursorUs = clampToLog(times[0]);
  render();
}
function markFrame(event: SyncEvent, knock: SyncPair["knock"]) {
  const reference = knocksOf(event)?.[knock - 1];
  if (reference === undefined || !videoOpen) return;
  video.pause();
  if (frameUs === null) {
    say("Wait until the frame is shown, then mark it again.", true);
    return;
  }
  const pair: SyncPair = {
    event,
    knock,
    referenceUs: Math.round(reference),
    targetUs: frameUs,
  };
  changeSync((sync) => [
    ...sync.filter((p) => p.event !== event || p.knock !== knock),
    pair,
  ]);
}
let alignmentShown = "";
function renderAlignment() {
  // Replacing a button while it is being pressed would lose the click.
  const state = JSON.stringify([
    ride().id,
    ride().video,
    videoOpen,
    chosen,
    candidates,
  ]);
  if (state === alignmentShown) return;
  alignmentShown = state;
  const f = fit(),
    v = ride().video,
    frame = 1e6 / (v?.fps ?? 30);
  el("events").replaceChildren(
    ...(["start", "end"] as const).map((event) => {
      const box = document.createElement("fieldset"),
        legend = document.createElement("legend"),
        select = document.createElement("select"),
        manual = document.createElement("button"),
        marks = document.createElement("div"),
        knocks = knocksOf(event),
        options = candidates.map((c) => c.timesUs);
      legend.textContent =
        event === "start" ? "Knocks at the start" : "Knocks at the end";
      select.id = `knocks-${event}`;
      select.setAttribute("aria-label", legend.textContent);
      select.append(new Option("Choose the knocks…", ""));
      candidates.forEach((c, i) => select.append(new Option(c.label, `${i}`)));
      if (knocks) {
        let index = options.indexOf(knocks);
        if (index < 0) {
          index = options.push(knocks) - 1;
          const first = knocks.find((us) => us !== undefined)!;
          select.append(
            new Option(`${seconds(first)} s · by hand`, `${index}`),
          );
        }
        select.value = `${index}`;
      }
      select.onchange = () =>
        chooseKnocks(
          event,
          select.value === "" ? null : options[Number(select.value)],
        );
      manual.textContent = "Use cursor as knock 1";
      manual.onclick = () => chooseKnocks(event, [cursorUs]);
      marks.className = "row";
      for (const knock of [1, 2, 3] as const) {
        const mark = document.createElement("button"),
          pair = pairsOf(event).find((p) => p.knock === knock),
          residual = pair ? f.residualsUs[v!.sync.indexOf(pair)] : 0;
        mark.id = `mark-${event}-${knock}`;
        mark.disabled = !videoOpen || knocks?.[knock - 1] === undefined;
        mark.textContent = pair
          ? `Knock ${knock}: ${(pair.targetUs / 1e6).toFixed(3)} s (${residual >= 0 ? "+" : ""}${(residual / 1000).toFixed(1)} ms)`
          : `Mark knock ${knock}`;
        mark.onclick = () => markFrame(event, knock);
        marks.append(mark);
      }
      if (pairsOf(event).length) {
        const clear = document.createElement("button");
        clear.textContent = "Clear";
        clear.onclick = () =>
          changeSync((sync) => sync.filter((p) => p.event !== event));
        marks.append(clear);
      }
      const row = document.createElement("div");
      row.className = "row";
      row.append(select, manual);
      box.append(legend, row, marks);
      return box;
    }),
  );
  el("fit-badge").textContent = {
    none: "NOT ALIGNED",
    offset_only: "OFFSET ONLY",
    offset_and_drift: "ALIGNED",
  }[f.status];
  el("fit").textContent =
    f.status === "none"
      ? ""
      : `Offset ${(toTargetUs(f, node().startUs)! / 1e6).toFixed(3)} s · video drift against sensor ${
          f.driftPpm === null
            ? "unknown"
            : `${(f.driftPpm / 10_000).toFixed(3)} %`
        } · largest residual ${
          f.residualsMeaningful
            ? `${(f.maxResidualUs! / 1000).toFixed(1)} ms (${(f.maxResidualUs! / frame).toFixed(2)} frames)`
            : "cannot be judged"
        }`;
  el("fit-warnings").replaceChildren(
    ...f.warnings.map((w) => {
      const item = document.createElement("li");
      item.textContent = messages[w];
      return item;
    }),
  );
}

// ------------------------------------------------------------------- labels

/** With a video open, labels follow the picture, so it must be aligned. */
function canMark() {
  if (!editor) return false;
  if (ride().video && !videoOpen) {
    say("Open the video of this ride first.", true);
    return false;
  }
  if (videoOpen && fit().status === "none") {
    say("Align the video before labelling.", true);
    return false;
  }
  if (videoOpen && frameUs === null) {
    say("Wait until the frame is shown, then try again.", true);
    return false;
  }
  return true;
}
function markRange(which: "start" | "end") {
  if (!canMark()) return;
  if (which === "start") {
    rangeStart = cursorUs;
    if (rangeEnd !== null && rangeEnd <= cursorUs) rangeEnd = null;
  } else rangeEnd = cursorUs;
  renderPosition();
}
function label(action: RideAction) {
  if (!canMark()) return;
  const annotator = input("annotator").value.trim();
  if (!ANNOTATOR_ID.test(annotator)) {
    say("Enter an anonymous annotator code such as A001 first.", true);
    return;
  }
  if (rangeStart === null || rangeEnd === null || rangeEnd <= rangeStart) {
    say("Mark the start (I) and a later end (O) first.", true);
    return;
  }
  const { id, errors } = editor!.addLabel({
    startUs: rangeStart,
    endUs: rangeEnd,
    action,
    annotator,
  });
  if (fail(errors)) return;
  selected = id;
  // Linked movements continue where the last one ended.
  rangeStart = rangeEnd;
  rangeEnd = null;
  say(`Added ${words(action)}.`);
  render();
}
function editLabel(id: string, edit: (l: Label) => void) {
  const failed = fail(
    editor!.change((r) => {
      edit(r.labels.find((l) => l.id === id)!);
      r.labels.sort((a, b) => a.startUs - b.startUs);
    }),
  );
  if (failed) render();
}
function confirmLabel(id: string) {
  if (ride().video && !videoOpen) {
    say("Open the video of this ride first.", true);
    return;
  }
  if (!fail(editor!.confirmLabel(id))) say("Label confirmed.");
}
function removeLabel(id: string) {
  editor!.change((r) => {
    r.labels = r.labels.filter((l) => l.id !== id);
  });
  say("Label removed. Undo restores it.");
}
type Label = Ride["labels"][number];
interface LabelRow {
  row: HTMLTableRowElement;
  update(l: Label): void;
}
const labelRows = new Map<string, LabelRow>();
function buildLabelRow(id: string): LabelRow {
  const row = document.createElement("tr"),
    named = <T extends HTMLElement>(field: T, name: string) => {
      field.setAttribute("aria-label", name);
      return field;
    },
    time = (key: "startUs" | "endUs", name: string) => {
      const field = named(document.createElement("input"), name);
      field.type = "number";
      field.step = "0.01";
      field.onchange = () =>
        editLabel(id, (l) => {
          l[key] = Math.round(node().startUs + Number(field.value) * 1e6);
        });
      return field;
    },
    start = time("startUs", "Start"),
    end = time("endUs", "End"),
    action = named(document.createElement("select"), "Action"),
    quality = named(document.createElement("select"), "Quality"),
    annotator = document.createElement("span"),
    note = named(document.createElement("input"), "Note"),
    review = document.createElement("span"),
    confirmButton = document.createElement("button"),
    remove = document.createElement("button");
  for (const a of rideActions) action.append(new Option(words(a), a));
  action.onchange = () =>
    editLabel(id, (l) => {
      l.action = action.value as RideAction;
    });
  quality.append(new Option("—", ""));
  for (let q = 1; q <= 5; q++) quality.append(new Option(`${q}`, `${q}`));
  quality.onchange = () =>
    editLabel(id, (l) => {
      l.quality = quality.value ? Number(quality.value) : null;
    });
  note.maxLength = 500;
  note.onchange = () =>
    editLabel(id, (l) => {
      l.note = note.value;
    });
  review.className = "review";
  confirmButton.textContent = "Confirm";
  confirmButton.onclick = () => confirmLabel(id);
  review.append("Needs review ", confirmButton);
  remove.textContent = "Delete";
  remove.onclick = (e) => {
    e.stopPropagation();
    removeLabel(id);
  };
  row.onclick = (e) => {
    selected = id;
    showSelection();
    const l = ride().labels.find((x) => x.id === id);
    if (l && e.target instanceof HTMLTableCellElement) moveCursor(l.startUs);
    draw();
  };
  for (const child of [
    start,
    end,
    action,
    quality,
    annotator,
    note,
    review,
    remove,
  ]) {
    const cell = document.createElement("td");
    cell.append(child);
    row.append(cell);
  }
  return {
    row,
    update(l) {
      setValue(start, seconds(l.startUs));
      setValue(end, seconds(l.endUs));
      action.value = l.action;
      quality.value = `${l.quality ?? ""}`;
      annotator.textContent = l.annotator;
      setValue(note, l.note);
      review.hidden = l.alignment === alignmentId(ride());
    },
  };
}
function showSelection() {
  for (const [id, { row }] of labelRows)
    row.classList.toggle("selected", id === selected);
}
/** Rows are reused, so a click right after typing still finds its target. */
function renderLabels() {
  const { labels } = ride(),
    body = el("labels"),
    ids = new Set(labels.map((l) => l.id));
  for (const [id, { row }] of labelRows)
    if (!ids.has(id)) {
      row.remove();
      labelRows.delete(id);
    }
  labels.forEach((l, i) => {
    let entry = labelRows.get(l.id);
    if (!entry) labelRows.set(l.id, (entry = buildLabelRow(l.id)));
    entry.update(l);
    if (body.children[i] !== entry.row)
      body.insertBefore(entry.row, body.children[i] ?? null);
  });
  showSelection();
}

// ------------------------------------------------------------------ details

const detailFields: { field: Field; read: (r: Ride) => string }[] = [];
/** Built once: rebuilding would drop the control the user has just clicked. */
function buildDetails() {
  const add = (
      name: string,
      field: Field,
      read: (r: Ride) => string | number | null,
      apply: (r: Ride, v: string | null) => void,
    ) => {
      const wrap = document.createElement("label");
      wrap.append(name, field);
      field.setAttribute("aria-label", name);
      field.onchange = () => {
        const value = field.value.trim() || null;
        if (fail(editor!.change((d) => apply(d, value)))) renderDetails();
      };
      detailFields.push({ field, read: (r) => `${read(r) ?? ""}` });
      el("details").append(wrap);
    },
    text = (placeholder = "", type = "text") => {
      const field = document.createElement("input");
      field.type = type;
      field.placeholder = placeholder;
      return field;
    },
    choice = (values: readonly string[], empty = true) => {
      const field = document.createElement("select");
      if (empty) field.append(new Option("Not recorded", ""));
      for (const v of values) field.append(new Option(words(v), v));
      return field;
    };
  add(
    "Rider code",
    text("R001"),
    (r) => r.rider.id,
    (d, v) => (d.rider.id = v),
  );
  add(
    "Level",
    choice(riderLevels),
    (r) => r.rider.level,
    (d, v) => (d.rider.level = v as Ride["rider"]["level"]),
  );
  add(
    "Stance",
    choice(["Regular", "Goofy"]),
    (r) => r.stance,
    (d, v) => (d.stance = v as Ride["stance"]),
  );
  add(
    "Snow",
    choice(snowConditions),
    (r) => r.conditions.snow,
    (d, v) => (d.conditions.snow = v as Ride["conditions"]["snow"]),
  );
  add(
    "Slope",
    choice(slopeGrades),
    (r) => r.conditions.slope,
    (d, v) => (d.conditions.slope = v as Ride["conditions"]["slope"]),
  );
  add(
    "Board",
    text(),
    (r) => r.equipment.board,
    (d, v) => (d.equipment.board = v),
  );
  add(
    "Board length (cm)",
    text("", "number"),
    (r) => r.equipment.boardLengthCm,
    (d, v) => (d.equipment.boardLengthCm = v === null ? null : Number(v)),
  );
  add(
    "Boots",
    text(),
    (r) => r.equipment.boots,
    (d, v) => (d.equipment.boots = v),
  );
  add(
    "Consent date",
    text("", "date"),
    (r) => r.consent.recordedOn,
    (d, v) => (d.consent.recordedOn = v),
  );
  add(
    "Consent form version",
    text(),
    (r) => r.consent.formVersion,
    (d, v) => (d.consent.formVersion = v),
  );
  add(
    "Consent",
    choice(consentStatuses, false),
    (r) => r.consent.status,
    (d, v) => (d.consent.status = v as Ride["consent"]["status"]),
  );
}
function renderDetails() {
  if (!detailFields.length) buildDetails();
  for (const { field, read } of detailFields) setValue(field, read(ride()));
  const blockers = trainingBlockers(ride());
  el("blockers").textContent = blockers.length
    ? `Not usable for training: ${blockers.join("; ")}.`
    : "Ready for training export.";
  button("training").disabled = blockers.length > 0;
}

// ------------------------------------------------------------------ drawing

function firstAt(us: number) {
  let lo = 0,
    hi = log!.count;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (log!.timestampUs[mid] < us) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function drawChart(id: string, fromUs: number, toUs: number, detail: boolean) {
  const canvas = el<HTMLCanvasElement>(id),
    ctx = canvas.getContext("2d")!,
    w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = devicePixelRatio || 1,
    x = (us: number) => ((us - fromUs) / (toUs - fromUs)) * w;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.scale(dpr, dpr);
  ctx.font = "11px system-ui";
  const from = Math.max(0, firstAt(fromUs) - 1),
    to = Math.min(log!.count, firstAt(toUs) + 1);
  for (const l of ride().labels) {
    if (l.endUs < fromUs || l.startUs > toUs) continue;
    const left = x(l.startUs),
      width = Math.max(1, x(l.endUs) - left),
      hue = (rideActions.indexOf(l.action) * 360) / rideActions.length;
    ctx.fillStyle = `hsl(${hue} 60% 60% / ${l.id === selected ? 0.45 : 0.22})`;
    ctx.fillRect(left, 0, width, h);
    if (detail) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, 0, width, h);
      ctx.clip();
      ctx.fillStyle = "#493541";
      ctx.fillText(words(l.action), Math.max(left, 0) + 4, h - 6);
      ctx.restore();
    }
  }
  ctx.fillStyle = "#b9adb5";
  for (let i = from + 1; i < to; i++)
    if (log!.sequence[i] !== log!.sequence[i - 1] + 1) {
      const left = x(log!.timestampUs[i - 1]);
      ctx.fillRect(left, 0, Math.max(1, x(log!.timestampUs[i]) - left), h);
    }
  const series = (values: Float32Array, color: string, floor: number) => {
    let max = floor;
    for (let i = from; i < to; i++) max = Math.max(max, values[i]);
    const y = (v: number) => h - 18 - (v / max) * (h - 34);
    ctx.strokeStyle = color;
    ctx.beginPath();
    // One vertical line per pixel keeps short peaks visible.
    let column = -1,
      low = 0,
      high = 0,
      drawing = false;
    for (let i = from; i < to; i++) {
      const at = Math.round(x(log!.timestampUs[i])),
        gap = i > from && log!.sequence[i] !== log!.sequence[i - 1] + 1;
      if (at !== column || gap) {
        if (drawing) ctx.lineTo(column, y(high));
        if (drawing && low !== high) ctx.lineTo(column, y(low));
        if (gap || !drawing) ctx.moveTo(at, y(values[i]));
        column = at;
        low = high = values[i];
        drawing = true;
      } else {
        low = Math.min(low, values[i]);
        high = Math.max(high, values[i]);
      }
    }
    if (drawing) ctx.lineTo(column, y(high));
    ctx.stroke();
    return max;
  };
  if (detail) {
    const g = series(gyro, "#1f7a8c", 2),
      a = series(accel, "#885a7c", 15);
    ctx.fillStyle = "#885a7c";
    ctx.fillText(`${a.toFixed(0)} m/s²`, 4, 12);
    ctx.fillStyle = "#1f7a8c";
    ctx.fillText(`${g.toFixed(1)} rad/s`, 70, 12);
  } else series(accel, "#885a7c", 15);
  ctx.fillStyle = "#b5651d";
  for (const event of ["start", "end"] as const)
    knocksOf(event)?.forEach((us) =>
      ctx.fillRect(x(us) - 1, 0, 2, detail ? 14 : 8),
    );
  ctx.fillStyle = "#493541";
  for (const us of [rangeStart, rangeEnd])
    if (us !== null) ctx.fillRect(x(us) - 1, 0, 2, h);
  ctx.fillStyle = "#d02352";
  ctx.fillRect(x(cursorUs) - 1, 0, 2, h);
}
function detailWindow(): [number, number] {
  const span = Number(el<HTMLSelectElement>("zoom").value) * 1e6;
  return [cursorUs - span / 2, cursorUs + span / 2];
}
function draw() {
  if (drawPending) return;
  drawPending = true;
  requestAnimationFrame(() => {
    drawPending = false;
    if (!editor) return;
    drawChart("detail", ...detailWindow(), true);
    drawChart("overview", node().startUs, node().endUs, false);
  });
}
function renderPosition() {
  if (!editor) return;
  el("sensor-time").textContent = `Sensor ${seconds(cursorUs)} s`;
  el("video-time").textContent = !videoOpen
    ? "Video —"
    : frameUs === null
      ? "Video …"
      : `Video ${(frameUs / 1e6).toFixed(3)} s`;
  el("range").textContent =
    rangeStart === null && rangeEnd === null
      ? "No range marked"
      : `${rangeStart === null ? "—" : seconds(rangeStart)} to ${rangeEnd === null ? "—" : seconds(rangeEnd)} s`;
  draw();
}
function render() {
  if (!editor) return;
  const badge = el("origin");
  badge.textContent =
    ride().origin === "synthetic" ? "● SYNTHETIC" : "● REAL · UNVERIFIED";
  if (!ride().labels.some((l) => l.id === selected)) selected = null;
  button("undo").disabled = !editor.canUndo;
  button("redo").disabled = !editor.canRedo;
  for (const id of ["export", "forget", "mark-start", "mark-end"])
    button(id).disabled = false;
  input("video-file").disabled = input("import").disabled = false;
  for (const id of ["back", "play", "forward"])
    button(id).disabled = !videoOpen;
  input("seek").disabled = input("fps").disabled = !videoOpen;
  setValue(input("fps"), `${ride().video?.fps ?? 30}`);
  renderAlignment();
  renderLabels();
  renderDetails();
  renderPosition();
}

// ------------------------------------------------------------------- wiring

const onFile = (id: string, open: (file: File) => void) => {
  input(id).onchange = () => {
    const file = input(id).files?.[0];
    if (file) open(file);
  };
};
onFile("log", openLog);
onFile("video-file", openVideo);
onFile("import", async (file) => {
  const target = editor;
  try {
    const next = parseRide(await file.text());
    if (!target || target !== editor || !log) return;
    if (!belongsTo(next, log))
      throw new Error("these labels belong to a different recording");
    const old = ride().video,
      sameVideo =
        old?.fileName === next.video?.fileName &&
        old?.durationUs === next.video?.durationUs;
    const alignment = alignmentId(ride());
    if (fail(editor.replace(next))) return;
    if (videoOpen && !sameVideo) {
      closeVideo();
      render();
    }
    if (alignmentId(ride()) !== alignment) followAlignment();
    say(
      `Imported ${next.labels.length} labels. Undo restores the previous ones.`,
    );
  } catch (e) {
    say(`Import failed: ${(e as Error).message}`, true);
  } finally {
    input("import").value = "";
  }
});
rideActions.forEach((action, i) => {
  const b = document.createElement("button"),
    key = document.createElement("kbd");
  key.textContent = ACTION_KEYS[i];
  b.append(key, ` ${words(action)}`);
  b.dataset.action = action;
  b.onclick = () => label(action);
  el("actions").append(b);
});
/** Undo can bring back a ride whose video is not the open one. */
function travel(step: "undo" | "redo") {
  if (!editor) return;
  const before = ride().video,
    alignment = alignmentId(ride());
  editor[step]();
  const after = ride().video;
  if (
    videoOpen &&
    (before?.fileName !== after?.fileName ||
      before?.durationUs !== after?.durationUs)
  ) {
    closeVideo();
    render();
    say("The video changed with this step. Open the matching file again.");
  }
  if (alignmentId(ride()) !== alignment) followAlignment();
}
button("undo").onclick = () => travel("undo");
button("redo").onclick = () => travel("redo");
button("export").onclick = () => download(`${ride().id}.ride.json`, ride());
button("training").onclick = () => {
  try {
    download(`${ride().id}.training.json`, exportForTraining([ride()]));
  } catch (e) {
    say(`Not exported: ${(e as Error).message}`, true);
  }
};
button("forget").onclick = () => {
  if (
    !confirm(
      "Delete the copy of this ride saved in this browser? Exported files are not touched.",
    )
  )
    return;
  localStorage.removeItem(storageKey(ride().id));
  el("saved").textContent =
    "Local copy deleted. It is saved again if you make another change.";
};
button("back").onclick = () => stepFrames(-1);
button("forward").onclick = () => stepFrames(1);
button("play").onclick = togglePlay;
button("mark-start").onclick = () => markRange("start");
button("mark-end").onclick = () => markRange("end");
video.onplay = video.onpause = () => {
  button("play").textContent = video.paused ? "Play" : "Pause";
};
input("seek").oninput = () => {
  video.pause();
  seekVideo(Number(input("seek").value) * 1e6);
};
el<HTMLSelectElement>("speed").onchange = () => {
  video.playbackRate = Number(el<HTMLSelectElement>("speed").value);
};
input("fps").onchange = () => {
  if (
    fail(
      editor!.change((r) => {
        r.video!.fps = Number(input("fps").value);
      }),
    )
  )
    render();
};
el("zoom").onchange = draw;
for (const id of ["detail", "overview"])
  el(id).onclick = (e) => {
    if (!editor) return;
    const box = el(id).getBoundingClientRect(),
      [from, to] =
        id === "detail" ? detailWindow() : [node().startUs, node().endUs];
    moveCursor(from + ((e.clientX - box.left) / box.width) * (to - from));
  };
addEventListener("resize", draw);
addEventListener("keydown", (e) => {
  const target = e.target as HTMLElement;
  // Leaving a field turns the shortcuts back on.
  if (e.key === "Escape" || (e.key === "Enter" && target.matches("input")))
    target.blur();
  // Leave typing alone; the position slider is not typing.
  if (
    !editor ||
    (target.closest("input,select,textarea") && target.id !== "seek")
  )
    return;
  const key = e.key.toUpperCase();
  if ((e.metaKey || e.ctrlKey) && key === "Z")
    travel(e.shiftKey ? "redo" : "undo");
  else if (e.metaKey || e.ctrlKey || e.altKey) return;
  else if (e.key === " ") togglePlay();
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    const n = e.key === "ArrowLeft" ? -1 : 1;
    if (!videoOpen) moveCursor(cursorUs + n * (e.shiftKey ? 1e6 : 50_000));
    else if (e.shiftKey)
      seekVideo((frameUs ?? video.currentTime * 1e6) + n * 1e6);
    else stepFrames(n);
  } else if (e.shiftKey && /^Digit[0-5]$/.test(e.code)) {
    const q = Number(e.code[5]);
    if (selected)
      editLabel(selected, (l) => {
        l.quality = q || null;
      });
  } else if (e.shiftKey) return;
  else if (e.key === "Delete" || e.key === "Backspace") {
    if (selected) removeLabel(selected);
  } else if (e.repeat) return;
  else if (key === "I") markRange("start");
  else if (key === "O") markRange("end");
  else if (key.length === 1 && ACTION_KEYS.includes(key))
    label(rideActions[ACTION_KEYS.indexOf(key)]);
  else return;
  e.preventDefault();
});
// A focused button would otherwise also be pressed when Space is released.
addEventListener("keyup", (e) => {
  if (e.key === " " && (e.target as HTMLElement).closest("button"))
    e.preventDefault();
});
