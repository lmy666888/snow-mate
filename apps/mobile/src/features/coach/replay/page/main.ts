/** The bundled replay page. It runs in a WebView or a sandboxed frame, has no
 * network access and talks to the app only through checked messages. */
import {
  readToPage,
  write,
  type Camera,
  type FromPage,
  type ToPage,
  type View,
} from "../messages";
import { paceKeeper } from "./pace";
import { blend, type Shot } from "./view";
import { buildWorld, LEVELS, NoWebGL } from "./world";
type Load = Extract<ToPage, { type: "load" }>;
const native = (
  window as { ReactNativeWebView?: { postMessage(text: string): void } }
).ReactNativeWebView;
const send = (message: FromPage) =>
  native
    ? native.postMessage(write(message))
    : window.parent.postMessage(write(message), "*");
const hasWebGL = () => {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
};
let show: ReturnType<typeof start> | null = null,
  loading = false;
function receive(event: Event) {
  const { data, source } = event as MessageEvent;
  // In a frame only the app around it may speak.
  if (!native && source !== window.parent) return;
  const message = readToPage(data);
  if (!message) return;
  try {
    if (message.type !== "load") return show?.(message);
    if (loading) return;
    loading = true;
    show = start(message);
  } catch (error) {
    send({
      type: "failed",
      reason: error instanceof NoWebGL ? "webgl" : "error",
    });
  }
}
window.addEventListener("message", receive);
// Android delivers to the document.
if (native) document.addEventListener("message", receive);
window.addEventListener("error", ({ message }) => {
  // Browsers report this harmless notice as an error.
  if (!message.startsWith("ResizeObserver"))
    send({ type: "failed", reason: "error" });
});
send(hasWebGL() ? { type: "ready" } : { type: "failed", reason: "webgl" });

function start({ runs, selected, terrain, seed, look, reduced: calm }: Load) {
  const host = document.getElementById("map")!,
    world = buildWorld(host, { runs, selected, terrain, seed }),
    { ride } = world,
    { from: first, to: last } = ride;
  let view: View = "2d",
    camera: Camera = "third",
    playing = false,
    reduced = calm,
    rate = 1,
    now = first,
    flight = 0,
    flights = 0,
    lastFrame = 0,
    lastTick = 0,
    lastCut = 0,
    frames = 0,
    framesSince = 0,
    closed = false,
    dirty = true;
  const pace = paceKeeper(LEVELS.length, (level) => {
    world.quality(level);
    send({ type: "quality", level });
  });
  const mark = (className: string, text: string) => {
    const element = document.createElement("div");
    element.className = className;
    element.textContent = text;
    host.append(element);
    return element;
  };
  const dot = mark("rider", ""),
    marks = runs.flatMap((r) => {
      const points = r.pieces.flat(),
        middle = points[points.length >> 1];
      return [
        ...(r.best && middle
          ? [{ at: [middle[0], middle[1]], text: "★", kind: "mark best" }]
          : []),
        ...r.falls.map((at) => ({ at, text: "!", kind: "mark fall" })),
      ].map((m) => ({
        element: mark(m.kind, m.text),
        place: world.xz(m.at[0]!, m.at[1]!),
      }));
    });
  const put = (element: HTMLElement, at: [number, number] | null) => {
    element.style.display = at ? "" : "none";
    if (at) element.style.transform = `translate(${at[0]}px, ${at[1]}px)`;
  };
  world.look(look);
  let shown: Shot = world.whole(0);
  const following = () => view === "3d" && !(reduced && camera === "third");
  function paint() {
    dirty = false;
    world.draw(now, shown, { camera, calm: reduced });
    const far = shown.distance > 60,
      m = far ? ride.pieceAt(now)?.at(now) : null;
    put(dot, m ? world.onScreen(m.x, m.z) : null);
    for (const { element, place } of marks)
      put(element, far ? world.onScreen(...place, 4) : null);
  }
  function draw(force = false) {
    dirty = true;
    if (!following() || flight) return;
    // With reduced motion the first-person view changes in still pictures.
    if (reduced && !force) {
      if (performance.now() - lastCut < 2500) return;
      lastCut = performance.now();
    }
    shown = world.pose(now, camera, reduced) ?? shown;
  }
  const tick = () => send({ type: "tick", seconds: Math.max(0, now), playing });
  function settle() {
    pace.forget();
    draw(true);
    tick();
  }
  const target = (to: View) =>
    to === "2d"
      ? world.whole(0)
      : ((following() ? world.pose(now, camera, reduced) : null) ??
        world.whole(0.96));
  function fly(to: View) {
    view = to;
    const from = shown,
      goal = target(to),
      id = ++flights,
      began = performance.now(),
      duration = to === "3d" ? 3500 : 1800;
    flight = id;
    const arrive = () => {
      flight = 0;
      shown = goal;
      settle();
      paint();
      send({ type: "arrived", view: to });
    };
    if (reduced) return arrive();
    const step = (time: number) => {
      if (flight !== id || closed) return;
      const t = Math.min(1, Math.max(0, (time - began) / duration));
      if (t === 1) return arrive();
      shown = blend(from, goal, t * t * (3 - 2 * t));
      dirty = true;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function frame(time: number) {
    if (closed) return;
    requestAnimationFrame(frame);
    // Slow drawing leaves out pictures but never slows the ride down.
    const ms = time - lastFrame,
      passed = Math.min(5, Math.max(0, ms) / 1000);
    lastFrame = time;
    if (!playing || flight) {
      frames = 0;
      framesSince = time;
      if (flight) pace.forget();
      if (dirty) paint();
      return;
    }
    pace.frame(ms);
    frames++;
    if (time - framesSince >= 1000) {
      send({
        type: "fps",
        value: Math.round((frames * 10_000) / (time - framesSince)) / 10,
      });
      frames = 0;
      framesSince = time;
    }
    now += passed * rate;
    const gap = ride.gapAt(now);
    if (gap) {
      send({ type: "skipped", seconds: Math.round(gap[1] - gap[0]) });
      now = gap[1];
      lastCut = 0;
    }
    if (now >= last) {
      now = last;
      playing = false;
    }
    draw();
    paint();
    if (time - lastTick >= 100 || !playing) {
      lastTick = time;
      tick();
    }
  }
  // A hidden page draws nothing. The ride goes on where it was.
  document.addEventListener("visibilitychange", () => {
    lastFrame = performance.now();
    pace.forget();
  });
  new ResizeObserver(() => {
    if (closed) return;
    world.resize();
    if (!flight) shown = target(view);
    paint();
  }).observe(host);
  // iOS may take the graphics chip away from a page in the background.
  let lost: ReturnType<typeof setTimeout> | undefined;
  world.canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    if (!closed)
      lost = setTimeout(() => send({ type: "failed", reason: "error" }), 4000);
  });
  world.canvas.addEventListener("webglcontextrestored", () => {
    clearTimeout(lost);
    dirty = true;
  });
  // Leaving gives the memory back at once instead of some time later.
  window.addEventListener("pagehide", () => {
    closed = true;
    world.dispose();
  });
  paint();
  // Only once the first picture is really there
  requestAnimationFrame((time) => {
    lastFrame = time;
    send({ type: "loaded", measured: world.measured });
    requestAnimationFrame(frame);
  });
  return (message: ToPage) => {
    switch (message.type) {
      case "view":
        if (message.view !== view) fly(message.view);
        break;
      case "play":
        if (now >= last) now = first;
        playing = true;
        lastCut = 0;
        pace.forget();
        tick();
        break;
      case "pause":
        playing = false;
        tick();
        break;
      case "seek": {
        const to = Math.min(last, Math.max(first, message.seconds)),
          gap = ride.gapAt(to);
        // Nobody knows where the rider was: go to where the signal returns.
        now = gap ? gap[1] : to;
        settle();
        break;
      }
      case "rate":
        rate = message.rate;
        break;
      case "camera":
        camera = message.camera;
        if (view === "3d" && !flight) {
          shown = target("3d");
          settle();
        }
        break;
      case "look":
        world.look(message.look);
        dirty = true;
        break;
      case "reduced":
        reduced = message.reduced;
        if (view === "3d" && !flight) shown = target("3d");
        dirty = true;
        break;
    }
  };
}
