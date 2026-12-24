/** The bundled map page. It runs in a WebView or a sandboxed frame, has no
 * network access and talks to the app only through checked messages. */
import type * as MapLibre from "maplibre-gl";
import {
  readToPage,
  write,
  type Camera,
  type FromPage,
  type MapRun,
  type ToPage,
  type View,
} from "../messages";
import { ahead, endOf, gapEnd, placeAt, smooth, startOf, turnTo } from "./path";
import { heightOf, tile } from "./terrain";
declare const maplibregl: typeof MapLibre;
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
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
};
let show: ReturnType<typeof start> | null = null;
function receive(event: Event) {
  const { data, source } = event as MessageEvent;
  // In a frame only the app around it may speak.
  if (!native && source !== window.parent) return;
  const message = readToPage(data);
  if (!message) return;
  try {
    if (message.type === "load") show ??= start(message);
    else show?.(message);
  } catch {
    send({ type: "failed", reason: "error" });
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

const line = (pieces: MapRun["pieces"]) => ({
  type: "Feature" as const,
  properties: {},
  geometry: {
    type: "MultiLineString" as const,
    coordinates: pieces.map((p) => p.map(([lon, lat]) => [lon, lat])),
  },
});
function start({ terrain, runs, selected, reduced: calm }: Load) {
  const run = runs.find((r) => r.number === selected) ?? runs[0];
  if (!run) throw new Error("no run");
  const height = heightOf(terrain),
    first = startOf(run),
    last = endOf(run);
  let view: View = "2d",
    camera: Camera = "third",
    playing = false,
    reduced = calm,
    rate = 1,
    now = first,
    bearing = placeAt(run, first)?.bearing ?? 0,
    flight = 0,
    lastFrame = 0,
    lastTick = 0,
    flights = 0,
    lastCut = 0,
    frames = 0,
    framesSince = 0;
  maplibregl.addProtocol("ground", async ({ url }) => {
    const [z, x, y] = url.replace("ground://", "").split("/").map(Number);
    return { data: await tile(height, z!, x!, y!) };
  });
  const dem = {
    type: "raster-dem" as const,
    tiles: ["ground://{z}/{x}/{y}"],
    tileSize: 256,
    maxzoom: 14,
    encoding: "terrarium" as const,
  };
  const points = run.pieces.flat(),
    pieces = smooth(run),
    bounds = points.reduce(
      (b, [lon, lat]) => b.extend([lon, lat]),
      new maplibregl.LngLatBounds(),
    );
  const map = new maplibregl.Map({
    container: "map",
    attributionControl: false,
    bounds,
    fitBoundsOptions: { padding: 50 },
    maxPitch: 89,
    minZoom: 10,
    centerClampedToGround: false,
    fadeDuration: 0,
    canvasContextAttributes: { antialias: true },
    style: {
      version: 8,
      sources: {
        ground: dem,
        // Raising the hills and shading them need separate copies.
        shade: dem,
        ...Object.fromEntries(
          runs.map((r) => [
            `run-${r.number}`,
            {
              type: "geojson" as const,
              data: line(r === run ? pieces : r.pieces),
            },
          ]),
        ),
        ...Object.fromEntries(
          pieces.map((p, i) => [
            `piece-${i}`,
            { type: "geojson" as const, data: line([p]), lineMetrics: true },
          ]),
        ),
      },
      terrain: { source: "ground", exaggeration: 1 },
      layers: [
        {
          id: "snow",
          type: "background",
          paint: { "background-color": "#F9F4F8" },
        },
        {
          id: "shade",
          type: "hillshade",
          source: "shade",
          paint: {
            "hillshade-shadow-color": "#5E4C74",
            "hillshade-highlight-color": "#FFFFFF",
            "hillshade-accent-color": "#A08CB0",
            "hillshade-exaggeration": 0.7,
          },
        },
        ...runs
          .filter((r) => r !== run)
          .map((r) => ({
            id: `run-${r.number}`,
            type: "line" as const,
            source: `run-${r.number}`,
            layout: { "line-cap": "round" as const },
            paint: {
              "line-color": r.color,
              "line-width": 2,
              "line-opacity": 0.3,
            },
          })),
        {
          id: "edge",
          type: "line",
          source: `run-${run.number}`,
          layout: { "line-cap": "round", "line-join": "round" },
          paint: { "line-color": "#FFFFFF", "line-width": 8 },
        },
        ...pieces.map((_, i) => ({
          id: `piece-${i}`,
          type: "line" as const,
          source: `piece-${i}`,
          layout: {
            "line-cap": "round" as const,
            "line-join": "round" as const,
          },
          paint: { "line-color": run.color, "line-width": 4 },
        })),
      ],
      sky: {
        "sky-color": "#C9D7EE",
        "horizon-color": "#F4E6EE",
        "fog-color": "#F6EEF4",
        "sky-horizon-blend": 0.7,
        "horizon-fog-blend": 0.6,
        "fog-ground-blend": 0.85,
      },
    },
  });
  map.on("webglcontextlost", () => send({ type: "failed", reason: "webgl" }));
  const mark = (text: string, color: string, at: [number, number]) => {
    const element = document.createElement("div");
    element.className = "mark";
    element.textContent = text;
    element.style.background = color;
    return new maplibregl.Marker({ element }).setLngLat(at).addTo(map);
  };
  run.falls.forEach((f) => mark("!", "#8A6840", f));
  const dot = document.createElement("div");
  dot.className = "rider";
  const rider = new maplibregl.Marker({ element: dot })
    .setLngLat([points[0]![0], points[0]![1]])
    .addTo(map);

  /** A camera: what it looks at, from which side, how steeply and how far. */
  interface Shot {
    look: { lon: number; lat: number };
    altitude: number;
    bearing: number;
    pitch: number;
    distance: number;
  }
  const at = (p: { lon: number; lat: number }) =>
      new maplibregl.LngLat(p.lon, p.lat),
    rad = Math.PI / 180;
  function take(shot: Shot, clearance = 0) {
    const flat = Math.sin(shot.pitch * rad) * shot.distance,
      eye = ahead({ ...shot.look, bearing: 0 }, -flat, shot.bearing),
      altitude = Math.max(
        shot.altitude + Math.cos(shot.pitch * rad) * shot.distance,
        height(eye.lon, eye.lat) + clearance,
      );
    map.jumpTo({
      ...map.calculateCameraOptionsFromTo(
        at(eye),
        altitude,
        at(shot.look),
        shot.altitude,
      ),
      bearing: shot.bearing,
    });
  }
  const between = (
    look: Shot["look"],
    altitude: number,
    flat: number,
    up: number,
  ): Shot => ({
    look,
    altitude,
    bearing,
    pitch: Math.atan2(flat, up) / rad,
    distance: Math.hypot(flat, up),
  });
  /** Behind the rider, or at the rider's eyes. Never inside the ground. */
  function pose(): Shot | null {
    const p = placeAt(run!, now);
    if (!p) return null;
    const ground = height(p.lon, p.lat);
    if (camera === "first") {
      const look = ahead(p, 45, bearing),
        altitude = Math.min(ground + 1, height(look.lon, look.lat) + 3);
      return between(look, altitude, 45, ground + 5 - altitude);
    }
    const back = ahead(p, -120, bearing);
    return between(
      p,
      ground,
      120,
      Math.max(60, height(back.lon, back.lat) + 25 - ground),
    );
  }
  /** The whole run, from above or, for calm 3D, from the side. */
  function whole(pitch: number): Shot {
    const middle = bounds.getCenter(),
      look = { lon: middle.lng, lat: middle.lat },
      box = map.getContainer(),
      k = Math.cos(look.lat * rad) * 111_195,
      wide = (bounds.getEast() - bounds.getWest()) * k,
      tall = (bounds.getNorth() - bounds.getSouth()) * 111_195,
      // Metres to a pixel with a margin of 60 pixels
      scale = Math.max(
        wide / (box.clientWidth - 120),
        tall / (box.clientHeight - 120),
      );
    return {
      look,
      altitude: height(look.lon, look.lat),
      bearing: 0,
      pitch,
      // The map's field of view shows its height from 1.5 times as far.
      distance: scale * box.clientHeight * 1.5,
    };
  }
  let shown = whole(0);
  const following = () => view === "3d" && !(reduced && camera === "third");
  function draw(force = false) {
    const p = placeAt(run!, now);
    dot.style.display =
      p && !(view === "3d" && camera === "first") ? "" : "none";
    if (p) rider.setLngLat([p.lon, p.lat]);
    if (!following() || flight || !(playing || force)) return;
    // With reduced motion the first-person view changes in still pictures.
    if (reduced && !force) {
      if (performance.now() - lastCut < 2500) return;
      lastCut = performance.now();
    }
    const next = pose();
    if (next) take((shown = next));
  }
  /** Colours the part already ridden. A gradient keeps up with the rider. */
  const lengths = pieces.map((piece) => {
    let sum = 0;
    return piece.map((q, i) => {
      const p = piece[i - 1];
      if (p)
        sum += at({ lon: p[0], lat: p[1] }).distanceTo(
          at({ lon: q[0], lat: q[1] }),
        );
      return sum;
    });
  });
  function trail() {
    pieces.forEach((piece, i) => {
      const start = piece[0]![2],
        index = Math.min(piece.length - 1, Math.max(0, (now - start) * 4)),
        a = lengths[i]![Math.floor(index)]!,
        b = lengths[i]![Math.ceil(index)]!,
        share = (a + (b - a) * (index % 1)) / lengths[i]!.at(-1)!;
      map.setPaintProperty(
        `piece-${i}`,
        "line-gradient",
        share <= 0
          ? ["step", ["line-progress"], run!.color, 1, run!.color]
          : share >= 1
            ? ["step", ["line-progress"], "#D2793F", 1, "#D2793F"]
            : ["step", ["line-progress"], "#D2793F", share, run!.color],
      );
    });
  }
  const tick = () => send({ type: "tick", seconds: Math.max(0, now), playing });
  function settle() {
    bearing = placeAt(run!, now)?.bearing ?? bearing;
    draw(true);
    trail();
    tick();
  }
  function fly(to: View) {
    view = to;
    const from = shown,
      target =
        to === "2d" ? whole(0) : ((following() ? pose() : null) ?? whole(55)),
      id = ++flights,
      began = performance.now(),
      duration = to === "3d" ? 3500 : 1800;
    flight = id;
    const arrive = () => {
      flight = 0;
      shown = target;
      take(target);
      draw(true);
      send({ type: "arrived", view: to });
    };
    if (reduced) return arrive();
    const step = (time: number) => {
      if (flight !== id) return;
      const t = Math.min(1, Math.max(0, (time - began) / duration)),
        s = t * t * (3 - 2 * t),
        mix = (a: number, b: number) => a + (b - a) * s;
      if (t === 1) return arrive();
      // Equal steps in scale, not in metres, look even. The view moves over
      // as fast as it closes in, so the rider never leaves the picture.
      const distance = from.distance * (target.distance / from.distance) ** s,
        way = from.distance - target.distance,
        near = Math.abs(way) < 1 ? s : (from.distance - distance) / way,
        move = (a: number, b: number) => a + (b - a) * near;
      shown = {
        look: {
          lon: move(from.look.lon, target.look.lon),
          lat: move(from.look.lat, target.look.lat),
        },
        altitude: move(from.altitude, target.altitude),
        bearing: turnTo(from.bearing, target.bearing, s),
        pitch: mix(from.pitch, target.pitch),
        distance,
      };
      take(shown, 40);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function frame(time: number) {
    requestAnimationFrame(frame);
    // Slow drawing leaves out pictures but never slows the ride down.
    const passed = Math.min(5, Math.max(0, time - lastFrame) / 1000);
    lastFrame = time;
    if (!playing || flight) {
      frames = 0;
      framesSince = time;
      return;
    }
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
    const back = gapEnd(run!, now);
    if (back !== null) {
      const from = run!.pieces.findLast((p) => p.at(-1)![2] < now)!.at(-1)![2];
      send({ type: "skipped", seconds: Math.round(back - from) });
      now = back;
      bearing = placeAt(run!, now)?.bearing ?? bearing;
    }
    if (now >= last) {
      now = last;
      playing = false;
    }
    const p = placeAt(run!, now);
    if (p)
      bearing = turnTo(bearing, p.bearing, 1 - Math.exp(-passed * rate * 1.2));
    draw();
    const smoothly = following() && !reduced;
    if (smoothly) trail();
    if (time - lastTick >= 100 || !playing) {
      lastTick = time;
      // A still or distant camera needs fewer redraws.
      if (!smoothly) trail();
      tick();
    }
  }
  // A hidden page draws nothing. The ride goes on where it was.
  document.addEventListener("visibilitychange", () => {
    lastFrame = performance.now();
  });
  take(shown);
  map.once("idle", () => {
    trail();
    send({ type: "loaded" });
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
        tick();
        break;
      case "pause":
        playing = false;
        tick();
        break;
      case "seek":
        now = Math.min(last, Math.max(first, message.seconds));
        settle();
        break;
      case "rate":
        rate = message.rate;
        break;
      case "camera":
        camera = message.camera;
        if (view === "3d" && !flight) {
          if (following()) settle();
          else take((shown = whole(55)));
          draw(true);
        }
        break;
      case "reduced":
        reduced = message.reduced;
        break;
    }
  };
}
